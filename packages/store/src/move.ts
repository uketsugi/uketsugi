/**
 * A person leaves their organization: everything that is theirs alone moves to a new organization
 * of their own, in one transaction, and what they shared with a group stays with the group, under
 * their name. The person keeps their id, so every key stays `(org_id, id)`, no author is
 * rewritten, and an organization that was left is found by the id (`organizationsOf`).
 *
 * What is theirs alone is what hangs off their private audience, their sessions and their choices;
 * `DEPARTURE` names every table of the schema and what happens to it, and a test holds the list
 * to the catalog, so that a table added later is a decision and not a row left behind.
 *
 * The order of locks, which no other statement of the store takes in another order: the head of
 * the person's own audience (what every write of theirs takes, and what a write of a session takes
 * shared), then their row, then their sessions, then the heads of groups in `inLockOrder` (core).
 * Under them it is read that they are still live here, so a second departure by either way out
 * finds that they have left, and a handing over cannot make the one who leaves the administrator.
 * A join (`join-team.ts`) takes the same locks, with the team's live administrator's row beside the
 * person's in one statement ordered by `(org_id, id)`, and the heads of both organizations in one
 * list by id; it shares `relocate` with the departure. An account's deletion takes its heads the
 * same way (`erase.ts`).
 *
 * Foreign keys are deferred for the transaction: for a moment their rows are in an organization
 * that has not their parent row yet. A table this file forgot fails the commit, never goes
 * unnoticed.
 */
import { inLockOrder, type Leaving } from "@uketsugi/core";
import { sql } from "kysely";
import { groupIdsOf, lockHeads } from "./audiences.ts";
import { live, type Db } from "./codec.ts";
import { removeIn } from "./erase.ts";
import { dropIfUnheld, HOLDERS } from "./forget.ts";

/** What becomes of a person's row in a table: it goes with them, it stays, or it is deleted. */
export type Effect = "moves" | "stays" | "gone" | "none";

/** The operations of `DEPARTURE`. */
export type Operation = "leave" | "join" | "project" | "account";

/** What is said of a column for some operations only: for the rest it is left as it was. */
type ByOperation<T> = Partial<Record<Operation, T>>;

/** One table's line of `DEPARTURE`. */
export interface Rule {
  readonly found?: string;
  readonly emptied?: ByOperation<string>;
  readonly changes?: ByOperation<readonly string[]>;
  readonly leave: Effect;
  readonly join: Effect;
  readonly project: Effect;
  readonly account: Effect;
}

/**
 * What each operation does to the rows of a person in each table that has an `org_id`: `leave` and
 * `join` (the person's own rows go to the new organization), deleting a project (`project`) and
 * deleting an account (`account`). `none` is a row the operation cannot have: a person alone in
 * their organization is in no group. A test plants a row for a person in every table and runs the
 * four, so that a table added later is a decision for each and not a row left behind.
 *
 * `emptied` is a column an operation sets to null on the row that goes or stays (a choice's group,
 * a spend's person), and `changes` the columns it rewrites otherwise (a removed person's row, an
 * ended credential), each for the operations named: the test asks that they are null or changed
 * there, and that every other column, and these in every other operation, are as they were.
 *
 * `found` is how a moving row is found: by its audience (`audiences.id`, or `audience_id`), by
 * its fact, by the person, by its session, or through the project it names (`projects`, and a
 * choice for a project, which is about the people of that team).
 */
export const DEPARTURE = {
  audiences: {
    found: "audience",
    leave: "moves",
    join: "moves",
    project: "stays",
    account: "stays",
  },
  audience_head: {
    found: "audience",
    changes: { project: ["last_seq"] },
    leave: "moves",
    join: "moves",
    project: "stays",
    account: "stays",
  },
  events: { found: "audience", leave: "moves", join: "moves", project: "gone", account: "gone" },
  facts: { found: "audience", leave: "moves", join: "moves", project: "gone", account: "gone" },
  tasks: { found: "audience", leave: "moves", join: "moves", project: "gone", account: "gone" },
  rulings: { found: "audience", leave: "moves", join: "moves", project: "gone", account: "gone" },
  flags: { found: "audience", leave: "moves", join: "moves", project: "gone", account: "gone" },
  confirmations: {
    found: "audience",
    leave: "moves",
    join: "moves",
    project: "gone",
    account: "gone",
  },
  task_notes: {
    found: "audience",
    leave: "moves",
    join: "moves",
    project: "gone",
    account: "gone",
  },
  outbox: { found: "audience", leave: "moves", join: "moves", project: "gone", account: "gone" },
  fact_idents: { found: "fact", leave: "moves", join: "moves", project: "gone", account: "gone" },
  cited_facts: { found: "fact", leave: "moves", join: "moves", project: "gone", account: "gone" },
  sessions: { found: "person", leave: "moves", join: "moves", project: "gone", account: "gone" },
  project_names: {
    found: "person",
    leave: "moves",
    join: "moves",
    project: "gone",
    account: "gone",
  },
  session_turns: {
    found: "session",
    leave: "moves",
    join: "moves",
    project: "gone",
    account: "gone",
  },
  project_choices: {
    found: "choices",
    emptied: { leave: "audience_id" },
    leave: "moves",
    join: "moves",
    project: "gone",
    account: "gone",
  },
  // Copied where a moved row names the key; the old row goes unless something there still does.
  projects: { found: "projects", leave: "moves", join: "moves", project: "gone", account: "gone" },
  // The old row stays as a removed person's, with a name and no subject.
  principals: {
    changes: {
      leave: ["removed_at", "subject"],
      join: ["removed_at", "subject"],
      account: ["removed_at", "subject", "display_name"],
    },
    leave: "stays",
    join: "stays",
    project: "stays",
    account: "stays",
  },
  // Ended, as a removal ends them; none are made where people sign in through a provider.
  credentials: {
    changes: { leave: ["revoked_at"], join: ["revoked_at"] },
    leave: "stays",
    join: "stays",
    project: "stays",
    account: "gone",
  },
  audience_members: { leave: "gone", join: "none", project: "stays", account: "gone" },
  // A team's link, made by someone who is still of the team.
  invitations: { leave: "stays", join: "stays", project: "stays", account: "stays" },
  // What a session cost stays in the organization's total, with no person.
  model_spend: {
    emptied: { leave: "principal_id", join: "principal_id", account: "principal_id" },
    leave: "stays",
    join: "stays",
    project: "stays",
    account: "stays",
  },
} as const satisfies Record<string, Rule>;

const OF_THE_AUDIENCE = Object.entries(DEPARTURE)
  .filter(([, rule]) => "found" in rule && rule.found === "audience")
  .map(([table]) => table);

/** The column an audience's rows are found by. */
const audienceColumn = (table: string): string => (table === "audiences" ? "id" : "audience_id");

/** A source of ids, so that every id of the store is made by the application. */
type NewId = () => string;

/** A flag that says a source of a fact moved to another organization or stayed behind. */
interface Cut {
  readonly fact: string;
  readonly audience: string;
  readonly other: string;
}

/**
 * Raises `source_changed` on a fact, as `flagCiting` does for a source that was deleted, with the
 * event in its audience's log, whose head the caller holds.
 */
async function flagCut(db: Db, org: string, cut: Cut, at: Date, id: NewId): Promise<void> {
  const raised = await sql`insert into flags
      (org_id, id, audience_id, fact_id, kind, raised_by_job, at)
    values (${org}, ${id()}, ${cut.audience}, ${cut.fact}, 'source_changed', 'check_sources:rules', ${at})
    on conflict do nothing returning id`.execute(db);
  const flag = raised.rows[0] as { id: string } | undefined;
  if (flag === undefined) return;
  const payload = JSON.stringify({
    id: flag.id,
    factId: cut.fact,
    kind: "source_changed",
    otherFact: cut.other,
  });
  await sql`with next as (
      update audience_head set last_seq = last_seq + 1
      where org_id = ${org} and audience_id = ${cut.audience} returning last_seq)
    insert into events (org_id, audience_id, seq, at, actor_job, kind, subject, payload)
    select ${org}, ${cut.audience}, last_seq, ${at}, 'check_sources:rules', 'FlagRaised', ${cut.fact}, ${payload}::jsonb
    from next`.execute(db);
}

interface Held {
  readonly audience: string;
  readonly name: string;
  readonly subject: string;
}

/** Locks the head of the person's own audience, and gives its id; undefined when they have none here. */
export async function holdOwn(db: Db, orgId: string, person: string): Promise<string | undefined> {
  const own = await sql<{ id: string }>`select id from audiences
    where org_id = ${orgId} and owner_id = ${person} and kind = 'private'`.execute(db);
  const audience = own.rows[0]?.id;
  if (audience === undefined) return undefined;
  const head = await sql`select 1 from audience_head
    where org_id = ${orgId} and audience_id = ${audience} for update`.execute(db);
  return head.rows.length === 0 ? undefined : audience;
}

/** Locks the person's sessions: see `hold`. */
export async function holdSessions(db: Db, orgId: string, person: string): Promise<void> {
  // Their sessions, before anything of theirs is changed: a write that names one, and arrives from
  // here on, waits for the departure and finds it done (`moved.ts`). Without it a write could land
  // between the statements that move what hangs off a session and the one that moves the session.
  await sql`select id from sessions
    where org_id = ${orgId} and principal_id = ${person} for update`.execute(db);
}

/**
 * Takes the locks, in their order, and reads under them that the person is live here and does not
 * run the organization: the answer when they are not, and otherwise what is theirs to carry.
 */
async function hold(
  db: Db,
  orgId: string,
  person: string,
): Promise<Held | "already" | "administrator"> {
  const audience = await holdOwn(db, orgId, person);
  if (audience === undefined) return "already";
  const found = await sql<{ displayName: string; subject: string; administrator: boolean }>`
    select display_name, subject, administrator from principals
    where org_id = ${orgId} and id = ${person} and removed_at is null for update`.execute(db);
  const me = found.rows[0];
  if (me === undefined) return "already";
  if (me.administrator) return "administrator";
  await holdSessions(db, orgId, person);
  return { audience, name: me.displayName, subject: me.subject };
}

/**
 * A citation between what goes and what stays cannot stay a key across two organizations: it is
 * deleted, and the live fact that cited is returned, to be flagged.
 */
async function cutCitations(db: Db, orgId: string, audience: string): Promise<Cut[]> {
  const cuts = await sql<Cut>`select f.id as fact, f.audience_id as audience, g.id as other
    from cited_facts c
    join facts f on f.org_id = c.org_id and f.id = c.fact_id
    join facts g on g.org_id = c.org_id and g.id = c.cited_fact
    where c.org_id = ${orgId} and (f.audience_id = ${audience}) <> (g.audience_id = ${audience})
      and ${live("f")}`.execute(db);
  await sql`delete from cited_facts c using facts f, facts g
    where c.org_id = ${orgId} and f.org_id = ${orgId} and g.org_id = ${orgId}
      and f.id = c.fact_id and g.id = c.cited_fact
      and (f.audience_id = ${audience}) <> (g.audience_id = ${audience})`.execute(db);
  return cuts.rows;
}

/** What is carried, from one organization to another: the person and their own audience. */
export interface Carried {
  readonly from: string;
  readonly to: string;
  readonly person: { readonly id: string; readonly audience: string };
}

/**
 * The projects the moved rows name exist in the new organization (and a repository's choice,
 * which was about the people of the old one, is dropped; a named project's or a folder's stays,
 * with no group). Returns the keys, for the old organization to drop the ones nothing there names.
 * A project the team has already is taken up by an update that changes nothing, which locks it: a
 * teammate deleting it as the person comes in waits, and cannot take it from under the moved rows.
 */
async function carryProjects(db: Db, { from, to, person }: Carried): Promise<string[]> {
  const mine = HOLDERS.map(([table, ownedBy]) =>
    ownedBy === "audience"
      ? sql`select project from ${sql.table(table)} where org_id = ${from} and audience_id = ${person.audience}`
      : sql`select project from ${sql.table(table)} where org_id = ${from} and principal_id = ${person.id}`,
  );
  // A name the person's calls still carry is a key the new organization needs as well.
  const names = sql`select name from project_names where org_id = ${from} and principal_id = ${person.id}`;
  const named = await sql<{ project: string }>`${sql.join([...mine, names], sql` union `)}`.execute(
    db,
  );
  const keys = named.rows.map((row) => row.project);
  await sql`insert into projects (org_id, key, kind)
    select ${to}, key, kind from projects where org_id = ${from} and key = any(${keys}::text[])
    on conflict (org_id, key) do update set kind = projects.kind`.execute(db);
  await sql`delete from project_choices c using projects p
    where c.org_id = ${from} and c.principal_id = ${person.id}
      and p.org_id = c.org_id and p.key = c.project and p.kind = 'repository'`.execute(db);
  await sql`update project_choices set audience_id = null
    where org_id = ${from} and principal_id = ${person.id}`.execute(db);
  return keys;
}

/** A transaction for a move: the keys name rows of an organization that has not its parent row for a moment. */
export function inMove<T>(db: Db, run: (trx: Db) => Promise<T>): Promise<T> {
  return db.transaction().execute(async (trx) => {
    await sql`set constraints all deferred`.execute(trx);
    return run(trx);
  });
}

/** Changes `org_id` on every row of the person's, table by table as `DEPARTURE` names them. */
async function carryRows(db: Db, { from, to, person }: Carried): Promise<void> {
  const mine = sql`select id from sessions where org_id = ${from} and principal_id = ${person.id}`;
  await sql`update outbox set org_id = ${to}
    where org_id = ${from} and (audience_id = ${person.audience} or (kind = 'digest' and subject in (${mine})))`.execute(
    db,
  );
  await sql`update session_turns set org_id = ${to}
    where org_id = ${from} and session_id in (${mine})`.execute(db);
  const facts = sql`select id from facts where org_id = ${from} and audience_id = ${person.audience}`;
  for (const table of ["fact_idents", "cited_facts"])
    await sql`update ${sql.table(table)} set org_id = ${to}
      where org_id = ${from} and fact_id in (${facts})`.execute(db);
  for (const table of OF_THE_AUDIENCE)
    await sql`update ${sql.table(table)} set org_id = ${to}
      where org_id = ${from} and ${sql.ref(audienceColumn(table))} = ${person.audience}`.execute(
      db,
    );
  for (const table of ["sessions", "project_choices", "project_names"])
    await sql`update ${sql.table(table)} set org_id = ${to}
      where org_id = ${from} and principal_id = ${person.id}`.execute(db);
  await sql`update model_spend set principal_id = null
    where org_id = ${from} and principal_id = ${person.id}`.execute(db);
}

/** What `relocate` moves and what it writes of its own. */
export interface Relocation extends Carried {
  readonly at: Date;
  /** Ids for what the move itself writes: the flags on facts whose source moved or stayed. */
  readonly id: NewId;
}

/**
 * Moves the person's rows from one organization to another, under the locks the caller took: the
 * old row ends as a removed person's, `lock` takes the heads of the groups that are touched (the
 * person's own groups, the ones a cut citation flags, and the new organization's), and `arrive`
 * makes the person live in the new organization.
 */
export async function relocate(
  trx: Db,
  move: Relocation,
  lock: (groups: readonly string[]) => Promise<void>,
  arrive: () => Promise<void>,
): Promise<void> {
  const { from, to, person, at, id } = move;
  const cuts = await cutCitations(trx, from, person.audience);
  const staying = cuts.filter((cut) => cut.audience !== person.audience);
  const groups = inLockOrder(
    new Set([...(await groupIdsOf(trx, from, person.id)), ...staying.map((cut) => cut.audience)]),
  );
  await lock(groups);
  await removeIn(trx, from, person.id, at);
  await sql`update principals set subject = ${`left:${from}:${person.id}`}
    where org_id = ${from} and id = ${person.id}`.execute(trx);
  await arrive();
  const keys = await carryProjects(trx, move);
  await carryRows(trx, move);
  await dropIfUnheld(trx, from, keys);
  for (const cut of cuts)
    await flagCut(trx, cut.audience === person.audience ? to : from, cut, at, id);
}

/**
 * The person's departure. "left" once they are in a new organization of their own; "already" when
 * they are not live here (they left, or were removed, before this ran); "administrator" when they
 * are the one who runs it, which only a handing over changes.
 */
export async function leaveIn(
  db: Db,
  leaving: Leaving,
): Promise<"left" | "already" | "administrator"> {
  const { orgId, principalId, newOrgId, at, id } = leaving;
  return inMove(db, async (trx) => {
    const held = await hold(trx, orgId, principalId);
    if (typeof held === "string") return held;
    const person = { id: principalId, audience: held.audience };
    await relocate(
      trx,
      { from: orgId, to: newOrgId, person, at, id },
      (groups) => lockHeads(trx, orgId, groups),
      async () => {
        await sql`insert into principals (org_id, id, display_name, subject, administrator)
          values (${newOrgId}, ${principalId}, ${held.name}, ${held.subject}, true)`.execute(trx);
      },
    );
    return "left";
  });
}
