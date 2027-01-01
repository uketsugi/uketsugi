import {
  oneLine,
  type ApiProject,
  type NewProjectRequest,
  type ProjectList,
} from "@uketsugi/contracts";
import { groupLine, notCreated } from "./project-lines.ts";
import { stillHere } from "./identity.ts";
import { scopeOf } from "./context.ts";
import {
  EVERYONE,
  type Caller,
  type PersonProject,
  type Project,
  type ProjectRef,
} from "./domain.ts";
import { invalidInput, notFound, projectRequired, ToolFailure } from "./failure.ts";
import type { CorePorts } from "./ports.ts";
import { remoteKey } from "./remote.ts";
import { asPerson, canShare, namedGroup, standing } from "./sharing.ts";

/** The person's own memory, for work no folder or repository names. */
export const OWN = "me";
const NAMED = /^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/;
/** `file://<machine>/<absolute path>`: the machine has no space, the path at least one part. */
const PATH_PROJECT = /^file:\/\/([^/\s]*)(\/[\s\S]*)$/i;

/**
 * The project a call names, in its canonical spelling, or null when the text is not one.
 *
 * A repository is `host/owner/name`. Its HTTPS and SSH remotes are accepted too
 * (`https://host/owner/name.git`, `git@host:owner/name`, `ssh://git@host:22/owner/name`), in any
 * case, with or without `.git` or a trailing slash, so two clones of one origin name one project.
 * Where that rule fails, a remote in git's own syntax with a host and two or more path segments
 * names one too (`remoteKey`): a GitLab subgroup, a host with no dot, sourcehut, Azure DevOps.
 * A named project is `<owner>/<slug>`: lower case, digits and hyphens. This is the spelling rule
 * the recording experiments ran with; a wider rule needs a recording run.
 *
 * A folder with no origin is `file://<machine>/<absolute path>`: the machine lower-cased, the path
 * exactly as given but for repeated and trailing slashes. It is read before the rules above, so a
 * file URL whose host has a dot and whose path has two parts (`file://box.local/work/api`) is a
 * folder and not the repository `box.local/work/api` it once read as.
 */
export function parseProject(input: unknown): ProjectRef | null {
  if (typeof input !== "string") return null;
  const trimmed = input
    .trim()
    .replace(/^[`'"]+|[`'"]+$/g, "")
    .trim();
  if (trimmed.toLowerCase() === OWN) return { kind: "named", key: OWN };
  if (NAMED.test(trimmed)) return { kind: "named", key: trimmed };
  const folder = PATH_PROJECT.exec(trimmed);
  if (folder !== null) return pathProject(folder[1] || "unknown", folder[2] ?? "");
  const key = trimmed
    .replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, "") // scheme
    .replace(/^[^@/]+@/, "") // user@
    .replace(/^([^/:]+):(?!\d+\/)/, "$1/") // host:owner/name
    .replace(/^([^/:]+):\d+\//, "$1/") // host:port/owner/name
    .replace(/\/+$/, "")
    .replace(/\.git$/i, "")
    .toLowerCase();
  // A key already in the spelling `remoteKey` gives is a repository: that is its one rule.
  if (remoteKey(key) === key) return { kind: "repository", key };
  const remote = remoteKey(trimmed);
  return remote === null ? null : { kind: "repository", key: remote };
}

function pathProject(machine: string, directory: string): ProjectRef | null {
  const path = directory.replace(/\/{2,}/g, "/").replace(/\/$/, "");
  return path === "" ? null : { kind: "path", key: `file://${machine.toLowerCase()}${path}` };
}

/**
 * What a hook names as its session's project, as text for `parseProject`: its origin when that
 * names a project, otherwise the folder it started in, from the machine's name and that
 * directory. Undefined when it names neither. The agent's own `file://` text for the folder is
 * read by the same rule, so both give one key.
 */
export function hookProject(
  origin: string | undefined,
  machine: string | undefined,
  directory: string | undefined,
): string | undefined {
  if (parseProject(origin) !== null) return origin;
  if (!machine || !directory?.startsWith("/")) return undefined;
  return `file://${machine}${directory}`;
}

/**
 * The project one of the dashboard's lists is narrowed to, by its canonical key; undefined for
 * every project. A key the person joined into another project is that project's, as it is for a
 * call, so a link or a bookmark made before the join still lists what it did. `things` is what
 * the list holds, for the refusal of a filter that names none.
 */
export async function projectFilter(
  ports: Pick<CorePorts, "store">,
  caller: Caller,
  named: string | undefined,
  things: string,
): Promise<string | undefined> {
  if (named === undefined) return undefined;
  const ref = parseProject(named);
  // A project kept under a rule an earlier release had is still there to be read, by its key as
  // stored, by whoever can see something in it. For anybody else the key is one nobody holds.
  if (ref === null && (await seesIn(ports, caller, named))) return named;
  if (ref === null) {
    throw invalidInput(
      "The project filter does not name a project.",
      `Choose a project from the list, or leave the filter out to see every project's ${things}.`,
    );
  }
  return (await ports.store.projects.nameFor(caller.orgId, caller.principalId, ref.key)) ?? ref.key;
}

/** Whether the caller holds or can see anything in the project stored under this key. */
async function seesIn(ports: Pick<CorePorts, "store">, caller: Caller, key: string) {
  const held = await ports.store.projects.holdings(scopeOf(caller), caller.principalId, key);
  return Object.values(held).some((count) => count > 0);
}

/** The owner part of a named project that belongs to one person. */
const PERSONAL_OWNER = "me";

/**
 * Whether a project is one person's own and cannot be shared. Every named project is: a person
 * makes one as `me/<slug>`, a name that is each person's own. So is a folder's, which only its
 * person's machine can name. Only a repository's origin is every contributor's.
 */
export function isPersonal(project: ProjectRef & { readonly groupId?: string | null }): boolean {
  return project.kind !== "repository" && (project.groupId ?? null) === null;
}

/**
 * Whether the caller may name a project and know it exists: any project, but a group's, which
 * only the group's people may. A person taken out of a group has none of its projects from then on,
 * and has them again if they are put back.
 */
function visibleTo(caller: Caller, project: Project): boolean {
  return project.groupId === null || caller.groups.some((group) => group.id === project.groupId);
}

/** The project, or null when the caller may not know of it. */
async function visibleFound(
  ports: ProjectPorts,
  caller: Caller,
  key: string,
): Promise<Project | null> {
  const found = await ports.store.projects.find(caller.orgId, key);
  return found !== null && visibleTo(caller, found) ? found : null;
}
const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;
/** The most named projects a refusal lists. */
const REFUSAL_LIST_LIMIT = 20;

type ProjectPorts = Pick<CorePorts, "store" | "clock">;
/** What a search needs to know of a project: its key and whether it is a repository, a folder or named. */
type Placed = Pick<Project, "key" | "kind">;

/** The caller's own memory, `me`, as a project: it exists once it is named. */
export function ownMemory(ports: Pick<CorePorts, "store">, caller: Caller): Promise<Project> {
  const ref = { kind: "named", key: OWN } as const;
  return ports.store.projects.ensure(caller.orgId, caller.principalId, ref);
}

/**
 * The project's record, or null when a named project is unknown to the caller. A repository
 * exists once it is named, and so does a folder's, as a record; a folder's becomes its caller's
 * own project, private, only when they write there (`keepFolder`), so a search leaves nothing on
 * their list. A named project is its maker's own, or its group's: one another person made, or a
 * group the caller is not in owns, reads as unknown, exactly as one nobody made. Nothing is asked: a project met for the first time is used
 * here and kept private, and on a server with several people it stays private until its person
 * chooses to share it.
 */
export async function resolveProject(
  ports: ProjectPorts,
  caller: Caller,
  ref: ProjectRef,
): Promise<Project | null> {
  const { projects } = ports.store;
  // A key the person joined into another project means that project for them.
  const joined = await projects.nameFor(caller.orgId, caller.principalId, ref.key);
  if (joined !== null) return visibleFound(ports, caller, joined);
  if (ref.kind === "repository") return projects.ensure(caller.orgId, caller.principalId, ref);
  if (ref.kind === "path") return sameFolder(ports, caller, ref);
  if (ref.key === OWN) return ownMemory(ports, caller);
  const found = await visibleFound(ports, caller, ref.key);
  if (found?.groupId != null) return found;
  const made = await projects.choice(caller.orgId, caller.principalId, ref.key);
  return made === null ? null : found;
}

/**
 * Moves everything of the caller's in project `from` to `into`, which exists, and makes `from` their other name for it; `{ shared }` and nothing moved where others read what is in `from`.
 * With `ownFolder`, a folder that took the records is the person's own, private (the choice
 * `from` had stood for it, and a folder is never shared), inside the join's own unit: a join that
 * is refused leaves the folder out of their projects.
 */
export function moveInto(
  ports: ProjectPorts,
  caller: Caller,
  from: string,
  into: string,
  ownFolder = false,
) {
  const who = { caller, project: from, at: ports.clock.now() };
  return asPerson(ports, who, async (place) => {
    const joined = await place.own.joinProject(from, into);
    if (!ownFolder || "shared" in joined || parseProject(into)?.kind !== "path") return joined;
    const choice = await place.own.choice(into);
    if (choice === null || choice.groupId !== null) await place.own.choose(into, null);
    return joined;
  });
}

/** What Antigravity's command sandbox answers `uname -n` with, on every machine. */
const SANDBOX = "sandbox";

function folderOf(key: string): { machine: string; path: string } {
  const at = key.indexOf("/", "file://".length);
  return { machine: key.slice("file://".length, at), path: key.slice(at) };
}

/**
 * Whether a folder's machine is plainly none: an agent that cannot tell its machine's name says
 * `unknown`, and a sandboxed harness answers `sandbox` on every machine. Any other name could be
 * a machine's, and two machines can hold one path.
 */
function noMachine(machine: string): boolean {
  return machine === SANDBOX || machine === "unknown";
}

/**
 * A folder with no origin, as the person's other harnesses name it. A name that is plainly none
 * names the folder of the person's one real machine at that path: what was stored under it is
 * joined into that machine's project (nothing is lost) and it is the project's other name. Where
 * two real machines hold the path nothing is joined by guess; the person joins them on Projects.
 * A project that holds nothing does not count as one that was written in, however it came to be.
 * A search reads the person's other folders as well (`searchedWith`).
 */
async function sameFolder(ports: ProjectPorts, caller: Caller, ref: ProjectRef): Promise<Project> {
  const { projects } = ports.store;
  const { orgId, principalId } = caller;
  const { machine, path } = folderOf(ref.key);
  const here: string[] = [];
  for (const key of await foldersAt(ports, caller, path)) {
    if (await holdsSomething(ports, caller, key)) here.push(key);
  }
  const real = new Set(here.filter((key) => !noMachine(folderOf(key).machine)));
  if (!noMachine(machine)) real.add(ref.key);
  const [only] = [...real];
  if (real.size !== 1 || only === undefined) return projects.ensure(orgId, principalId, ref);
  const target = await projects.ensure(orgId, principalId, { kind: "path", key: only });
  const nameless = here.filter((key) => noMachine(folderOf(key).machine));
  if (nameless.length > 0) await keepFolder(ports, caller, only);
  for (const key of nameless) {
    const joined = await moveInto(ports, caller, key, only);
    if ("shared" in joined) return projects.ensure(orgId, principalId, ref);
  }
  return target;
}

/** The caller's projects of folders at `path`, under whatever machine's name. */
async function foldersAt(ports: ProjectPorts, caller: Caller, path: string): Promise<string[]> {
  const listed = await ports.store.projects.listOf(caller.orgId, caller.principalId);
  return listed
    .filter((project) => project.kind === "path" && folderOf(project.key).path === path)
    .map((project) => project.key);
}

/** Whether the caller's project holds a live fact or a task of theirs. */
async function holdsSomething(ports: ProjectPorts, caller: Caller, key: string): Promise<boolean> {
  const scope = scopeOf(caller);
  const { facts, tasks } = ports.store;
  return (await facts.count(scope, key)) > 0 || (await tasks.count(scope, { project: key })) > 0;
}

/** The last part of a key's path: a repository's name, or the name of a folder. */
const lastPart = (path: string): string | undefined =>
  path
    .split("/")
    .filter((part) => part !== "")
    .at(-1)
    ?.toLowerCase();

/**
 * Where a person's facts may be when they hold none in a repository: their folders whose last
 * part is the repository's name. A folder's own search reads them all already (`searchedWith`),
 * and any other project has nowhere. Candidates only: nothing is joined by guess.
 */
export async function foldersToTry(
  ports: ProjectPorts,
  caller: Caller,
  project: Placed,
): Promise<string[]> {
  if (project.kind !== "repository") return [];
  const name = lastPart(project.key);
  return (await ports.store.projects.listOf(caller.orgId, caller.principalId))
    .filter((other) => other.kind === "path" && lastPart(folderOf(other.key).path) === name)
    .map((other) => other.key);
}

/**
 * Makes a folder's project its caller's own, private, when what they did there was a write: a
 * publish, a task, a note. Any other project is left as it is.
 */
export async function keepFolder(
  ports: Pick<CorePorts, "store">,
  caller: Caller,
  key: string,
): Promise<void> {
  const { projects } = ports.store;
  const { orgId, principalId } = caller;
  if (parseProject(key)?.kind !== "path" || (await projects.choice(orgId, principalId, key)))
    return;
  await projects.choose(orgId, principalId, key, null);
}

/** The project a request names, which must be one the person works in: nothing else is theirs to count, delete or join. */
export async function ownProject(
  ports: ProjectPorts,
  caller: Caller,
  named: string,
): Promise<string> {
  // A key the rule now refuses is still its person's to delete when it is on their list.
  const key = parseProject(named)?.key ?? named;
  const mine = await ports.store.projects.listOf(caller.orgId, caller.principalId);
  if (!mine.some((project) => project.key === key)) {
    throw notFound("listed project", named);
  }
  return key;
}

/** The project a piece of text names, as `parseProject` reads it and `resolveProject` finds it; null for none. */
export async function projectNamed(
  ports: ProjectPorts,
  caller: Caller,
  text: unknown,
): Promise<Project | null> {
  const ref = parseProject(text);
  return ref === null ? null : resolveProject(ports, caller, ref);
}

/** The person's named projects. */
async function namedProjects(ports: ProjectPorts, caller: Caller): Promise<PersonProject[]> {
  const projects = await ports.store.projects.listOf(caller.orgId, caller.principalId);
  return projects.filter((project) => project.kind === "named");
}

/**
 * The refusal of a call whose project is missing, malformed or not a known named project. Its text
 * is the fixed sentence; when the person has named projects, they follow it, since an agent
 * outside a repository can only learn a project's name from the person or from here.
 */
class ProjectRefusal extends ToolFailure {
  private readonly listed: string;

  constructor(named: readonly PersonProject[]) {
    const { text } = projectRequired();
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

/** The teaching refusal for this caller: the fixed text, then the person's named projects. */
export async function projectRefusal(ports: ProjectPorts, caller: Caller): Promise<ToolFailure> {
  return new ProjectRefusal(await namedProjects(ports, caller));
}

/**
 * Creates a named project, for work outside a repository: the person's own, `me/<slug>`, or, when
 * `group` names a group they are in, that group's, `<owner>/<slug>`, with a name and one line on the
 * work that the group's people read. Only a person creates one, on the dashboard; an agent never
 * does. The slug never changes. A person who is not in the group is told what anyone is who names a
 * group that is not there, so a group's name tells them nothing.
 */
export async function createNamedProject(
  ports: ProjectPorts,
  caller: Caller,
  input: NewProjectRequest,
): Promise<ApiProject> {
  const slug = input.slug.trim();
  if (!SLUG.test(slug)) {
    // A person reads this on the dashboard, so it is in their words and not a caller's.
    throw notCreated(
      `"${slug}" cannot be a project's slug.`,
      "Use lower-case letters, digits and hyphens, starting with a letter or a digit, 63 characters at most.",
    );
  }
  const displayName = input.name?.trim() || null;
  if (input.group !== undefined) {
    return createForGroup(ports, caller, { ...input, group: input.group, slug });
  }
  if (input.about !== undefined && input.about.trim() !== "") {
    throw notCreated(
      "A line on what the work is goes with a group's project.",
      "Choose the group the project is for, or leave the line out.",
    );
  }
  const { projects } = ports.store;
  const ref: ProjectRef = { kind: "named", key: `${PERSONAL_OWNER}/${slug}` };
  // A personal project is its maker's own: whether someone else has one of this slug is not said.
  const mine = await projects.listOf(caller.orgId, caller.principalId);
  if (mine.some((project) => project.key === ref.key)) throw alreadyThere(ref.key);
  const project = await projects.ensure(caller.orgId, caller.principalId, ref);
  // Its maker's choice is what makes it one of their projects before any session names it.
  const { orgId, principalId } = caller;
  await projects.choose(orgId, principalId, project.key, null, displayName ?? undefined);
  return apiProject(caller, { ...project, choice: { groupId: null }, displayName }, 0);
}

const alreadyThere = (key: string) =>
  new ToolFailure("conflict", {
    what: `The project ${key} already exists.`,
    meaning: "Nothing was created: a slug names one project and never changes.",
    next: "Use the existing project, or choose another slug.",
  });

/** A project for a group the caller is in. Its key's owner part is the group's, fixed when its first one was made. */
async function createForGroup(
  ports: ProjectPorts,
  caller: Caller,
  input: NewProjectRequest & { group: string; slug: string },
): Promise<ApiProject> {
  const group = caller.groups.find(
    (member) => member.name === input.group.trim() && member.name !== EVERYONE,
  );
  if (group === undefined) {
    throw notCreated(
      `You are not in a group called "${oneLine(input.group)}".`,
      `Choose one of your groups: ${caller.groups
        .filter((member) => member.name !== EVERYONE)
        .map((member) => member.name)
        .join(", ")}.`,
    );
  }
  const meant = input.shown_to_group === true;
  const name = groupLine("name", input.name, meant);
  const about = groupLine("about", input.about, meant);
  const made = await ports.store.projects.createForGroup(caller, {
    group,
    owner: input.owner?.trim() || null,
    slug: input.slug,
    name,
    about,
  });
  if (made === "no_owner") {
    throw notCreated(
      `The name of ${group.name} has no letters or digits to make its projects' keys from.`,
      "Give the group a short name of letters, digits and hyphens for them, and make the project again.",
    );
  }
  if (made === "taken") throw alreadyThere(`${group.name}'s ${input.slug}`);
  return apiProject(caller, { ...made, choice: null, displayName: name }, 0);
}

/** The group of the caller's that owns the project; undefined for a project no group owns. */
export const ownerOf = (caller: Caller, project: Project) =>
  caller.groups.find((group) => group.id === project.groupId);

/** Which group owns a project and what it is for, said to the group's people. */
function ownedBy(caller: Caller, project: Project): { owned_by?: string; about?: string } {
  const owner = ownerOf(caller, project);
  if (owner === undefined) return {};
  return { owned_by: owner.name, ...(project.about === null ? {} : { about: project.about }) };
}

/** A project as the dashboard shows it to one person. */
function apiProject(
  caller: Caller,
  project: PersonProject,
  facts: number,
  names: readonly string[] = [],
): ApiProject {
  return {
    key: project.key,
    kind: project.kind,
    name: project.displayName,
    names: [...names],
    ...ownedBy(caller, project),
    facts,
    ...(({ treatment, group, chosen }) => ({ treatment, chosen, ...namedGroup(group) }))(
      standing(caller, project.choice),
    ),
  };
}

/**
 * The projects the person works in, each with how they treat it and how many live facts they can
 * see in it. Another person's projects are not listed, shared or not.
 */
export async function listProjects(
  ports: Pick<CorePorts, "store">,
  caller: Caller,
): Promise<ProjectList> {
  await stillHere(ports, caller);
  const { projects, facts } = ports.store;
  const scope = scopeOf(caller);
  // A group's project is listed to the group's people, whatever else the person holds in it.
  const listed = (await projects.listOf(caller.orgId, caller.principalId)).filter((project) =>
    visibleTo(caller, project),
  );
  const names = await projects.otherNames(caller.orgId, caller.principalId);
  const rows = listed.map(async (project) =>
    apiProject(caller, project, await facts.count(scope, project.key), names.get(project.key)),
  );
  const groups = caller.groups.filter((group) => group.name !== EVERYONE);
  const parts = await projects.ownerParts(caller.orgId, groups);
  const owners = groups.map((group) => ({ group: group.name, owner: parts.get(group.id) ?? null }));
  return { projects: await Promise.all(rows), sharing: canShare(caller), owners };
}

/** Whether a project is in the pool: a folder, or the person's own memory. A repository and a named project are walls. */
const inPool = (project: Placed): boolean => project.kind === "path" || project.key === OWN;

/**
 * The projects a search in `project` reads, the one place that decides it. A folder's search and
 * `me`'s read all of the caller's folders and `me`; any other project reads itself alone, and is
 * read by no search from elsewhere. The folders are the caller's own list, so one person's pool
 * never holds another's.
 */
export async function searchedWith(
  ports: Pick<CorePorts, "store">,
  caller: Caller,
  project: Placed,
): Promise<string[]> {
  if (!inPool(project)) return [project.key];
  const listed = await ports.store.projects.listOf(caller.orgId, caller.principalId);
  return [...new Set([project.key, OWN, ...listed.filter(inPool).map((one) => one.key)])];
}
