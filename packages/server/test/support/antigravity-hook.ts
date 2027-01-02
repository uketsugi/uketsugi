/** What the tests of Antigravity's hook script share: a scene of its own folders, the inputs Antigravity gives, and a server's config. */
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { eventually, type Heard } from "@uketsugi/testkit";
import { afterAll, beforeAll, expect } from "vitest";

export const SCRIPT = fileURLToPath(
  new URL("../../plugins/antigravity/hooks/from-antigravity.sh", import.meta.url),
);
export const TOKEN = "ukt_test_secret_token_of_the_person";
export const CONVERSATION = "157b94ac-e810-4f83-9802-c20a17c60c6e";
/** A line that is in the transcript and that nothing but the last answer of the last turn may send. */
export const EARLIER = "Hydrangea-earlier-turn-answer";
export const STEP = "Walnut-intermediate-step-text";
export const TYPED = 'Use "Postgres 16" here.\nPassword is hunter22, ü and \\ too.';
export const ANSWERED = 'Noted: Postgres 16. See `db.ts:4` and "the\nplan".';
export const scene = { root: "", project: "", data: [] as string[] };

/** Opens the scene's folders before the file's tests and removes them after. */
export function openScene(): void {
  beforeAll(async () => {
    scene.root = await mkdtemp(join(tmpdir(), "antigravity-hooks-"));
    scene.project = join(scene.root, "project");
    await mkdir(scene.project);
  });
  // The helpers a hook leaves write in the folders until they end: none is removed before.
  afterAll(async () => {
    await eventually(() => expect(scene.data.flatMap(waiting)).toEqual([]));
    await rm(scene.root, { recursive: true, force: true });
  });
}

/** `mcp_config.json` as `agy mcp add` writes it, with a server named uketsugi added with a token, or none. */
export const config = (url: string, authorization?: string, disabled = false) =>
  JSON.stringify(
    {
      mcpServers: {
        other: {
          disabled: false,
          headers: { Authorization: "Bearer other-secret" },
          serverUrl: "http://127.0.0.1:9/mcp",
        },
        uketsugi: {
          disabled,
          ...(authorization === undefined ? {} : { headers: { Authorization: authorization } }),
          serverUrl: `${url}/mcp`,
        },
      },
    },
    null,
    2,
  );

/** The transcript of a conversation: an earlier turn, then the turn the hook ends, with a step between. */
async function transcript(home: string): Promise<string> {
  const file = join(home, "transcript_full.jsonl");
  const step = (n: number, type: string, more: object) =>
    JSON.stringify({ step_index: n, source: "MODEL", type, status: "DONE", ...more });
  await writeFile(
    file,
    [
      step(0, "USER_INPUT", { content: "<USER_REQUEST>\nfirst\n</USER_REQUEST>" }),
      step(1, "PLANNER_RESPONSE", { model: "m", content: EARLIER }),
      step(2, "USER_INPUT", { content: `<USER_REQUEST>\n${TYPED}\n</USER_REQUEST>` }),
      step(3, "PLANNER_RESPONSE", { model: "m", content: STEP }),
      step(4, "GENERIC", { content: "tool result with a secret" }),
      step(5, "PLANNER_RESPONSE", { model: "m", output_tokens: 5, content: ANSWERED }),
    ].join("\n") + "\n",
  );
  return file;
}

/** What Antigravity hands a hook, with the fields of its own that a hook of that event gets. */
export const given = (event: string, file: string, more: object = {}) => ({
  artifactDirectoryPath: "/home/demo/.gemini/antigravity-cli/brain/x",
  conversationId: CONVERSATION,
  cwd: scene.project,
  hookEventName: event,
  lastUserInput: TYPED,
  modelName: "gemini-4-hydrogen-medium",
  transcriptPath: file,
  workspacePaths: [scene.project],
  ...more,
});

export interface Setup {
  home: string;
  data: string;
  tmp: string;
  file: string;
}

export async function setup(list: (url: string) => string, stand: { url: string }): Promise<Setup> {
  const home = await mkdtemp(join(scene.root, "home-"));
  await mkdir(join(home, ".gemini/config"), { recursive: true });
  await writeFile(join(home, ".gemini/config/mcp_config.json"), list(stand.url));
  const data = await mkdtemp(join(scene.root, "data-"));
  scene.data.push(data);
  const tmp = await mkdtemp(join(scene.root, "tmp-"));
  return { home, data, tmp, file: await transcript(home) };
}

export function hook(
  event: string,
  on: Setup,
  input: object,
  environment: Record<string, string> = {},
): Promise<{ out: string; took: number; pid: number }> {
  return new Promise((resolve) => {
    const began = Date.now();
    const child = spawn("sh", [SCRIPT, event], {
      cwd: join(fileURLToPath(new URL("../../plugins/antigravity", import.meta.url))),
      env: {
        PATH: process.env["PATH"] ?? "",
        HOME: on.home,
        PLUGIN_DATA: on.data,
        TMPDIR: on.tmp,
        ...environment,
      },
      stdio: ["pipe", "pipe", "ignore"],
      detached: true,
    });
    let out = "";
    child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString("utf8")));
    child.on("close", () => resolve({ out, took: Date.now() - began, pid: child.pid ?? 0 }));
    child.stdin.end(JSON.stringify(input));
  });
}

/** Until the helpers a hook left behind have ended, which is when nothing of theirs is written any more. */
const waiting = (data: string) =>
  existsSync(join(data, "queue")) ? readdirSync(join(data, "queue")) : [];

export const drained = (on: Setup) => eventually(() => expect(waiting(on.data)).toEqual([]));

export const line = (heard: Heard) => ({
  path: `${heard.method} ${heard.path}`,
  body: JSON.parse(heard.body || "{}") as Record<string, string>,
  capture: heard.headers["x-uketsugi-capture"] ?? "",
  client: heard.headers["x-uketsugi-client"],
  authorization: heard.headers["authorization"],
});

export const reads = () => ({ headers: { "X-Uketsugi-Reading": "true" } });
