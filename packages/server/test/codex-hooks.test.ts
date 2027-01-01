/**
 * What Codex's plugin script sends, tested with a `codex` and a server of the test's own: it takes
 * the address and the token's variable from `codex mcp list --json`, names Codex's client, and
 * sends what was typed and answered under the rules of Claude Code's plugin.
 */
import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startFakeServer, type Heard } from "@uketsugi/testkit";
import { afterAll, beforeAll, expect, test } from "vitest";

const SCRIPT = fileURLToPath(new URL("../plugins/codex/hooks/from-codex.sh", import.meta.url));
const TOKEN = "ukt_test_secret_token_of_the_person";
let root = "";
let bin = "";

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "codex-hooks-"));
  bin = join(root, "bin");
  await mkdir(bin);
  await writeFile(join(bin, "codex"), `#!/bin/sh\ncat '${join(root, "list.json")}'\n`);
  await chmod(join(bin, "codex"), 0o755);
});
afterAll(() => rm(root, { recursive: true, force: true }));

/** `codex mcp list --json` of a server of that address, added with a token variable or none. */
const listing = (url: string, variable: string | null) =>
  JSON.stringify(
    [
      {
        name: "uketsugi",
        enabled: true,
        transport: { type: "streamable_http", url: `${url}/mcp`, bearer_token_env_var: variable },
      },
    ],
    null,
    2,
  );

/** One session of Codex's hooks against one server: the events, in order, and what the server heard. */
async function session(reads: boolean, environment: Record<string, string> = {}) {
  const reading: Record<string, string> = reads ? { "X-Uketsugi-Reading": "true" } : {};
  const stand = await startFakeServer(() => ({
    headers: reading,
  }));
  const data = await mkdtemp(join(root, "data-"));
  await writeFile(join(root, "list.json"), listing(stand.url, "UKT_TEST_TOKEN"));
  const run = (event: string, input: object) =>
    new Promise<string>((resolve) => {
      const child = spawn("sh", [SCRIPT, event], {
        cwd: root,
        env: {
          PATH: `${bin}:${process.env["PATH"] ?? ""}`,
          HOME: root,
          CLAUDE_PLUGIN_DATA: data,
          CLAUDE_PROJECT_DIR: root,
          UKT_TEST_TOKEN: TOKEN,
          ...environment,
        },
        stdio: ["pipe", "pipe", "ignore"],
      });
      let out = "";
      child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString("utf8")));
      child.on("close", () => resolve(out));
      child.stdin.end(JSON.stringify({ session_id: "t-1", hook_event_name: event, ...input }));
    });
  try {
    const printed = [
      await run("SessionStart", {}),
      await run("UserPromptSubmit", { prompt: "Why do webhooks arrive twice?" }),
      await run("Stop", { last_assistant_message: "Because retries." }),
    ];
    return { printed, heard: [...stand.received] };
  } finally {
    await stand.close();
  }
}

const line = (heard: Heard) => ({
  event: (JSON.parse(heard.body || "{}") as { hook_event_name?: string }).hook_event_name,
  path: `${heard.method} ${heard.path}`,
  capture: heard.headers["x-uketsugi-capture"] ?? "",
  client: heard.headers["x-uketsugi-client"],
  authorization: heard.headers["authorization"],
});

test("where a model reads, a prompt and a turn's end are sent as Codex's own client with the token from its variable, and the hooks print nothing", async () => {
  const { printed, heard } = await session(true);
  expect(printed).toEqual(["", "", ""]);
  expect(heard.map(line)).toMatchObject([
    { path: "GET /api/connect", client: "codex-mcp-client" },
    { event: "UserPromptSubmit", capture: "true", client: "codex-mcp-client" },
    { event: "Stop", capture: "true", client: "codex-mcp-client" },
  ]);
  expect(line(heard[1] as Heard).authorization).toBe(`Bearer ${TOKEN}`);
});

test("with no model on the server, or with UKT_TURNS=false, no prompt is sent and the turn's end says nothing of turns", async () => {
  for (const none of [await session(false), await session(true, { UKT_TURNS: "false" })]) {
    expect(none.heard.map((one) => line(one).event)).toEqual(["SessionStart", "Stop"]);
    expect(none.heard.slice(1).every((one) => line(one).capture === "")).toBe(true);
  }
});

test("a server Codex was not given leaves the hooks silent and sends nothing", async () => {
  await writeFile(join(root, "list.json"), "[]");
  const stand = await startFakeServer();
  try {
    const child = spawn("sh", [SCRIPT, "UserPromptSubmit"], {
      env: { PATH: `${bin}:${process.env["PATH"] ?? ""}`, HOME: root },
      stdio: ["pipe", "pipe", "ignore"],
    });
    child.stdin.end("{}");
    await new Promise((resolve) => child.on("close", resolve));
    expect(stand.received).toEqual([]);
  } finally {
    await stand.close();
  }
});
