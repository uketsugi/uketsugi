/**
 * What a person who was taken out of a group still has in its project: the facts and tasks they
 * wrote, in the group's audience and their own. They read them, export them and delete them from
 * their own page. Nothing others wrote reaches them: not who reviewed a fact or what they said,
 * not a note on a task or who holds it. A task that somebody else has written in belongs to the
 * group's work and is not theirs to delete.
 */
import type { ApiFact, ApiTask, FactDetail, FactPage, TaskPage } from "@uketsugi/contracts";
import type { ForgottenWritten } from "./departure-port.ts";
import type { Caller, ReadScope } from "./domain.ts";
import { apiFacts } from "./facts/views.ts";
import { leftIn, type LeftGroup } from "./left-group.ts";
import type { CorePorts } from "./ports.ts";
import type { Unit } from "./store-port.ts";
import { allFacts, exportable } from "./usecases/facts/all-facts.ts";
import { flagCiting } from "./usecases/facts/write.ts";
import { apiTask } from "./tasks/views.ts";
import { viewerOf } from "./usecases/tasks/shared.ts";

type ReadPorts = Pick<CorePorts, "store" | "clock">;
type Ports = Pick<CorePorts, "store" | "clock" | "ids" | "embedder">;

/**
 * Where what a person wrote is read after they are out: a project, and the scope that reaches it.
 * A group they are out of names the group; a team they have left has none.
 */
export interface LeftReach {
  readonly key: string;
  readonly reach: ReadScope;
  readonly group?: string;
}

/** A fact of theirs as they may read it after they are out: their own words, none of anybody else's, and nothing to do with it but read it. */
export function bare(fact: ApiFact, left: LeftReach): ApiFact {
  return {
    ...fact,
    flags: [],
    trust: "unreviewed",
    // What colleagues did since (a confirmation, a touch that moves the time) is not the leaver's to read.
    status: fact.status === "superseded" ? "superseded" : "unconfirmed",
    updated_at: fact.created_at,
    superseded_by: null,
    confirmed_at: null,
    can_confirm: false,
    cannot_confirm: undefined,
    can_correct: false,
    ...(left.group === undefined ? {} : { left_group: left.group }),
  };
}

/** The projects of groups the person is out of, that hold what they wrote: the one a key names, or all of them. What the list, one fact and the export all read. */
export async function leftProjects(
  ports: Pick<CorePorts, "store">,
  caller: Caller,
  key: string | undefined,
): Promise<LeftGroup[]> {
  const keys =
    key === undefined
      ? (await ports.store.projects.listOf(caller.orgId, caller.principalId)).map((one) => one.key)
      : [key];
  const found = await Promise.all(keys.map((one) => leftIn(ports, caller, one)));
  return found.filter((left) => left !== null);
}

/** What of a left project the person reads: the facts they wrote there, and none of anybody else's. */
const theirs = (caller: Caller, left: LeftReach) => ({
  project: left.key,
  author: caller.principalId,
});

/** One of their facts by its id, opened from their list; null for any other, which reads as it did. */
export async function leftFact(
  ports: Pick<CorePorts, "store">,
  caller: Caller,
  id: string,
): Promise<FactDetail | null> {
  for (const left of await leftProjects(ports, caller, undefined)) {
    const fact = await ports.store.facts.get(left.reach, id);
    if (fact === null || fact.author !== caller.principalId) continue;
    const [view] = await apiFacts(ports, caller, [fact]);
    if (view !== undefined) return { fact: bare(view, left), confirmations: [], history: [] };
  }
  return null;
}

/** Their facts in the project, newest first, as the page shows them: what the person wrote, and no word of anybody else's. */
export async function leftFacts(
  ports: ReadPorts,
  caller: Caller,
  left: LeftReach,
  page: { before?: { updatedAt: Date; id: string }; limit: number },
): Promise<FactPage> {
  const rows = await ports.store.facts.list(left.reach, {
    ...theirs(caller, left),
    before: page.before,
    limit: page.limit + 1,
  });
  const shown = rows.slice(0, page.limit);
  const last = shown.at(-1);
  const facts = await apiFacts(ports, caller, shown);
  return {
    facts: facts.map((fact) => bare(fact, left)),
    next:
      rows.length > page.limit && last !== undefined
        ? `${last.updatedAt.toISOString()}~${last.id}`
        : null,
  };
}

/** All their facts in a left project, as the export has them: those the list pages through, with their text. */
export async function leftExport(
  ports: ReadPorts,
  caller: Caller,
  left: LeftReach,
): Promise<ApiFact[]> {
  const stored = await allFacts(ports, left.reach, theirs(caller, left));
  return (await exportable(ports, caller, stored)).map((fact) => bare(fact, left));
}

/** Their tasks in the project, with no note and no holder: what they published. */
export async function leftTasks(
  ports: ReadPorts,
  caller: Caller,
  left: LeftReach,
  limit: number,
): Promise<TaskPage> {
  const all = await ports.store.tasks.list(left.reach, {
    project: left.key,
    person: caller.principalId,
    limit,
  });
  const mine = all.filter((task) => task.publisher === caller.principalId);
  // What colleagues did to a task since (a claim, a note, a close, each of which moves the version
  // and the time) is not the leaver's to read: it is shown as it was published.
  const bare = mine.map((task) => ({
    ...task,
    lease: null,
    state: "open" as const,
    version: 1,
    updatedAt: task.createdAt,
  }));
  const viewer = await viewerOf(ports, { caller }, ports.clock.now(), { tasks: bare, notes: [] });
  const tasks: ApiTask[] = bare.map((task) =>
    apiTask(task, null, viewer, { reader: caller, whole: false, sharedWith: new Map() }),
  );
  return { tasks: tasks.map((task) => ({ ...task, can_close: false })), matched: tasks.length };
}

/**
 * Flags the facts that cite what the person wrote in a group's audience (in one project, or in
 * all), as doubt travels one step when what they wrote is deleted. `alongside` runs in the same
 * unit, which is opened even where they wrote no fact. Returns how many facts they wrote there.
 */
export async function flagWhatCited(
  ports: Ports,
  person: { orgId: string; principalId: string },
  groupId: string,
  options: { project?: string; alongside?: (unit: Unit) => Promise<void> } = {},
): Promise<number> {
  const { orgId, principalId } = person;
  const scope = { orgId, audienceIds: [groupId] };
  const written = await allFacts(ports, scope, { author: principalId, project: options.project });
  if (written.length === 0 && options.alongside === undefined) return 0;
  const target = { orgId, audienceId: groupId, at: ports.clock.now() };
  await ports.store.unit(target, async (unit) => {
    for (const fact of written) await flagCiting(ports, unit, null, fact.id);
    await options.alongside?.(unit);
  });
  return written.length;
}

/**
 * Deletes what they wrote in the project, in the group's audience and their own; the facts that
 * cited it are flagged first, as when a project is deleted. Returns how many facts and tasks went.
 */
export async function deleteLeft(
  ports: Ports,
  caller: Caller,
  left: LeftGroup,
): Promise<ForgottenWritten> {
  let gone: ForgottenWritten = { facts: 0, tasks: 0 };
  await flagWhatCited(ports, caller, left.groupId, {
    project: left.key,
    alongside: async (unit) => {
      gone = await unit.forgetWritten(caller.principalId, left.key);
    },
  });
  return gone;
}

/** How many of their tasks in the project the group's work has taken up, which `deleteLeft` leaves. */
export function tasksLeft(ports: ReadPorts, caller: Caller, left: LeftGroup): Promise<number> {
  const group = { orgId: caller.orgId, audienceIds: [left.groupId] };
  return ports.store.projects.tasksThatStay(group, caller.principalId, left.key, ports.clock.now());
}
