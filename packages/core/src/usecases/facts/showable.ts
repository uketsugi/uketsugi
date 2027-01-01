/**
 * What of a person's own the group a project is shared with does not read yet, and they could
 * show: the list on the page that shows it in one act, each with the exact words it would show.
 */
import type { ProjectNamed, ShowableList } from "@uketsugi/contracts";
import { sharedWithWords } from "@uketsugi/contracts";
import { scopeOf } from "../../context.ts";
import { EVERYONE, type Caller } from "../../domain.ts";
import { isLive } from "../../facts/duplicates.ts";
import { showableOf } from "../../facts/seen.ts";
import type { CorePorts } from "../../ports.ts";
import { projectFilter } from "../../project.ts";
import { standingOf } from "../../sharing.ts";
import { allFacts } from "./all-facts.ts";

/** The facts of the caller's own in one project that they could show to the group it is shared with, newest first; none, and no group, while it is private. */
export async function listShowable(
  ports: CorePorts,
  caller: Caller,
  input: ProjectNamed,
): Promise<ShowableList> {
  const project = await projectFilter(ports, caller, input.project, "facts");
  const { group } = await standingOf(ports, caller, project ?? input.project);
  if (group === null) return { group: null, facts: [] };
  const own = await allFacts(ports, scopeOf(caller), { project, author: caller.principalId });
  const found = await Promise.all(
    own.filter(isLive).map((fact) => showableOf(ports, caller, fact)),
  );
  return {
    group: group.name === EVERYONE ? sharedWithWords(group.name) : group.name,
    facts: found.filter((one) => one !== null),
  };
}
