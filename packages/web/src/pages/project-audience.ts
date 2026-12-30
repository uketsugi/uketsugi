/**
 * Who sees a project shared with a group: said to the person who shares before they do and on the
 * project's row afterwards. A group they are alone in shows it to nobody; a team member the
 * administrator has not put in the group does not see it either, which is easy to miss when
 * somebody has just joined by a link.
 */
import { EVERYONE, type GroupList } from "@uketsugi/contracts";

/** Whether a person who is in the groups they are shown must name one to share with: any but `everyone` alone. */
export const namesGroup = (mine: readonly string[]): boolean =>
  mine.length > 1 || (mine.length === 1 && mine[0] !== EVERYONE);

/** What the person should know about who sees the project shared with `group`; null when nothing is amiss. */
export function audienceNote(
  list: GroupList | undefined,
  group: string | undefined,
): string | null {
  const found = list?.groups.find((one) => one.name === group);
  if (list === undefined || found === undefined || group === EVERYONE) return null;
  const inside = new Set(found.members.map((member) => member.id));
  if (inside.size === 1 && inside.has(list.you)) {
    return `You are the only person in ${group}, so nobody else sees this project. ${
      list.administrator
        ? "Add people to the group on the Groups page."
        : "The administrator adds people to a group, on the Groups page."
    }`;
  }
  const outside = list.people.filter((person) => !inside.has(person.id));
  if (outside.length === 0) return null;
  const names = outside.map((person) => person.name).join(", ");
  return `${names} ${outside.length === 1 ? "is" : "are"} on your team but not in ${group}, and so ${
    outside.length === 1 ? "does" : "do"
  } not see this project. Add them to the group on the Groups page.`;
}

/**
 * The machines that hold the same folder as this one under other names: a folder with no origin is
 * told apart by the machine's name, and two machines are never joined by guess, so the person is
 * told here and joins them by hand.
 */
export function sameFolderOn(project: { key: string }, all: readonly { key: string }[]): string[] {
  const split = (key: string) => {
    const folder = key.slice("file://".length);
    const at = folder.indexOf("/");
    return { machine: folder.slice(0, at), path: folder.slice(at) };
  };
  const here = split(project.key);
  return all
    .filter((other) => other.key.startsWith("file://") && other.key !== project.key)
    .map((other) => split(other.key))
    .filter((other) => other.path === here.path)
    .map((other) => other.machine);
}
