import { describe, expect, test } from "vitest";
import type { Caller, Project, ProjectRef } from "../src/domain.ts";
import {
  hookProject,
  isPersonal,
  keepFolder,
  parseProject,
  resolveProject,
} from "../src/project.ts";

describe("parseProject", () => {
  test.each([
    ["github.com/acme/api", "github.com/acme/api"],
    ["https://github.com/Acme/API.git", "github.com/acme/api"],
    ["git@github.com:acme/api.git", "github.com/acme/api"],
    ["ssh://git@github.com:22/acme/api/", "github.com/acme/api"],
    ["  `gitlab.example.org/team/svc`  ", "gitlab.example.org/team/svc"],
  ])("reads %s as the repository %s", (input, key) => {
    expect(parseProject(input)).toEqual({ kind: "repository", key });
  });

  test("two spellings of one origin name one project", () => {
    expect(parseProject("git@github.com:acme/api.git")).toEqual(
      parseProject("https://github.com/acme/api"),
    );
  });

  test("reads owner/slug as a named project", () => {
    expect(parseProject("me/q4-expenses")).toEqual({ kind: "named", key: "me/q4-expenses" });
  });

  test.each([undefined, null, 42, "", "billing", "github.com/acme", "/home/me/code/api"])(
    "refuses %j",
    (input) => {
      expect(parseProject(input)).toBeNull();
    },
  );
});

describe("a remote as git prints it", () => {
  test.each([
    [
      "https://gitlab.com/orbit-labs/platform/tideclock.git",
      "gitlab.com/orbit-labs/platform/tideclock",
    ],
    ["git@gitlab.com:Group/Sub/Deep/Proj.git", "gitlab.com/group/sub/deep/proj"],
    ["ssh://git@gitlab.com:2222/g/s/p/", "gitlab.com/g/s/p"],
    ["git@gitserver:team/repo.git", "gitserver/team/repo"],
    ["https://gitserver/team/repo", "gitserver/team/repo"],
    ["https://git.sr.ht/~user/repo", "git.sr.ht/~user/repo"],
    ["git@git.sr.ht:~user/repo", "git.sr.ht/~user/repo"],
    ["https://acme@dev.azure.com/acme/Platform/_git/api", "dev.azure.com/acme/platform/api"],
    ["git@ssh.dev.azure.com:v3/acme/Platform/api", "dev.azure.com/acme/platform/api"],
    ["git+ssh://git@host.example/a/b/c.git", "host.example/a/b/c"],
  ])("%s is the project %s", (input, key) => {
    expect(parseProject(input)).toEqual({ kind: "repository", key });
  });

  test.each([
    "https://user:secret@gitlab.com/g/s/p.git",
    "https://us%40er:p%40ss@gitlab.com/g/s/p.git",
    "https://user:p@ss@gitlab.com/g/s/p.git",
    "deploy@gitlab.com:g/s/p.git",
    "ssh://deploy:secret@gitlab.com:22/g/s/p",
  ])("the key of %s holds no userinfo", (input) => {
    expect(parseProject(input)).toEqual({ kind: "repository", key: "gitlab.com/g/s/p" });
  });

  test.each([
    ["https://github.com/acme/api/tree/main", "github.com/acme/api"],
    ["https://github.com/Acme/api/pull/3", "github.com/acme/api"],
    ["https://bitbucket.org/acme/api/src/main/x", "bitbucket.org/acme/api"],
    ["https://codeberg.org/acme/api/blob/main/a.md", "codeberg.org/acme/api"],
  ])("the browser URL %s is the repository %s", (input, key) => {
    expect(parseProject(input)).toEqual({ kind: "repository", key });
  });

  test.each([
    ["gitlab.com/orbit-labs/platform/tideclock", "gitlab.com/orbit-labs/platform/tideclock"],
    ["GitLab.com/G/S/P.git/", "gitlab.com/g/s/p"],
    ["github.com/acme/api/tree/main", "github.com/acme/api"],
    ["host.example/a/b/c/d", "host.example/a/b/c/d"],
  ])("the bare %s is the project %s", (input, key) => {
    expect(parseProject(input)).toEqual({ kind: "repository", key });
  });

  test.each([
    "gitlab.com/g/s/p/-/merge_requests/3",
    "gitlab.com/g/p/tree/main",
    "host.example/a/../b",
    "host.example/a/./b",
    "gitlab.com/onlyone",
    "../a/b",
  ])("the bare %j names none", (input) => {
    expect(parseProject(input)).toBeNull();
  });

  // A key whose host has no dot (`gitserver/team/repo`) is not read back bare: it cannot be told from a folder.
  test("every key it gives is read back as itself", () => {
    const inputs = [
      "https://gitlab.com/orbit-labs/platform/tideclock.git",
      "git@gitlab.com:Group/Sub/Deep/Proj.git",
      "ssh://git@gitlab.com:2222/g/s/p/",
      "https://git.sr.ht/~user/repo",
      "https://acme@dev.azure.com/acme/Platform/_git/api",
      "git@ssh.dev.azure.com:v3/acme/Platform/api",
      "git+ssh://git@host.example/a/b/c.git",
      "https://github.com/Acme/api/pull/3",
      "https://github.com/acme/api",
    ];
    for (const input of inputs) {
      const key = parseProject(input)?.key ?? "";
      expect(key).not.toBe("");
      expect(parseProject(key)).toEqual({ kind: "repository", key });
    }
  });

  test.each([
    "https://gitlab.com/g/s/p/-/merge_requests/3",
    "https://gitlab.com/g/p/tree/main",
    "https://gitlab.com/g/p/blob/main/a.md",
    "https://gitlab.com/g/p/pull/3",
    "c:/work/api",
    "D:/x/y",
    "https://host/a/../b",
    "https://host/a/./b",
    "git@host:a/../b",
  ])("%j names none", (input) => {
    expect(parseProject(input)).toBeNull();
  });

  test.each([
    "packages/core/src",
    "scratch",
    "../sibling",
    "/home/x",
    "/srv/git/api.git",
    "file:///srv/git/api.git",
    "https://gitlab.com/onlyone",
    "https://gitlab.com/",
    "git@gitlab.com:onlyone",
    "https://user:pa/ss@gitlab.com/g/s/p",
    "C:\\work\\api",
  ])("%j names none", (input) => {
    expect(parseProject(input)).toBeNull();
  });
});

/** What `parseProject` was before path projects: every input it accepted is held to its key. */
function parsedBefore(input: string): ProjectRef | null {
  const named = /^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/;
  const repository = /^[a-z0-9._-]+\.[a-z0-9._-]+(\/[a-z0-9._-]+){2}$/;
  const trimmed = input
    .trim()
    .replace(/^[`'"]+|[`'"]+$/g, "")
    .trim();
  if (named.test(trimmed)) return { kind: "named", key: trimmed };
  const key = trimmed
    .replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, "")
    .replace(/^[^@/]+@/, "")
    .replace(/^([^/:]+):(?!\d+\/)/, "$1/")
    .replace(/^([^/:]+):\d+\//, "$1/")
    .replace(/\/+$/, "")
    .replace(/\.git$/i, "")
    .toLowerCase();
  return repository.test(key) ? { kind: "repository", key } : null;
}

const KEPT = [
  "github.com/acme/api",
  "https://github.com/Acme/API.git",
  "git@github.com:acme/api.git",
  "ssh://git@github.com:22/acme/api/",
  "  `gitlab.example.org/team/svc`  ",
  "http://host.example:8080/a/b",
  "git://github.com/acme/api",
  "me/q4-expenses",
  "scratch/x",
  "https://user@github.com/acme/api",
  "github.com/acme/api.GIT",
  "ssh://git@host.example/a/b.git/",
];
const REFUSED = [
  "",
  "billing",
  "github.com/acme",
  "/home/me/code/api",
  "file:///x",
  "file:///srv/git/api.git",
];

describe("what parseProject accepted before path projects", () => {
  test.each(KEPT)("%s has the key it had", (input) => {
    expect(parsedBefore(input)).not.toBeNull();
    expect(parseProject(input)).toEqual(parsedBefore(input));
  });

  test.each(REFUSED)("%s is still refused", (input) => {
    expect(parseProject(input)).toBeNull();
  });

  test("the one input that changes is a file URL whose host has a dot and whose path has two parts", () => {
    expect(parsedBefore("file://box.local/work/api")).toEqual({
      kind: "repository",
      key: "box.local/work/api",
    });
    expect(parseProject("file://box.local/work/api")).toEqual({
      kind: "path",
      key: "file://box.local/work/api",
    });
  });
});

describe("a path project", () => {
  test("is file://<machine>/<absolute path>, with the machine in lower case and the path as given", () => {
    expect(parseProject("file://Box/home/Ann/My Work//")).toEqual({
      kind: "path",
      key: "file://box/home/Ann/My Work",
    });
    expect(parseProject("`file://box/srv/x`")).toEqual({ kind: "path", key: "file://box/srv/x" });
  });

  test.each(["file://box", "file://box/", "file:///x", "file://my box/x", "box/home/ann"])(
    "%j names none",
    (input) => {
      expect(parseProject(input)?.kind).not.toBe("path");
    },
  );

  test("is its person's own and cannot be shared", () => {
    expect(isPersonal({ kind: "path", key: "file://box/x" })).toBe(true);
    expect(isPersonal({ kind: "repository", key: "github.com/a/b" })).toBe(false);
  });

  test.each([
    "/home/jé/proj",
    "/srv/データ",
    "/home/a b/c",
    "/tmp/%41",
    '/tmp/say "hi"',
    "/tmp/back\\slash",
    "/tmp/two\nlines",
  ])("the hook's machine and directory %j give the key of the agent's text", (directory) => {
    const text = `file://Box${directory}`;
    expect(parseProject(hookProject(undefined, "Box", directory))).toEqual(parseProject(text));
    expect(parseProject(text)?.kind).toBe("path");
  });
});

describe("the project a hook names", () => {
  test("is the origin when it names a project, else the folder", () => {
    const origin = "https://github.com/acme/api.git";
    expect(hookProject(origin, "box", "/x")).toBe(origin);
    expect(parseProject(hookProject("/srv/git/api.git", "box", "/x"))).toEqual({
      kind: "path",
      key: "file://box/x",
    });
    expect(parseProject(hookProject("", "box", "/x"))?.key).toBe("file://box/x");
  });

  test("is none with no machine or no directory", () => {
    expect(hookProject("", undefined, "/x")).toBeUndefined();
    expect(hookProject("", "box", undefined)).toBeUndefined();
    expect(hookProject(undefined, "box", "relative")).toBeUndefined();
  });
});

/** A store's projects held in a map: all `resolveProject` asks of it. */
function projectsOf() {
  const known = new Map<string, Project>();
  const choices = new Map<string, { groupId: string | null }>();
  const store = {
    projects: {
      ensure: (_org: string, _who: string, ref: ProjectRef) => {
        const project = known.get(ref.key) ?? { orgId: "org", ...ref };
        known.set(ref.key, project);
        return Promise.resolve(project);
      },
      find: (_org: string, key: string) => Promise.resolve(known.get(key) ?? null),
      choice: (_org: string, who: string, key: string) =>
        Promise.resolve(choices.get(`${who}|${key}`) ?? null),
      choose: (_org: string, who: string, key: string, groupId: string | null) => {
        choices.set(`${who}|${key}`, { groupId });
        return Promise.resolve();
      },
      listOf: () => Promise.resolve([]),
      nameFor: () => Promise.resolve(null),
    },
  };
  return { ports: { store, clock: { now: () => new Date(0) } } as never, choices };
}
const person = (id: string) => ({ orgId: "org", principalId: id }) as Caller;

describe("resolving a path project", () => {
  test("a read only finds its record; a write makes it private and its caller's own, as another person's makes theirs", async () => {
    const { ports, choices } = projectsOf();
    const ref: ProjectRef = { kind: "path", key: "file://box/x" };
    expect(await resolveProject(ports, person("ann"), ref)).toMatchObject(ref);
    expect(choices.has("ann|file://box/x")).toBe(false);
    await keepFolder(ports, person("ann"), ref.key);
    expect(choices.get("ann|file://box/x")).toEqual({ groupId: null });
    expect(choices.has("bo|file://box/x")).toBe(false);
    await keepFolder(ports, person("bo"), ref.key);
    expect(choices.get("bo|file://box/x")).toEqual({ groupId: null });
  });

  test("a repository's key is left as it is", async () => {
    const { ports, choices } = projectsOf();
    await keepFolder(ports, person("ann"), "github.com/acme/api");
    expect(choices.size).toBe(0);
  });
});
