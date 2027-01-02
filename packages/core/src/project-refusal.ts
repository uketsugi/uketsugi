/** What a call that names no project it may use is told. */
import type { Caller, PersonProject, ProjectRef } from "./domain.ts";
import { notYourProject, projectRequired, ToolFailure } from "./failure.ts";
import { leftGroupOf, leftRefusal, visibleTo } from "./left-group.ts";
import { OWN } from "./project.ts";
import type { CorePorts } from "./ports.ts";

type ProjectPorts = Pick<CorePorts, "store" | "clock">;

/** The most named projects a refusal lists. */
const REFUSAL_LIST_LIMIT = 20;

/** The person's named projects, but a group's they are out of: that is not theirs to name. */
async function namedProjects(ports: ProjectPorts, caller: Caller): Promise<PersonProject[]> {
  const projects = await ports.store.projects.listOf(caller.orgId, caller.principalId);
  return projects.filter((project) => project.kind === "named" && visibleTo(caller, project));
}

/**
 * The refusal of a call whose project is missing, malformed or not a known named project. Its text
 * is the fixed sentence, or, for a group's form of name, the one that says so; when the person has named projects, they follow it, since an agent
 * outside a repository can only learn a project's name from the person or from here.
 */
class ProjectRefusal extends ToolFailure {
  private readonly listed: string;

  constructor(named: readonly PersonProject[], base: ToolFailure) {
    const { text } = base;
    const keys = named.map((project) => project.key);
    super(
      "project_required",
      keys.length === 0 ? text : { ...text, details: { named_projects: keys } },
    );
    const shown = named
      .slice(0, REFUSAL_LIST_LIMIT)
      .map(({ key, displayName }) => (displayName === null ? key : `${key} (${displayName})`));
    const more = named.length - shown.length;
    this.listed =
      shown.length === 0
        ? ""
        : `\nYour named projects: ${shown.join(", ")}${more > 0 ? `, and ${more} more` : ""}`;
  }

  override toText(): string {
    return `${super.toText()}${this.listed}`;
  }
}

/** Whether a name is of a group's form, `<owner>/<slug>` with an owner other than the person's own `me`. */
const isGroupForm = (ref: ProjectRef): boolean =>
  ref.kind === "named" && !ref.key.startsWith("me/") && ref.key !== OWN;

/**
 * The refusal for this caller, of a call that named `ref` (null: none it could read): where the
 * name is a group's project that the caller wrote in and is out of the group of, that is said;
 * otherwise the fixed text, then the person's named projects.
 */
export async function projectRefusal(
  ports: ProjectPorts,
  caller: Caller,
  ref: ProjectRef | null,
): Promise<ToolFailure> {
  const { projects } = ports.store;
  const key =
    ref === null
      ? null
      : ((await projects.nameFor(caller.orgId, caller.principalId, ref.key)) ?? ref.key);
  const found = key === null ? null : await projects.find(caller.orgId, key);
  const left =
    found === null || visibleTo(caller, found) ? null : await leftGroupOf(ports, caller, found);
  if (left !== null) return leftRefusal(ports, caller, left);
  const base = ref !== null && isGroupForm(ref) ? notYourProject(ref.key) : projectRequired();
  return new ProjectRefusal(await namedProjects(ports, caller), base);
}
