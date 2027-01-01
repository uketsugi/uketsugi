/**
 * What the tests of Grok's script share: a `grok` that prints a list the test sets and a `curl` that
 * notes its arguments, on the path of a run of the real script, against a server of the test's own.
 * Call `useGrokStandIns()` once at the top of a test file.
 */
import { execFileSync, spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startFakeServer, type Answer, type FakeServer, type Heard } from "@uketsugi/testkit";
import { afterAll, beforeAll } from "vitest";

export const FOLDER = join(fileURLToPath(new URL("../../plugins", import.meta.url)), "grok");

/** What the script did in one run: what it printed, and what the server heard. */
export interface Ran {
  readonly out: string;
  readonly heard: Heard[];
  /** Every argument curl was started with. */
  readonly curlArguments: string;
}

const SCRIPT = join(FOLDER, "hooks/from-grok.sh");
export const TOKEN = "ukt_test_secret_token_of_the_person";
export let root = "";
export let bin = "";
export function useGrokStandIns(): void {
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "grok-plugin-"));
    bin = join(root, "bin");
    // Two stand-ins on the path: `grok`, which prints what the file `list.json` holds, and a `curl` that notes its arguments and is then the real one.
    await writeFile(join(root, "list.json"), "[]");
    const real = execFileSync("sh", ["-c", "command -v curl"], { encoding: "utf8" }).trim();
    await mkdir(bin);
    await writeFile(join(bin, "grok"), `#!/bin/sh\ncat '${join(root, "list.json")}'\n`);
    await writeFile(
      join(bin, "curl"),
      `#!/bin/sh\nprintf '%s\\n' "$*" >> '${join(root, "curl.log")}'\nexec '${real}' "$@"\n`,
    );
    await chmod(join(bin, "grok"), 0o755);
    await chmod(join(bin, "curl"), 0o755);
  });
  afterAll(() => rm(root, { recursive: true, force: true }));
}

/** The list `grok mcp list --json` prints for a server of that address, added with that header. */
export const listing = (url: string | null, authorization?: string) =>
  JSON.stringify(
    url === null
      ? []
      : [
          {
            url: `${url}/mcp`,
            ...(authorization === undefined ? {} : { headers: { Authorization: authorization } }),
            enabled: true,
            name: "uketsugi",
            scope: "user",
          },
        ],
    null,
    2,
  );

export async function run(
  event: "SessionStart" | "UserPromptSubmit" | "Stop",
  input: object,
  list: string,
  answer: (heard: Heard) => Answer = () => ({}),
  environment: Record<string, string> = {},
  /** A server of the test's own, where several hooks of one session are run against one. */
  shared?: FakeServer,
): Promise<Ran> {
  const stand = shared ?? (await startFakeServer(answer));
  try {
    await writeFile(join(root, "list.json"), list.replaceAll("STAND", stand.url));
    await rm(join(root, "curl.log"), { force: true });
    const child = spawn("sh", [SCRIPT, event], {
      cwd: root,
      env: {
        PATH: `${bin}:${process.env.PATH ?? ""}`,
        HOME: root,
        GROK_SESSION_ID: "01a2cb64-4303-7ae2-8053-3a71a3fcec86",
        CLAUDE_PROJECT_DIR: root,
        ...environment,
      },
      stdio: ["pipe", "pipe", "ignore"],
    });
    let out = "";
    child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString("utf8")));
    const done = new Promise((resolve) => child.on("close", resolve));
    child.stdin.end(JSON.stringify(input));
    await done;
    const log = await readFile(join(root, "curl.log"), "utf8").catch(() => "");
    return { out, heard: [...stand.received], curlArguments: log };
  } finally {
    if (shared === undefined) await stand.close();
  }
}

/** A transcript of a session whose results told it was `s-1a2b`, and a turn's end that points at it. */
export async function stopOf(label: string | null, message: string | null) {
  const transcript = join(root, "updates.jsonl");
  await writeFile(
    transcript,
    [
      '{"type":"tool_call","toolName":"use_tool"}',
      label === null
        ? '{"text":"another session of yours here (s-9999) is still open"}'
        : `{"text":"project: example.test/x · used here, private\\nsession: ${label}\\ndegraded: no_model"}`,
    ].join("\n"),
  );
  return {
    hook_event_name: "Stop",
    session_id: "01a2cb64-4303-7ae2-8053-3a71a3fcec86",
    transcript_path: transcript,
    ...(message === null ? {} : { last_assistant_message: message }),
  };
}
