/**
 * What somebody who was taken out of a group is told of its project, and what is still theirs
 * there. A group's project is a name nobody outside the group can know; a person who wrote in it
 * and is out of the group is told so, since for them it is their own words that cannot be reached.
 */
import { scopeOf } from "./context.ts";
import type { Caller, Project, ReadScope } from "./domain.ts";
import { ToolFailure } from "./failure.ts";
import { namesFor } from "./context.ts";
import type { CorePorts } from "./ports.ts";

type Ports = Pick<CorePorts, "store">;

/**
 * Whether the caller may name a project and know it exists: any project, but a group's, which
 * only the group's people may. A person taken out of a group has none of its projects from then on,
 * and has them again if they are put back.
 */
export function visibleTo(caller: Caller, project: Project): boolean {
  return project.groupId === null || caller.groups.some((group) => group.id === project.groupId);
}

/**
 * The group a person is out of, how many facts and tasks of theirs are in its project, and the
 * scope that reaches them: their own audience and the group's, where what they shared stays.
 * Only what they wrote may be read through it.
 */
export interface LeftGroup {
  readonly group: string;
  readonly groupId: string;
  readonly key: string;
  readonly facts: number;
  readonly tasks: number;
  readonly reach: ReadScope;
}

/**
 * The group a person was taken out of, when the group's project holds a fact or a task they wrote;
 * null for a person who wrote nothing there, who was never in it as far as anything shows and is
 * told what anyone is who names a project nobody made. The caller has found the project not visible to them.
 */
export async function leftGroupOf(
  ports: Ports,
  caller: Caller,
  project: Project,
): Promise<LeftGroup | null> {
  if (project.groupId === null) return null;
  const own = scopeOf(caller);
  const reach = { orgId: own.orgId, audienceIds: [...own.audienceIds, project.groupId] };
  const held = await ports.store.projects.holdings(reach, caller.principalId, project.key);
  const [facts, tasks] = [Number(held.facts), Number(held.tasks)];
  if (facts + tasks === 0) return null;
  const group = (await ports.store.directory.groups(caller.orgId)).find(
    ({ id }) => id === project.groupId,
  );
  return group === undefined
    ? null
    : { group: group.name, groupId: group.id, key: project.key, facts, tasks, reach };
}

/** The refusal of a call that names the project of a group its caller is out of. */
export async function leftRefusal(
  ports: Ports,
  caller: Caller,
  left: LeftGroup,
): Promise<ToolFailure> {
  const administrator = (await ports.store.directory.people(caller.orgId)).find(
    (person) => person.administrator,
  );
  const names = await namesFor(
    ports,
    caller,
    administrator === undefined ? [] : [administrator.id],
  );
  const who =
    administrator === undefined
      ? "The person who runs this server"
      : administrator.id === caller.principalId
        ? "You"
        : (names.get(administrator.id) ?? "The person who runs this server");
  return new ToolFailure("forbidden", {
    what: `You are no longer in the group ${left.group}, so its project ${left.key} is closed to you.`,
    meaning:
      "Nothing was done. What you wrote there is kept and is yours: you can see it, export it and delete it on the dashboard's Projects page, except a task that somebody else has written a note on, claimed or closed, which stays with the group.",
    next: `${who} can put you back in ${left.group} on the Groups page; tell the person that. Until then use another project, or \`me\`.`,
  });
}

/**
 * The group's project a key names, when the caller was taken out of the group and wrote there;
 * null for every other name, which reads as it did.
 */
export async function leftIn(
  ports: Ports,
  caller: Caller,
  key: string | undefined,
): Promise<LeftGroup | null> {
  if (key === undefined) return null;
  const project = await ports.store.projects.find(caller.orgId, key);
  return project === null || visibleTo(caller, project)
    ? null
    : leftGroupOf(ports, caller, project);
}
