/**
 * What Antigravity's plugin script sends, tested with the hook inputs Antigravity 1.5.11 gave (a
 * conversation's id, the last thing typed, a transcript's path), a transcript of its own layout and a
 * server of the test's own: the address and the token come from `~/.gemini/config/mcp_config.json`, the
 * turn goes as Antigravity's own client under the rules of Claude Code's plugin, and nothing else
 * of the transcript leaves.
 */
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { eventually, startFakeServer, type Answer, type Heard } from "@uketsugi/testkit";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  generatedAntigravityQueue,
  generatedAntigravityScript,
} from "../scripts/generate-plugins.ts";
import { filesOf } from "./support/plugin-folder.ts";

const SCRIPT = fileURLToPath(
  new URL("../plugins/antigravity/hooks/from-antigravity.sh", import.meta.url),
);
const TOKEN = "ukt_test_secret_token_of_the_person";
const CONVERSATION = "157b94ac-e810-4f83-9802-c20a17c60c6e";
/** A line that is in the transcript and that nothing but the last answer of the last turn may send. */
const EARLIER = "Hydrangea-earlier-turn-answer";
const STEP = "Walnut-intermediate-step-text";
const TYPED = 'Use "Postgres 16" here.\nPassword is hunter22, ü and \\ too.';
const ANSWERED = 'Noted: Postgres 16. See `db.ts:4` and "the\nplan".';
let root = "";
let project = "";

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "antigravity-hooks-"));
  project = join(root, "project");
  await mkdir(project);
});
afterAll(() => rm(root, { recursive: true, force: true }));

/** `mcp_config.json` as `agy mcp add` writes it, with a server named uketsugi added with a token, or none. */
const config = (url: string, authorization?: string, disabled = false) =>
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
const given = (event: string, file: string, more: object = {}) => ({
  artifactDirectoryPath: "/home/demo/.gemini/antigravity-cli/brain/x",
  conversationId: CONVERSATION,
  cwd: project,
  hookEventName: event,
  lastUserInput: TYPED,
  modelName: "gemini-4-hydrogen-medium",
  transcriptPath: file,
  workspacePaths: [project],
  ...more,
});

interface Setup {
  home: string;
  data: string;
  tmp: string;
  file: string;
}

async function setup(list: (url: string) => string, stand: { url: string }): Promise<Setup> {
  const home = await mkdtemp(join(root, "home-"));
  await mkdir(join(home, ".gemini/config"), { recursive: true });
  await writeFile(join(home, ".gemini/config/mcp_config.json"), list(stand.url));
  const data = await mkdtemp(join(root, "data-"));
  const tmp = await mkdtemp(join(root, "tmp-"));
  return { home, data, tmp, file: await transcript(home) };
}

function hook(
  event: string,
  on: Setup,
  input: object,
  environment: Record<string, string> = {},
): Promise<{ out: string; took: number }> {
  return new Promise((resolve) => {
    const began = Date.now();
    const child = spawn("sh", [SCRIPT, event], {
      cwd: join(fileURLToPath(new URL("../plugins/antigravity", import.meta.url))),
      env: {
        PATH: process.env["PATH"] ?? "",
        HOME: on.home,
        PLUGIN_DATA: on.data,
        TMPDIR: on.tmp,
        ...environment,
      },
      stdio: ["pipe", "pipe", "ignore"],
    });
    let out = "";
    child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString("utf8")));
    child.on("close", () => resolve({ out, took: Date.now() - began }));
    child.stdin.end(JSON.stringify(input));
  });
}

const line = (heard: Heard) => ({
  path: `${heard.method} ${heard.path}`,
  body: JSON.parse(heard.body || "{}") as Record<string, string>,
  capture: heard.headers["x-uketsugi-capture"] ?? "",
  client: heard.headers["x-uketsugi-client"],
  authorization: heard.headers["authorization"],
});

/** A start and a turn's end of one session against one server; what the server heard once `expected` arrived. */
async function session(
  answer: (heard: Heard) => Answer,
  expected: number,
  environment: Record<string, string> = {},
  authorization: string | null = `Bearer ${TOKEN}`,
) {
  const stand = await startFakeServer(answer);
  const on = await setup((url) => config(url, authorization ?? undefined), stand);
  try {
    const start = await hook("SessionStart", on, given("SessionStart", on.file), environment);
    const stop = await hook("Stop", on, given("Stop", on.file, { fullyIdle: true }), environment);
    await eventually(() => expect(stand.received.length).toBeGreaterThanOrEqual(expected));
    return { on, printed: [start.out, stop.out], heard: [...stand.received] };
  } finally {
    await stand.close();
  }
}

const reads = () => ({ headers: { "X-Uketsugi-Reading": "true" } });

test("where a model reads, what was typed and the last answer of the turn are sent as Antigravity's own client, in the conversation's id, with the token from its file", async () => {
  const { printed, heard } = await session(reads, 3);
  expect(printed).toEqual(["", ""]);
  const [start, request, stop] = heard.map(line);
  expect(start).toMatchObject({ path: "GET /api/connect", client: "antigravity-client" });
  expect(request).toMatchObject({
    path: "POST /api/hooks/claude-code",
    capture: "true",
    client: "antigravity-client",
    authorization: `Bearer ${TOKEN}`,
    body: { hook_event_name: "UserPromptSubmit", session_id: CONVERSATION, prompt: TYPED },
  });
  expect(stop).toMatchObject({
    capture: "true",
    client: "antigravity-client",
    body: { hook_event_name: "Stop", session_id: CONVERSATION, last_assistant_message: ANSWERED },
  });
});

test("nothing else of the transcript is sent, and nothing else of the person's configuration", async () => {
  const { heard } = await session(reads, 3);
  const everything = heard.map((one) => one.body + JSON.stringify(one.headers)).join("\n");
  for (const other of [EARLIER, STEP, "tool result with a secret", "other-secret", "127.0.0.1:9"])
    expect(everything).not.toContain(other);
});

test("the project is the directory the conversation began in, not the plugin's folder the hook runs in", async () => {
  const { heard } = await session(reads, 3);
  // No origin remote in the test's folder: the machine and the directory name the project.
  const directories = heard
    .slice(1)
    .map((one) => decodeURIComponent(String(one.headers["x-uketsugi-directory"] ?? "")));
  expect(directories).toEqual([project, project]);
});

test("with no model on the server, or with UKT_TURNS=false, no request is sent and the turn's end says nothing of turns", async () => {
  for (const none of [
    await session(() => ({}), 2),
    await session(reads, 2, { UKT_TURNS: "false" }),
  ]) {
    expect(none.heard.map((one) => line(one).body["hook_event_name"] ?? "GET")).toEqual([
      "GET",
      "Stop",
    ]);
    expect(none.heard.slice(1).every((one) => line(one).capture === "")).toBe(true);
    expect(line(none.heard[1] as Heard).body["last_assistant_message"]).toBe(ANSWERED);
  }
});

test("nothing typed is left on the disk", async () => {
  const { on } = await session(reads, 3);
  for (const folder of [on.data, on.tmp]) {
    const texts = Object.values(filesOf(folder)).join("\n");
    expect(texts).not.toContain("hunter22");
    expect(texts).not.toContain("Postgres");
  }
});

test("a server that stands still does not hold up a turn's end, which is sent all the same", async () => {
  const stand = await startFakeServer(async () => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    return reads();
  });
  const on = await setup((url) => config(url, `Bearer ${TOKEN}`), stand);
  try {
    // The flag a start leaves is there already: a turn is not held up to ask.
    await mkdir(on.data, { recursive: true });
    const stop = await hook("Stop", on, given("Stop", on.file));
    expect(stop.out).toBe("");
    expect(stop.took).toBeLessThan(1000);
    await eventually(() =>
      expect(stand.received.map((one) => line(one).body["hook_event_name"])).toContain("Stop"),
    );
  } finally {
    await stand.close();
  }
});

test("a server signed in to with /mcp has no token here: the plugin sends it none and the server refuses, and the hooks print nothing", async () => {
  const { printed, heard } = await session(() => ({ status: 401 }), 2, {}, null);
  expect(printed).toEqual(["", ""]);
  expect(heard.every((one) => line(one).authorization === undefined)).toBe(true);
  // Refused at the start, no model is known to read: no request is sent, only the turn's end.
  expect(heard.map((one) => line(one).body["hook_event_name"] ?? "GET")).toEqual(["GET", "Stop"]);
});

test("a server Antigravity was not given, or has switched off, leaves the hooks silent and sends nothing", async () => {
  const stand = await startFakeServer(reads);
  try {
    for (const list of [
      () => JSON.stringify({ mcpServers: {} }),
      (url: string) => config(url, undefined, true),
      () => "not json at all",
    ]) {
      const on = await setup(list, stand);
      expect((await hook("SessionStart", on, given("SessionStart", on.file))).out).toBe("");
      expect((await hook("Stop", on, given("Stop", on.file))).out).toBe("");
    }
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(stand.received).toEqual([]);
  } finally {
    await stand.close();
  }
});

test("the plugin's folder holds the rule, a start and a turn's end, the one script Claude Code's plugin sends with and the queue Codex's keeps, and no address or token", () => {
  const folder = fileURLToPath(new URL("../plugins/antigravity", import.meta.url));
  const files = filesOf(folder);
  expect(Object.keys(files).toSorted()).toEqual([
    "hooks.json",
    "hooks/from-antigravity.sh",
    "hooks/queue.sh",
    "hooks/to-server.sh",
    "plugin.json",
    "rules/AGENTS.md",
  ]);
  const { uketsugi } = JSON.parse(files["hooks.json"] ?? "{}") as {
    uketsugi: Record<string, { type: string; command: string }[]>;
  };
  expect(Object.keys(uketsugi).toSorted()).toEqual(["SessionStart", "Stop"]);
  for (const [event, [hook]] of Object.entries(uketsugi))
    expect(hook).toMatchObject({
      type: "command",
      command: `sh ./hooks/from-antigravity.sh ${event}`,
    });
  for (const { path, text } of [generatedAntigravityScript(), generatedAntigravityQueue()])
    expect(files[path.slice(folder.length + 1)], "run `pnpm generate`").toBe(text);
  const own = [files["hooks.json"], files["hooks/from-antigravity.sh"], files["plugin.json"]].join(
    "\n",
  );
  expect(own).not.toMatch(/https?:\/\/(?!github\.com)|ukt_[0-9a-f]{12}|Bearer [A-Za-z0-9]/i);
});

test("a start asks the server whether a model reads and sends it nothing of what Antigravity handed the hook, with the switch off or on", async () => {
  for (const [environment, expected] of [
    [{}, 3],
    [{ UKT_TURNS: "false" }, 2],
  ] as const) {
    const { heard } = await session(reads, expected, environment);
    const [start] = heard;
    expect(`${start?.method} ${start?.path}`).toBe("GET /api/connect");
    expect(start?.body).toBe("");
  }
});

/** A session of one start and one turn's end over a transcript and a config the test wrote, and what the server heard of the turn. */
async function turnOver(write: (on: Setup, url: string) => Promise<void>, expected: number) {
  const stand = await startFakeServer(reads);
  const on = await setup((url) => config(url, `Bearer ${TOKEN}`), stand);
  try {
    await write(on, stand.url);
    await hook("SessionStart", on, given("SessionStart", on.file));
    await hook("Stop", on, given("Stop", on.file));
    await new Promise((resolve) => setTimeout(resolve, 1500));
    if (expected > 0)
      await eventually(() => expect(stand.received.length).toBeGreaterThanOrEqual(expected));
    return stand.received.map(line);
  } finally {
    await stand.close();
  }
}

const lines = (...steps: object[]) => steps.map((step) => JSON.stringify(step)).join("\n") + "\n";

test("a turn that ends in a tool call sends no answer, and no argument of the call is taken for one", async () => {
  const heard = await turnOver(
    (on) =>
      writeFile(
        on.file,
        lines(
          { step_index: 0, type: "USER_INPUT", content: "<USER_REQUEST>\nx\n</USER_REQUEST>" },
          {
            step_index: 1,
            type: "PLANNER_RESPONSE",
            tool_calls: [{ name: "write", args: { path: "x", content: "SECRET-FILE-BODY" } }],
          },
        ),
      ),
    2,
  );
  expect(heard.map((one) => one.body["hook_event_name"] ?? "GET")).toEqual([
    "GET",
    "UserPromptSubmit",
  ]);
  expect(JSON.stringify(heard)).not.toContain("SECRET-FILE-BODY");
});

test("a turn that was typed and never answered does not send the answer of the turn before it", async () => {
  const heard = await turnOver(
    (on) =>
      writeFile(
        on.file,
        lines(
          { step_index: 0, type: "USER_INPUT", content: "<USER_REQUEST>\nfirst\n</USER_REQUEST>" },
          { step_index: 1, type: "PLANNER_RESPONSE", content: EARLIER },
          { step_index: 2, type: "USER_INPUT", content: "<USER_REQUEST>\nsecond\n</USER_REQUEST>" },
        ),
      ),
    2,
  );
  expect(JSON.stringify(heard)).not.toContain(EARLIER);
  expect(heard.map((one) => one.body["hook_event_name"] ?? "GET")).toEqual([
    "GET",
    "UserPromptSubmit",
  ]);
});

test("the server is found in a config however it is laid out, indented four spaces or on one line", async () => {
  for (const indent of [4, 0]) {
    const heard = await turnOver(async (on, url) => {
      const text = JSON.stringify(JSON.parse(config(url, `Bearer ${TOKEN}`)), null, indent);
      await writeFile(join(on.home, ".gemini/config/mcp_config.json"), text);
    }, 3);
    expect(
      heard.map((one) => one.body["hook_event_name"] ?? "GET"),
      `indent ${indent}`,
    ).toEqual(["GET", "UserPromptSubmit", "Stop"]);
    expect(heard[1]?.authorization).toBe(`Bearer ${TOKEN}`);
  }
});

test("a start does not hold Antigravity up for a server that stands still", async () => {
  const stand = await startFakeServer(async () => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    return reads();
  });
  const on = await setup((url) => config(url, `Bearer ${TOKEN}`), stand);
  try {
    const start = await hook("SessionStart", on, given("SessionStart", on.file));
    expect(start.took).toBeLessThan(1000);
  } finally {
    await stand.close();
  }
});
