/**
 * What a person who left a team, or was removed from it, still has in it: the facts, tasks and
 * notes on tasks they wrote where the team's people can read them, by project, and nothing that
 * anybody else wrote. They read them, and delete one at a time or a project's at once, from a page
 * of their own. It is the way a group they are out of is read and deleted (`left-group-records.ts`),
 * with the team's groups together as the scope.
 *
 * Nothing of the team reaches them beyond their own words: a note they wrote on somebody else's
 * task shows its text and not the task, and a project is listed only where they wrote.
 */
import type { LeftTeamForget, LeftTeamForgotten, LeftTeams } from "@uketsugi/contracts";
import type { Caller, ReadScope } from "./domain.ts";
import { notFound } from "./failure.ts";
import { stillHere, whileHere } from "./identity.ts";
import { flagWhatCited, leftExport, leftTasks } from "./left-group-records.ts";
import type { CorePorts } from "./ports.ts";
import type { LeftTeam } from "./store-port.ts";
import { allFacts } from "./usecases/facts/all-facts.ts";
import { flagCiting } from "./usecases/facts/write.ts";

type Ports = Pick<CorePorts, "store" | "clock" | "ids" | "embedder">;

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
export async function inEachTeamLeft<T>(
  ports: Pick<CorePorts, "store">,
  caller: Caller,
  read: (left: { team: LeftTeam; as: Caller; scope: ReadScope }) => Promise<T>,
): Promise<T[]> {
  const teams = await ports.store.directory.leftTeams(caller.principalId, caller.orgId);
  return Promise.all(
    teams.map(async (team) => read({ team, ...(await leftTeam(ports, caller, team.orgId)) })),
  );
}

type Project = LeftTeams["teams"][number]["projects"][number];

/** The projects of a team where the person wrote a fact, a task or a note, each with what they wrote. */
async function projectsOf(ports: Ports, as: Caller, scope: ReadScope): Promise<Project[]> {
  const { store } = ports;
  const me = as.principalId;
  const facts = await allFacts(ports, scope, { author: me });
  const all = await store.tasks.list(scope, {
    person: me,
    limit: await store.tasks.count(scope, { person: me }),
  });
  const mine = all.filter((task) => task.publisher === me);
  const notes = await store.tasks.notesBy(scope, me);
  const noted = await Promise.all(notes.map((note) => store.tasks.get(scope, note.taskId)));
  const keys = new Set([
    ...facts.map((fact) => fact.project),
    ...mine.map((task) => task.project),
    ...noted.flatMap((task) => (task === null ? [] : [task.project])),
  ]);
  return Promise.all(
    [...keys].sort().map(async (key) => {
      const reach = { key, reach: scope };
      const { tasks } = await leftTasks(ports, as, reach, Math.max(all.length, 1));
      return {
        project: key,
        facts: await leftExport(ports, as, reach),
        tasks,
        notes: notes.flatMap((note, n) =>
          noted[n]?.project === key
            ? [{ id: note.id, kind: note.kind, text: note.text, at: note.at.toISOString() }]
            : [],
        ),
      };
    }),
  );
}

/** What the person wrote in each team they have left, by project: what they read, export and delete there. */
export async function leftTeams(ports: Ports, caller: Caller): Promise<LeftTeams> {
  const teams = await whileHere(ports, caller, () =>
    inEachTeamLeft(ports, caller, async ({ team, as, scope }) => {
      const groups = await ports.store.directory.groups(team.orgId);
      return {
        team: team.orgId,
        left_at: team.leftAt.toISOString(),
        projects: await projectsOf(ports, { ...as, groups }, scope),
      };
    }),
  );
  return { teams: teams.filter((team) => team.projects.length > 0) };
}

/** What one deletion took, and how many of the person's tasks it left because the team's work holds them. */
type Taken = Omit<LeftTeamForgotten, "kept">;

/**
 * Deletes one fact or task of theirs, in the group that holds it: the facts that cited a fact are
 * flagged in the same unit, and a task the team's work holds stays, so nothing goes.
 */
async function deleteOne(
  ports: Ports,
  as: Caller,
  scope: ReadScope,
  input: LeftTeamForget & { kind: "fact" | "task" },
) {
  const id = input.id ?? "";
  const found =
    input.kind === "fact"
      ? await ports.store.facts.get(scope, id)
      : await ports.store.tasks.get(scope, id);
  const writer = found === null ? null : "author" in found ? found.author : found.publisher;
  if (found === null || writer !== as.principalId || found.project !== input.project) {
    throw notFound(input.kind === "fact" ? "listed fact" : "listed task", id);
  }
  const target = { orgId: as.orgId, audienceId: found.audienceId, at: ports.clock.now() };
  return ports.store.unit(target, async (unit) => {
    if (input.kind === "fact") await flagCiting(ports, unit, null, id);
    return unit.forgetWritten(as.principalId, found.project, { kind: input.kind, id });
  });
}

/** Deletes one note they wrote, in whichever group of the team holds it. */
async function deleteNote(ports: Ports, as: Caller, scope: ReadScope, id: string) {
  const mine = await ports.store.tasks.notesBy(scope, as.principalId);
  if (!mine.some((note) => note.id === id)) throw notFound("listed task", id);
  let gone = 0;
  for (const audienceId of scope.audienceIds) {
    const target = { orgId: as.orgId, audienceId, at: ports.clock.now() };
    gone += await ports.store.unit(target, (unit) =>
      unit.forgetNotes(as.principalId, { id }),
    );
  }
  return gone;
}

/** Deletes everything they wrote in a project of the team, group by group, as a project of a group they are out of is deleted. */
async function deleteProject(ports: Ports, as: Caller, scope: ReadScope, project: string) {
  const taken = { facts: 0, tasks: 0, notes: 0 };
  for (const groupId of scope.audienceIds) {
    await flagWhatCited(ports, as, groupId, {
      project,
      alongside: async (unit) => {
        // Notes first: a deleted task of theirs takes the notes on it, which the person was shown.
        taken.notes += await unit.forgetNotes(as.principalId, { project });
        const gone = await unit.forgetWritten(as.principalId, project);
        taken.facts += gone.facts;
        taken.tasks += gone.tasks;
      },
    });
  }
  return taken;
}

/**
 * Deletes what the person wrote in a project of a team they have left: one fact, task or note,
 * or all of it. A deleted fact is gone for the team as if they had deleted it while in it, and the
 * facts that cited it are flagged; a task somebody else has written a note on, holds or closed
 * stays with the team's work, and the answer says how many stayed.
 */
export async function forgetInLeftTeam(
  ports: Ports,
  caller: Caller,
  input: LeftTeamForget,
): Promise<LeftTeamForgotten> {
  await stillHere(ports, caller);
  const [found] = (
    await inEachTeamLeft(ports, caller, async (left) => left)
  ).filter(({ team }) => team.orgId === input.team);
  if (found === undefined) throw notFound("listed project", input.project);
  const { as, scope } = found;
  const mine = (await projectsOf(ports, as, scope)).find((one) => one.project === input.project);
  if (mine === undefined) throw notFound("listed project", input.project);
  let taken: Taken;
  if (input.kind === undefined) taken = await deleteProject(ports, as, scope, input.project);
  else if (input.kind === "note") {
    taken = { facts: 0, tasks: 0, notes: await deleteNote(ports, as, scope, input.id ?? "") };
  } else taken = { ...(await deleteOne(ports, as, scope, { ...input, kind: input.kind })), notes: 0 };
  const asked = input.kind === "task" ? 1 : input.kind === undefined ? mine.tasks.length : 0;
  return { ...taken, kept: asked - taken.tasks };
}
