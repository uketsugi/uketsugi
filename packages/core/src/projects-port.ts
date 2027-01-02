/** The store's port for an organization's projects. */
import type {
  Caller,
  Choice,
  Group,
  NewGroupProject,
  PersonProject,
  Project,
  ProjectRef,
  ReadScope,
} from "./domain.ts";
import type { AccountHoldings, ProjectHoldings } from "./departure-port.ts";

/** An organization's projects, and each person's choice for the ones they work in. */
export interface ProjectsRepo {
  /** What the person holds in a project (what `forgetProject` would take) and what of other people's the scope shows there. */
  holdings(scope: ReadScope, person: string, project: string): Promise<ProjectHoldings>;
  /** How many of the person's tasks in a project the group's work has taken up (claimed, written in or closed by somebody else), which deleting what they wrote there leaves. */
  tasksThatStay(scope: ReadScope, person: string, project: string, at: Date): Promise<number>;
  /** What the person wrote in every project, where the scope reaches: what deleting the account takes. */
  authored(scope: ReadScope, person: string): Promise<AccountHoldings>;
  find(orgId: string, key: string): Promise<Project | null>;
  /** The project the person's name for it now means, when a join made it their name; null for a key that is no name of theirs. */
  nameFor(orgId: string, principalId: string, name: string): Promise<string | null>;
  /** The person's other names, by the project each means, in byte order. */
  otherNames(orgId: string, principalId: string): Promise<Map<string, string[]>>;
  /** The project with this key, created if it does not exist yet. */
  ensure(orgId: string, principalId: string, ref: ProjectRef): Promise<Project>;
  createForGroup(
    person: Pick<Caller, "orgId" | "principalId">,
    made: NewGroupProject,
  ): Promise<Project | "taken" | "no_owner">;
  /** For each group, the first part of the key its next project would have: its own, or the one it would be given; null where nothing makes one. */
  ownerParts(orgId: string, groups: readonly Group[]): Promise<Map<string, string | null>>;
  /**
   * The projects one person works in, by key: those a session of theirs made a call in or left a
   * note in, and those they made a choice for. A project where a session only began is not one
   * yet, and those a group of theirs owns. Another person's projects are not among them.
   */
  listOf(orgId: string, principalId: string): Promise<PersonProject[]>;
  /** The person's choice for a project; null while they have made none. */
  choice(orgId: string, principalId: string, project: string): Promise<Choice | null>;
  /** The person's choices for these projects, in one read: a project they made none for is not in it. */
  choicesAmong(
    person: { orgId: string; principalId: string },
    projects: readonly string[],
  ): Promise<ReadonlyMap<string, Choice>>;
  /**
   * Records the person's choice for a project; the one before it is replaced. `displayName`,
   * when given, becomes their name for the project; left out, the name they gave stays.
   */
  choose(
    orgId: string,
    principalId: string,
    project: string,
    groupId: string | null,
    displayName?: string,
  ): Promise<void>;
}
