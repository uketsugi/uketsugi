/**
 * A person's own data: all of it, taken away as a document, and the deletion of the account
 * with all of it. What is theirs is what they wrote: their facts, the tasks they published, the
 * notes their agents left on tasks and in sessions, and their choices of projects. What they only
 * read is not.
 *
 * Deleting an account flags the facts that cite what the person shared, then deletes everything of
 * theirs in one transaction under their own row (`eraseAccount`): their facts and tasks wherever
 * they now are, their projects, sessions and choices, their confirmations and notes on other
 * people's records, their credentials, and their name. It is done in full or it changes nothing,
 * whatever a leave, a join, a removal or a hand-over does at the same time. The row of
 * the account stays with no name, so a person removed this way is refused at sign-in as one an
 * operator removed is. The log keeps what it holds of acts they did on other people's records, which
 * are ids and codes and no text, under that row.
 */
import {
  DELETE_ACCOUNT_WORDS,
  type AccountContents,
  type AccountDeleted,
  type AccountDeletion,
  type MyData,
} from "@uketsugi/contracts";
import { scopeOf } from "../context.ts";
import type { Caller, Group, ReadScope } from "../domain.ts";
import { forbidden, invalidInput } from "../failure.ts";
import { stillHere } from "../identity.ts";
import { apiFacts } from "../facts/views.ts";
import type { CorePorts } from "../ports.ts";
import type { LeftTeam } from "../store-port.ts";
import { listProjects } from "../project.ts";
import { allFacts, factSection } from "./facts/export.ts";
import { flagCiting } from "./facts/write.ts";

type Ports = Pick<CorePorts, "store" | "clock" | "ids" | "embedder">;

/**
 * Where the person's records can be: their own audience and every group of the organization,
 * those they have left included, since what they shared stays in the group when they leave it.
 * Used only to find what they wrote, by author; what they may read is `scopeOf`.
 */
async function wherever(ports: Pick<CorePorts, "store">, caller: Caller): Promise<ReadScope> {
  const groups = await ports.store.directory.groups(caller.orgId);
  return {
    orgId: caller.orgId,
    audienceIds: [caller.privateAudienceId, ...groups.map((g) => g.id)],
  };
}

/**
 * A team the person has left, as the person who wrote there: the groups it holds are all the
 * records of theirs it has (their own audience moved with them), none of them one they are in.
 */
async function leftTeam(
  ports: Pick<CorePorts, "store">,
  caller: Caller,
  orgId: string,
): Promise<{ as: Caller; scope: ReadScope }> {
  const groups = await ports.store.directory.groups(orgId);
  const audienceIds = groups.map((group) => group.id);
  const as = { ...caller, orgId, groups: [], visibleAudienceIds: audienceIds };
  return { as, scope: { orgId, audienceIds } };
}

/** Reads each team the person has left, with how they read what they wrote there. */
async function inEachTeamLeft<T>(
  ports: Pick<CorePorts, "store">,
  caller: Caller,
  read: (left: { team: LeftTeam; as: Caller; scope: ReadScope }) => Promise<T>,
): Promise<T[]> {
  const teams = await ports.store.directory.leftTeams(caller.principalId, caller.orgId);
  return Promise.all(
    teams.map(async (team) => read({ team, ...(await leftTeam(ports, caller, team.orgId)) })),
  );
}

/** What the person wrote in one organization, in the document's shape. */
async function writtenIn(ports: Ports, as: Caller, scope: ReadScope, groups: readonly Group[]) {
  const { store } = ports;
  const me = as.principalId;
  const mine = (await allFacts(ports, scope, {})).filter((fact) => fact.author === me);
  const asked = { person: me, limit: await store.tasks.count(scope, { person: me }) };
  const tasks = (await store.tasks.list(scope, asked)).filter((task) => task.publisher === me);
  return {
    facts: await apiFacts(ports, { ...as, groups }, mine),
    tasks: tasks.map((task) => ({
      id: task.id,
      project: task.project,
      title: task.title,
      description: task.description,
      state: task.state,
      created_at: task.createdAt.toISOString(),
      updated_at: task.updatedAt.toISOString(),
    })),
    task_notes: (await store.tasks.notesBy(scope, me)).map((note) => ({
      task: note.taskId,
      kind: note.kind,
      text: note.text,
      at: note.at.toISOString(),
    })),
  };
}

/** Everything the person wrote, as the document they download: in their organization and in every team they have left. */
export async function exportMine(ports: Ports, caller: Caller): Promise<MyData> {
  await stillHere(ports, caller);
  const data = await exportHere(ports, caller);
  // A departure in the middle of the reading leaves a document with the private memory missing: refused.
  await stillHere(ports, caller);
  return data;
}

async function exportHere(ports: Ports, caller: Caller): Promise<MyData> {
  const { store } = ports;
  // A record in a group the person has left is labelled with that group, as the contents page does.
  const groups = (await store.directory.groups(caller.orgId)).map(({ id, name }) => ({ id, name }));
  const here = await writtenIn(ports, caller, await wherever(ports, caller), groups);
  const left = await inEachTeamLeft(ports, caller, async ({ team, as, scope }) => {
    const named = (await store.directory.groups(team.orgId)).map(({ id, name }) => ({ id, name }));
    return writtenIn(ports, as, scope, named);
  });
  const sessions = await store.sessions.recent(
    caller.orgId,
    caller.principalId,
    Number.MAX_SAFE_INTEGER,
  );
  return {
    version: 1,
    exported_at: ports.clock.now().toISOString(),
    projects: (await listProjects(ports, caller)).projects,
    facts: [here, ...left].flatMap((written) => written.facts),
    tasks: [here, ...left].flatMap((written) => written.tasks),
    task_notes: [here, ...left].flatMap((written) => written.task_notes),
    session_notes: sessions.flatMap(({ project, clientName, note }) =>
      note === null || note.text === ""
        ? []
        : [
            {
              project,
              client: clientName,
              text: note.text,
              final: note.final,
              at: note.at.toISOString(),
            },
          ],
    ),
  };
}

/** The same, to be read: a Markdown document, a section a project. */
export function renderMine(data: MyData): string {
  const keys = [...new Set([...data.facts, ...data.tasks].map((record) => record.project))].sort();
  const sections = keys.flatMap((key) => {
    const facts = data.facts.filter((fact) => fact.project === key);
    const tasks = data.tasks.filter((task) => task.project === key);
    return [
      `# ${key}`,
      "",
      ...facts.map(factSection),
      ...tasks.flatMap((task) => [
        `## Task: ${task.title}`,
        "",
        ...(task.description === null ? [] : [task.description.trim(), ""]),
        `- State: ${task.state} · updated ${task.updated_at}`,
        ...data.task_notes
          .filter((note) => note.task === task.id)
          .map((note) => `- ${note.kind} ${note.at}: ${note.text.replace(/\s+/g, " ").trim()}`),
        `- Id: ${task.id}`,
        "",
      ]),
    ];
  });
  const mine = new Set(data.tasks.map((task) => task.id));
  const elsewhere = data.task_notes
    .filter((note) => !mine.has(note.task))
    .map(
      (note) =>
        `- ${note.at} · ${note.kind} on task ${note.task}: ${note.text.replace(/\s+/g, " ").trim()}`,
    );
  const notes = data.session_notes.flatMap((note) => [
    `- ${note.at} · ${note.client} · ${note.project ?? "no project"}: ${note.text.replace(/\s+/g, " ").trim()}`,
  ]);
  return [
    "# Everything of yours in uketsugi",
    "",
    `Exported at ${data.exported_at}`,
    "",
    ...sections,
    ...(elsewhere.length === 0 ? [] : ["# Notes on other people's tasks", "", ...elsewhere, ""]),
    ...(notes.length === 0 ? [] : ["# Session notes", "", ...notes, ""]),
  ].join("\n");
}

const BLOCKED =
  "You are the administrator of this organization and other people are in it. Hand the organization over to one of them on the Groups page, then delete your account.";

/** Why the account cannot be deleted now; null when it can. */
async function blockedBy(ports: Pick<CorePorts, "store">, caller: Caller): Promise<string | null> {
  const people = await ports.store.directory.people(caller.orgId);
  const first = people.find((person) => person.administrator);
  if (first?.id !== caller.principalId || people.length < 2) return null;
  return BLOCKED;
}

/** What deleting the account takes, what it takes from each group, and what of other people's stays. */
export async function accountContents(ports: Ports, caller: Caller): Promise<AccountContents> {
  await stillHere(ports, caller);
  const contents = await contentsHere(ports, caller);
  await stillHere(ports, caller);
  return contents;
}

async function contentsHere(ports: Ports, caller: Caller): Promise<AccountContents> {
  const { store } = ports;
  const held = await store.projects.authored(await wherever(ports, caller), caller.principalId);
  const groups = (await store.directory.groups(caller.orgId)).flatMap((group) => {
    const shared = held.byAudience.get(group.id);
    if (shared === undefined) return [];
    const others = group.members.filter((member) => member !== caller.principalId).length;
    return [{ name: group.name, other_members: others, ...shared }];
  });
  const mine = await store.projects.listOf(caller.orgId, caller.principalId);
  const there = await Promise.all(
    mine.map((project) =>
      store.projects.holdings(scopeOf(caller), caller.principalId, project.key),
    ),
  );
  // What they wrote in a team they have left is still there, under their name, and goes with the account.
  const left = await inEachTeamLeft(ports, caller, async ({ team, scope }) => ({
    team,
    wrote: await store.projects.authored(scope, caller.principalId),
  }));
  const elsewhere = (field: "facts" | "tasks" | "taskNotes" | "confirmations") =>
    left.reduce((sum, one) => sum + one.wrote[field], 0);
  return {
    facts: held.facts + elsewhere("facts"),
    tasks: held.tasks + elsewhere("tasks"),
    sessions: held.sessions,
    task_notes: held.taskNotes + elsewhere("taskNotes"),
    confirmations: held.confirmations + elsewhere("confirmations"),
    groups,
    left_teams: left.map(({ team, wrote }) => ({
      left_at: team.leftAt.toISOString(),
      facts: wrote.facts,
      tasks: wrote.tasks,
    })),
    others_facts: there.reduce((sum, one) => sum + one.othersFacts, 0),
    others_tasks: there.reduce((sum, one) => sum + one.othersTasks, 0),
    blocked: await blockedBy(ports, caller),
  };
}

/**
 * Flags the facts that cite what the person wrote in a group, one they are in or one they have
 * left, or in a group of a team they left: doubt travels one step, as it does when a project is
 * deleted. It runs before the deletion, since a deleted fact takes the citations to it, and it
 * changes nothing the person holds: a deletion that is then refused leaves flags on facts that
 * cite what is still there, which the next try finds raised already.
 */
async function flagWhatCitedTheirGroups(ports: Ports, caller: Caller): Promise<void> {
  const teams = [
    caller.orgId,
    ...(await ports.store.directory.leftTeams(caller.principalId, caller.orgId)).map(
      (team) => team.orgId,
    ),
  ];
  for (const orgId of teams) {
    for (const group of await ports.store.directory.groups(orgId)) {
      const scope = { orgId, audienceIds: [group.id] };
      const written = (await allFacts(ports, scope, {})).filter(
        (f) => f.author === caller.principalId,
      );
      if (written.length === 0) continue;
      const target = { orgId, audienceId: group.id, at: ports.clock.now() };
      await ports.store.unit(target, async (unit) => {
        for (const fact of written) await flagCiting(ports, unit, null, fact.id);
      });
    }
  }
}

/** Refuses, in the words a deletion gives before it begins, when there are other people in the organization. */
async function refuseIfOthers(ports: Ports, caller: Caller): Promise<void> {
  const blocked = await blockedBy(ports, caller);
  if (blocked !== null) throw forbidden(blocked, "Remove the other people, then try again.");
}

/** Deletes the account as `accountContents` showed it, once the person has typed the words that confirm it. */
export async function deleteAccount(
  ports: Ports,
  caller: Caller,
  input: AccountDeletion,
): Promise<AccountDeleted> {
  await stillHere(ports, caller);
  await refuseIfOthers(ports, caller);
  if (input.confirm.trim() !== DELETE_ACCOUNT_WORDS) {
    throw invalidInput(
      "The words typed are not the ones that delete an account.",
      `Type ${DELETE_ACCOUNT_WORDS} to confirm.`,
    );
  }
  await flagWhatCitedTheirGroups(ports, caller);
  // One transaction under the person's row deletes all of it, or nothing: a call that meets a
  // move, or a team with other people in it, changes nothing and says so.
  const erased = await ports.store.directory.eraseAccount(
    caller.orgId,
    caller.principalId,
    ports.clock.now(),
  );
  // Read under the person's row, where a handing over cannot slip in: nothing was deleted.
  if (erased === null) throw forbidden(BLOCKED, "Remove the other people, then try again.");
  return {
    facts: erased.facts,
    tasks: erased.tasks,
    sessions: erased.sessions,
    credentials_ended: erased.credentials,
  };
}
