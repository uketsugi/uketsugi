/** What the plugin's script sends a server: the machine and the directory a session started in, where the origin names no project. */
import { execFileSync, spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { IncomingHttpHeaders } from "node:http";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { hookProject } from "@uketsugi/core";
import { startFakeServer } from "@uketsugi/testkit";
import { afterAll, beforeAll, expect, test } from "vitest";

const SCRIPT = fileURLToPath(new URL("../plugins/claude-code/hooks/to-server.sh", import.meta.url));

let root = "";
/** A folder holding an `od` that pads its bytes wider than the real one's single space, as Apple's does. */
let wideOd = "";
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "to-server-"));
  wideOd = join(root, "wide-od-bin");
  await mkdir(wideOd);
  const real = execFileSync("sh", ["-c", "command -v od"], { encoding: "utf8" }).trim();
  const widened = `exec '${real}' "$@" | sed 's/ \\([0-9a-f][0-9a-f]\\)/   \\1/g'`;
  await writeFile(join(wideOd, "od"), `#!/bin/sh\n${widened}\n`);
  await chmod(join(wideOd, "od"), 0o755);
});
afterAll(() => rm(root, { recursive: true, force: true }));

/** Runs the script for a session started in `directory`; resolves with the headers a server was sent. */
async function headersSentFor(
  directory: string,
  path = process.env.PATH ?? "",
): Promise<IncomingHttpHeaders> {
  const received = Promise.withResolvers<IncomingHttpHeaders>();
  const stand = await startFakeServer((heard) => {
    received.resolve(heard.headers);
    return {};
  });
  const child = spawn("sh", [SCRIPT, "Stop"], {
    cwd: root,
    env: {
      PATH: path,
      HOME: root,
      CLAUDE_PLUGIN_OPTION_URL: stand.url,
      CLAUDE_PROJECT_DIR: directory,
    },
    stdio: ["pipe", "ignore", "ignore"],
  });
  child.stdin.end('{"hook_event_name":"Stop"}');
  try {
    return await received.promise;
  } finally {
    child.kill();
    await stand.close();
  }
}

const DIRECTORIES = [
  "work",
  "jé",
  "データ",
  "a b",
  "%41",
  'say "hi" now',
  "back\\slash",
  "two\nlines",
  "tab\there",
];

const ODS = [
  ["this machine's od", ""],
  ["an od that pads its bytes wider", "wide"],
] as const;

test.each(DIRECTORIES.flatMap((name) => ODS.map(([od, wide]) => [name, od, wide] as const)))(
  "the script sends this machine's name and the directory %j so that the server names the agent's own folder, with %s",
  async (name, _od, wide) => {
    const directory = join(root, name);
    await mkdir(directory, { recursive: true });
    const path = wide === "wide" ? `${wideOd}:${process.env.PATH ?? ""}` : undefined;
    const sent = await headersSentFor(directory, path);
    const machine = hostname();
    const text = (header: string | string[] | undefined) =>
      decodeURIComponent(typeof header === "string" ? header : "");
    expect(text(sent["x-uketsugi-directory"])).toBe(directory);
    expect(text(sent["x-uketsugi-machine"])).toBe(machine);
  },
);

/** A repository in a new folder, with `origin` as its origin remote when there is one. */
async function repository(origin: string | null): Promise<string> {
  const directory = await mkdtemp(join(root, "repo-"));
  execFileSync("git", ["init", "-q", directory]);
  if (origin !== null) execFileSync("git", ["-C", directory, "remote", "add", "origin", origin]);
  return directory;
}

const present = (sent: IncomingHttpHeaders) =>
  ["x-uketsugi-machine", "x-uketsugi-directory"].map((name) => name in sent);

// Origins the script reads as naming a project, so that it sends neither header.
const NAMING = [
  "https://github.com/ann/api.git",
  "https://github.com/ann/api",
  "https://user:secret@github.com/ann/api.git",
  "https://gitlab.example.com:8443/ann/api/",
  "git@github.com:ann/api.git",
  "ssh://git@github.com/ann/api.git",
  "ssh://git@git.internal:2222/ann/api",
  "git://example.org/ann/api.git",
];
// Origins it does not, so the folder names the project and both are sent: a path, an odd or
// partial remote, one the script leaves to the server's wider rule, none at all.
const NOT_NAMING = [
  "/srv/git/api.git",
  "../api",
  "file:///srv/git/api.git",
  "ann/api",
  "https://github.com/api",
  "https://gitlab.example.com/group/sub/api.git",
  "https://dev.azure.com/org/proj/_git/repo",
  "https://github.com/ann/../api",
  "C:/work/api",
  "",
];

test.each(NAMING)(
  "origin %s names the project, so neither machine nor directory is sent",
  async (origin) => {
    expect(present(await headersSentFor(await repository(origin)))).toEqual([false, false]);
  },
);

test.each(NOT_NAMING)(
  "origin %j names no project the script can tell, so both are sent",
  async (origin) => {
    const directory = await repository(origin === "" ? null : origin);
    expect(present(await headersSentFor(directory))).toEqual([true, true]);
  },
);

test("a directory that is no repository sends both", async () => {
  const directory = await mkdtemp(join(root, "plain-"));
  expect(present(await headersSentFor(directory))).toEqual([true, true]);
});

/** Small seeded generator (mulberry32), so the shapes below are the same on every run. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

const SCHEMES = ["https://", "http://", "ssh://", "git://", "ssh://git@", "https://u:p@", "ftp://"];
const HOSTS = [
  "github.com",
  "box",
  "a..b",
  "-",
  "h_1",
  "127.0.0.1",
  "git.internal:2222",
  "x:99",
  "a.b",
];
const SEGMENTS = [
  "ann",
  "api",
  "api.git",
  ".",
  "..",
  ".git",
  ".github",
  ".github.git",
  "..git",
  "...git",
  "~x",
  "_git",
  "-",
  "a.b",
  "tree",
  "-x",
  "A_b",
  "x.GIT",
  ".GIT",
  "...",
  ".-",
];

/** Origins of every awkward shape: a seeded sample of schemes, hosts and segments, and two fixed. */
function awkwardOrigins(): string[] {
  const next = seeded(20260401);
  const pick = <T>(of: readonly T[]) => of[Math.floor(next() * of.length)] as T;
  const made = Array.from({ length: 120 }, () => {
    const path = `${pick(SEGMENTS)}/${pick(SEGMENTS)}${pick(["", "/", ".git"])}`;
    return next() < 0.25
      ? `${pick(["git@", "", "me@"])}${pick(["box", "github.com", "a.b"])}:${pick(["", "/"])}${path}`
      : `${pick(SCHEMES)}${pick(HOSTS)}/${path}`;
  });
  return [...made, "https://github.com/org/.github.git", "git@github.com:org/.github.git"];
}

test("no origin the script reads as naming a project is one the server refuses", async () => {
  const directory = await repository("https://github.com/ann/api");
  let plain = 0;
  for (const origin of awkwardOrigins()) {
    execFileSync("git", ["-C", directory, "remote", "set-url", "origin", origin]);
    const sent = await headersSentFor(directory);
    if (present(sent).some(Boolean)) continue;
    plain += 1;
    const header = String(sent["x-uketsugi-origin"]);
    // What the server is sent as the origin must name a project, or the session loses its own.
    expect(hookProject(header, undefined, undefined), origin).toBe(header);
  }
  expect(plain).toBeGreaterThan(5);
});

test("a repository named like .github is read as naming a project", async () => {
  const sent = await headersSentFor(await repository("git@github.com:org/.github.git"));
  expect(present(sent)).toEqual([false, false]);
});

test.each(NAMING)("the server too reads %s as a project", (origin) => {
  const sent = origin.replace(/^([a-z+]+:\/\/)[^/@]*@/, "$1");
  expect(hookProject(sent, undefined, undefined)).toBe(sent);
});

test("a start waits for a server that needs five seconds for its one answer, as a busy machine makes it, and prints what it was given", async () => {
  const context = JSON.stringify({
    hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: "The block." },
  });
  const stand = await startFakeServer(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    return { body: context };
  });
  try {
    const out = await new Promise<string>((resolve) => {
      const child = spawn("sh", [SCRIPT, "SessionStart"], {
        cwd: root,
        env: {
          PATH: process.env.PATH ?? "",
          HOME: root,
          CLAUDE_PLUGIN_OPTION_URL: stand.url,
          CLAUDE_PROJECT_DIR: root,
        },
        stdio: ["pipe", "pipe", "ignore"],
      });
      let said = "";
      child.stdout.on("data", (chunk: Buffer) => (said += chunk.toString("utf8")));
      child.on("close", () => resolve(said));
      child.stdin.end('{"hook_event_name":"SessionStart"}');
    });
    expect(out.trim()).toBe(context);
    expect(stand.received).toHaveLength(1);
  } finally {
    await stand.close();
  }
}, 20_000);
