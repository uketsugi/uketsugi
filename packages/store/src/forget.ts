/**
 * Deleting a project for one person: every statement below is one structure that holds something
 * of theirs in it. The rows are deleted, not emptied, so nothing is left to say what was there.
 * What the engine's own files still hold of a deleted row, and what a backup holds, is beyond a
 * statement's reach.
 *
 * What a person wrote is deleted without asking what replaced it: a chain of corrections is one
 * author's (`superseded_by` has no `ON DELETE`, and core makes no chain of two authors), so the
 * facts that name a deleted one go with it.
 */
import type {
  AccountHoldings,
  ForgottenProject,
  ForgottenWritten,
  OnlyRecord,
  ProjectHoldings,
  ReadScope,
  UnitTarget,
} from "@uketsugi/core";
import { sql } from "kysely";
import { anyUuid, live, scoped, type Db } from "./codec.ts";

/**
 * Whether a task goes with a deletion of what its publisher wrote in a group they are out of:
 * it is not done, nobody else holds it by a live claim and nobody else has written a note on it.
 * What the group's work has taken up is not the leaver's to delete.
 */
function leaverGoes(person: string, at: Date) {
  return sql<boolean>`(publisher = ${person} and state <> 'done'
    and (lease_holder is null or lease_holder = ${person} or lease_expires_at <= ${at})
    and not exists (select 1 from task_notes n
      where n.org_id = tasks.org_id and n.task_id = tasks.id and n.author <> ${person}))`;
}

/**
 * Deletes the facts and tasks of a project that the unit's audience holds, with what hangs off
 * them. With `onlyBy`, only what that person wrote and the group's work has not taken up: their
 * facts, and their tasks that are not done, that nobody else holds by a live claim and that
 * nobody else has written a note on. Returns the facts and tasks that went.
 */
async function deleteIn(
  db: Db,
  target: UnitTarget,
  project: string,
  onlyBy?: string,
  only?: OnlyRecord,
) {
  const { orgId } = target;
  const here = sql<boolean>`${scoped({ orgId, audienceIds: [target.audienceId] })} and project = ${project}`;
  /** The rows of a table that the call is about: all, or the one record it names, or none when it names the other kind. */
  const idsIn = (table: "facts" | "tasks", kind: OnlyRecord["kind"]) =>
    db
      .selectFrom(table)
      .select("id")
      .where(here)
      .$if(only !== undefined && only.kind !== kind, (query) => query.where(sql<boolean>`false`))
      .$if(only?.kind === kind, (query) => query.where("id", "=", anyUuid([only?.id ?? ""])));
  const facts = await idsIn("facts", "fact")
    .$if(onlyBy !== undefined, (query) => query.where("author", "=", onlyBy ?? ""))
    .execute();
  const tasks = await idsIn("tasks", "task")
    .$if(onlyBy !== undefined, (query) => query.where(leaverGoes(onlyBy ?? "", target.at)))
    .execute();
  await deleteRecords(db, orgId, facts, tasks);
  return { facts, tasks };
}

/**
 * Deletes what a person holds in a project in the unit's own audience: its facts and tasks with
 * everything that hangs off them, what any log holds about those records, their sessions there
 * and their choice for it, and then the project's own record unless a session or a choice of
 * somebody's still names it. Returns the ids of the live facts that went, and how many facts,
 * tasks and sessions.
 */
export async function forgetProject(
  db: Db,
  target: UnitTarget,
  person: string,
  project: string,
): Promise<ForgottenProject> {
  const { orgId } = target;
  const { facts, tasks } = await deleteIn(db, target, project);
  const sessions = await deleteSessions(db, orgId, person, project);
  // The person's choice for the project.
  await sql`delete from project_choices
    where org_id = ${orgId} and principal_id = ${person} and project = ${project}`.execute(db);
  // Their other names for it go too: a name needs the project it means.
  await sql`delete from project_names
    where org_id = ${orgId} and principal_id = ${person} and project = ${project}`.execute(db);
  await dropIfUnheld(db, orgId, [project]);
  return {
    facts: facts.length,
    tasks: tasks.length,
    sessions,
  };
}

/** Deletes a person's sessions, each with its note and turns: those of one project, or all; returns how many. */
export async function deleteSessions(
  db: Db,
  orgId: string,
  person: string,
  project?: string,
): Promise<number> {
  const gone = await db
    .deleteFrom("sessions")
    .where("orgId", "=", orgId)
    .where("principalId", "=", person)
    .$if(project !== undefined, (query) => query.where("project", "=", project ?? ""))
    .executeTakeFirst();
  return Number(gone.numDeletedRows);
}

/**
 * What holds a project's record, and how a person's rows of it are found: the tables whose `project`
 * column names a project, and whether a row is the person's by its audience or by the person.
 */
export const HOLDERS = [
  ["facts", "audience"],
  ["tasks", "audience"],
  ["sessions", "person"],
  ["project_choices", "person"],
  ["project_names", "person"],
] as const;

/**
 * The projects of `keys` that nothing names any more lose their record: no row of `HOLDERS` holds
 * it. A group's project is held by its group, so one person's deleting what they hold in it leaves it.
 */
export async function dropIfUnheld(db: Db, orgId: string, keys: readonly string[]): Promise<void> {
  if (keys.length === 0) return;
  const held = HOLDERS.map(
    ([table]) =>
      sql<boolean>`not exists (select 1 from ${sql.table(table)} h where h.org_id = p.org_id and h.project = p.key)`,
  );
  await sql`delete from projects p where p.org_id = ${orgId} and p.key = any(${keys}::text[])
    and p.group_id is null and ${sql.join(held, sql` and `)}`.execute(db);
}

/**
 * Deletes facts and tasks by id with what hangs off them: the log's entries about them (an entry
 * stays where it was written when its record moves, so in every log), the rulings that hold a
 * fact, and the rest of a fact or a task, which goes with its row.
 */
async function deleteRecords(
  db: Db,
  orgId: string,
  facts: readonly { id: string }[],
  tasks: readonly { id: string }[],
): Promise<void> {
  const factIds = facts.map((fact) => fact.id);
  const taskIds = tasks.map((task) => task.id);
  const subjects = [...factIds, ...taskIds];
  if (subjects.length > 0) {
    await db
      .deleteFrom("events")
      .where("orgId", "=", orgId)
      .where("subject", "=", anyUuid(subjects))
      .execute();
  }
  if (factIds.length > 0) {
    await db
      .deleteFrom("rulings")
      .where("orgId", "=", orgId)
      .where("factId", "=", anyUuid(factIds))
      .execute();
    await db
      .deleteFrom("facts")
      .where("orgId", "=", orgId)
      .where("id", "=", anyUuid(factIds))
      .execute();
  }
  if (taskIds.length > 0) {
    await db
      .deleteFrom("tasks")
      .where("orgId", "=", orgId)
      .where("id", "=", anyUuid(taskIds))
      .execute();
  }
}

/**
 * What a person wrote in a project in one audience that they are no longer in, deleted: their
 * facts, and their tasks that nobody else has written a note on. A task another person has
 * written in belongs to the work of the group, and stays. Returns how many of each went.
 */
export async function forgetWritten(
  db: Db,
  target: UnitTarget,
  person: string,
  project: string,
  only?: OnlyRecord,
): Promise<ForgottenWritten> {
  const { facts, tasks } = await deleteIn(db, target, project, person, only);
  await dropIfUnheld(db, target.orgId, [project]);
  return { facts: facts.length, tasks: tasks.length };
}

/**
 * Deletes the notes a person wrote on tasks in the unit's audience: one by its id, or all those on
 * the tasks of a project. Returns how many went (none for a note that is not theirs or not there).
 */
export async function forgetNotes(
  db: Db,
  target: UnitTarget,
  person: string,
  which: { id: string } | { project: string },
): Promise<number> {
  const mine = db
    .deleteFrom("taskNotes")
    .where("orgId", "=", target.orgId)
    .where("audienceId", "=", target.audienceId)
    .where("author", "=", person);
  const gone =
    "id" in which
      ? await mine.where("id", "=", anyUuid([which.id])).executeTakeFirst()
      : await mine
          .where(
            "taskId",
            "in",
            db
              .selectFrom("tasks")
              .select("id")
              .where("orgId", "=", target.orgId)
              .where("project", "=", which.project),
          )
          .executeTakeFirst();
  return Number(gone.numDeletedRows);
}

/** What a person holds in a project, and what other people hold there that the person sees. */
export async function holdingsIn(
  db: Db,
  scope: ReadScope,
  person: string,
  project: string,
): Promise<ProjectHoldings> {
  const { orgId } = scope;
  const inProject = sql`${scoped(scope)} and project = ${project}`;
  const { rows } = await sql<ProjectHoldings>`select
    (select count(*) from facts where ${inProject} and author = ${person}) as facts,
    (select count(*) from tasks where ${inProject} and publisher = ${person}) as tasks,
    (select count(*) from sessions
      where org_id = ${orgId} and principal_id = ${person} and project = ${project}) as sessions,
    (select count(*) from facts
      where ${inProject} and author <> ${person} and ${live()}) as others_facts,
    (select count(*) from tasks where ${inProject} and publisher <> ${person}) as others_tasks
  `.execute(db);
  const [held] = rows;
  if (held === undefined) throw new Error("a count of what a project holds returned no row");
  return held;
}

/** How many of the tasks a person published in a project, where the scope reaches, stay with the group's work when they delete what they wrote there. */
export async function tasksThatStay(
  db: Db,
  scope: ReadScope,
  person: string,
  project: string,
  at: Date,
): Promise<number> {
  const { rows } = await sql<{ stay: string }>`select count(*) as stay from tasks
    where ${scoped(scope)} and project = ${project} and publisher = ${person}
    and not ${leaverGoes(person, at)}`.execute(db);
  return Number(rows[0]?.stay ?? 0);
}

/** What a person wrote across every project the scope holds, and in which audience of it. */
export async function authoredIn(
  db: Db,
  scope: ReadScope,
  person: string,
): Promise<AccountHoldings> {
  const { orgId } = scope;
  const { rows } = await sql<{ audience: string; facts: string; tasks: string }>`select audience,
      sum(facts) as facts, sum(tasks) as tasks from (
        select audience_id as audience, 1 as facts, 0 as tasks from facts
          where ${scoped(scope)} and author = ${person}
        union all
        select audience_id, 0, 1 from tasks where ${scoped(scope)} and publisher = ${person}
      ) held group by audience`.execute(db);
  const byAudience = new Map(
    rows.map((row) => [row.audience, { facts: Number(row.facts), tasks: Number(row.tasks) }]),
  );
  const { rows: counts } = await sql<{
    sessions: string;
    notes: string;
    confirmations: string;
  }>`select
    (select count(*) from sessions where org_id = ${orgId} and principal_id = ${person}) as sessions,
    (select count(*) from task_notes where ${scoped(scope)} and author = ${person}) as notes,
    (select count(*) from confirmations where ${scoped(scope)} and person = ${person}) as confirmations
  `.execute(db);
  const [held] = counts;
  if (held === undefined) throw new Error("a count of what a person wrote returned no row");
  const total = (field: "facts" | "tasks") =>
    [...byAudience.values()].reduce((sum, audience) => sum + audience[field], 0);
  return {
    facts: total("facts"),
    tasks: total("tasks"),
    sessions: Number(held.sessions),
    taskNotes: Number(held.notes),
    confirmations: Number(held.confirmations),
    byAudience,
  };
}

/**
 * Deletes every fact and task a person wrote in the organization, in whichever audience it now is,
 * with what hangs off them and what any log holds about them: a record stays in the group it was
 * shared with when its author leaves the group. Returns how many facts and tasks went.
 */
export async function forgetAuthored(
  db: Db,
  orgId: string,
  person: string,
): Promise<{ facts: number; tasks: number }> {
  const { rows: facts } = await sql<{ id: string }>`select id from facts
    where org_id = ${orgId} and author = ${person}`.execute(db);
  const { rows: tasks } = await sql<{ id: string }>`select id from tasks
    where org_id = ${orgId} and publisher = ${person}`.execute(db);
  await deleteRecords(db, orgId, facts, tasks);
  return { facts: facts.length, tasks: tasks.length };
}
