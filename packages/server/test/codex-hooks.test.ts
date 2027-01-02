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
import { eventually, startFakeServer, type Heard } from "@uketsugi/testkit";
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
async function session(
  reads: boolean,
  environment: Record<string, string> = {},
  expected = reads ? 3 : 2,
) {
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
    // A prompt and a turn's end are sent by a process of their own, after their hook has ended.
    await eventually(() => expect(stand.received.length).toBeGreaterThanOrEqual(expected));
    return { printed, heard: [...stand.received] };
  } finally {
    await stand.close();
  }
}

const line = (heard: Heard) => ({
  // A start carries no body: it is the question whether a model reads, a GET.
  event:
    heard.path === "/api/connect"
      ? "SessionStart"
      : (JSON.parse(heard.body || "{}") as { hook_event_name?: string }).hook_event_name,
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
  for (const none of [await session(false), await session(true, { UKT_TURNS: "false" }, 2)]) {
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

/** Runs one hook of the script as `home` (a folder the plugin's state and temporary files are in) and says how long it took and what it printed. */
function hookOf(
  event: string,
  home: string,
  input: object = {},
  fake?: string,
): Promise<{ took: number; said: string }> {
  return new Promise((resolve) => {
    const began = Date.now();
    const child = spawn("sh", [SCRIPT, event], {
      cwd: root,
      env: {
        PATH: `${fake ?? bin}:${process.env["PATH"] ?? ""}`,
        HOME: root,
        TMPDIR: home,
        CLAUDE_PROJECT_DIR: root,
        UKT_TEST_TOKEN: TOKEN,
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let said = "";
    child.stdout.on("data", (chunk: Buffer) => (said += chunk.toString("utf8")));
    child.stderr.on("data", (chunk: Buffer) => (said += chunk.toString("utf8")));
    child.on("close", () => resolve({ took: Date.now() - began, said }));
    child.stdin.end(JSON.stringify({ session_id: "t-3", hook_event_name: event, ...input }));
  });
}

/** A folder holding a `codex` that is `body`, for a hook to run instead of the test's own. */
async function codexThat(body: string) {
  const folder = await mkdtemp(join(root, "fake-"));
  await writeFile(join(folder, "codex"), `#!/bin/sh\n${body}\n`);
  await chmod(join(folder, "codex"), 0o755);
  return folder;
}

test("a prompt and a turn's end end at once however long the server stands still, and the server is still sent them", async () => {
  const stand = await startFakeServer(async () => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    return { headers: { "X-Uketsugi-Reading": "true" } };
  });
  const home = await mkdtemp(join(root, "home-"));
  await writeFile(join(root, "list.json"), listing(stand.url, "UKT_TEST_TOKEN"));
  try {
    const prompt = await hookOf("UserPromptSubmit", home, { prompt: "One" });
    const stop = await hookOf("Stop", home, { last_assistant_message: "Two" });
    expect([prompt.said, stop.said]).toEqual(["", ""]);
    expect(Math.max(prompt.took, stop.took)).toBeLessThan(1000);
    // Not before a start has told that a model reads: a prompt is held back where none is known to.
    await eventually(() => expect(stand.received.map((one) => line(one).event)).toContain("Stop"));
  } finally {
    await stand.close();
  }
});

test("a turn's end is sent after the prompt of its own turn, though its hook came right behind it and asking for the address is slow", async () => {
  const stand = await startFakeServer(() => ({ headers: { "X-Uketsugi-Reading": "true" } }));
  const home = await mkdtemp(join(root, "home-"));
  // The first question it is asked after the start is slow, the one behind it quick.
  const slow = await codexThat(
    `if [ ! -f '${home}/asked' ] && [ -f '${home}/started' ]; then touch '${home}/asked'; sleep 0.8; fi\ncat '${join(root, "list.json")}'`,
  );
  await writeFile(join(root, "list.json"), listing(stand.url, "UKT_TEST_TOKEN"));
  try {
    // The start tells that a model reads: the flag is where the plugin keeps it.
    await hookOf("SessionStart", home, {}, slow);
    await writeFile(join(home, "started"), "");
    await hookOf("UserPromptSubmit", home, { prompt: "One" }, slow);
    await hookOf("Stop", home, { last_assistant_message: "Two" }, slow);
    await eventually(() => expect(stand.received).toHaveLength(3));
    expect(stand.received.map((one) => line(one).event)).toEqual([
      "SessionStart",
      "UserPromptSubmit",
      "Stop",
    ]);
  } finally {
    await stand.close();
  }
});

test("a server taken out of Codex is sent nothing by the turns after it, and two homes each send to their own", async () => {
  const [one, two] = [await startFakeServer(), await startFakeServer()];
  const [homeOne, homeTwo] = [
    await mkdtemp(join(root, "home-")),
    await mkdtemp(join(root, "home-")),
  ];
  const lists = [
    await codexThat(`printf '%s' '${listing(one.url, null)}'`),
    await codexThat(`printf '%s' '${listing(two.url, null)}'`),
    await codexThat("printf '[]'"),
  ] as [string, string, string];
  try {
    await hookOf("SessionStart", homeOne, {}, lists[0]);
    await hookOf("SessionStart", homeTwo, {}, lists[1]);
    await hookOf("Stop", homeOne, { last_assistant_message: "Home one" }, lists[0]);
    await eventually(() => expect(one.received.map((it) => line(it).event)).toContain("Stop"));
    expect(two.received.map((it) => line(it).event)).toEqual(["SessionStart"]);
    // `codex mcp remove uketsugi`: the next start finds none, and nothing later goes to the old one.
    await hookOf("SessionStart", homeOne, {}, lists[2]);
    await hookOf("Stop", homeOne, { last_assistant_message: "After the removal" }, lists[2]);
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(one.received.map((it) => line(it).event)).toEqual(["SessionStart", "Stop"]);
  } finally {
    await Promise.all([one.close(), two.close()]);
  }
});

test("a start ends within its six seconds for a `codex` that runs a child and holds the pipe, and sends nothing", async () => {
  const stand = await startFakeServer();
  const home = await mkdtemp(join(root, "home-"));
  const holding = await codexThat("sleep 20\ncat /dev/null");
  try {
    const { took, said } = await hookOf("SessionStart", home, {}, holding);
    expect(said).toBe("");
    expect(took).toBeLessThan(8000);
    expect(stand.received).toEqual([]);
  } finally {
    await stand.close();
  }
}, 20_000);

test("a start asks the server whether a model reads and sends it nothing of what Codex handed the hook", async () => {
  const stand = await startFakeServer(() => ({ headers: { "X-Uketsugi-Reading": "true" } }));
  const home = await mkdtemp(join(root, "home-"));
  await writeFile(join(root, "list.json"), listing(stand.url, "UKT_TEST_TOKEN"));
  try {
    await hookOf("SessionStart", home, {
      prompt: "my password is hunter22",
      transcript_path: "/x/y",
      cwd: "/secret/place",
    });
    expect(stand.received.map((one) => `${one.method} ${one.path}`)).toEqual(["GET /api/connect"]);
    expect(stand.received.map((one) => one.body)).toEqual([""]);
  } finally {
    await stand.close();
  }
});

test("a start that is refused or cannot reach the server tells a Codex person what to do in Codex's words, not Claude Code's", async () => {
  const home = await mkdtemp(join(root, "home-"));
  const stand = await startFakeServer(() => ({ status: 401 }));
  try {
    await writeFile(join(root, "list.json"), listing(stand.url, "UKT_TEST_TOKEN"));
    const refused = JSON.parse((await hookOf("SessionStart", home)).said) as {
      systemMessage: string;
    };
    expect(refused.systemMessage).toMatch(
      /refused the token Codex sends.*`ukt token`.*UKT_TEST_TOKEN/,
    );
    await writeFile(join(root, "list.json"), listing(stand.url, null));
    const unnamed = JSON.parse((await hookOf("SessionStart", home)).said) as {
      systemMessage: string;
    };
    expect(unnamed.systemMessage).toMatch(/`codex mcp list` names it/);
    await writeFile(join(root, "list.json"), listing("http://127.0.0.1:1", "UKT_TEST_TOKEN"));
    const gone = JSON.parse((await hookOf("SessionStart", home)).said) as { systemMessage: string };
    expect(gone.systemMessage).toMatch(/could not be reached.*`codex mcp list`/);
    for (const { systemMessage } of [refused, unnamed, gone])
      expect(systemMessage).not.toContain("/plugin");
  } finally {
    await stand.close();
  }
});

test("a prompt names the folder Codex's hook was run in, though Codex sets no CLAUDE_PROJECT_DIR, so a folder with no origin gets its session", async () => {
  const stand = await startFakeServer(() => ({ headers: { "X-Uketsugi-Reading": "true" } }));
  const data = await mkdtemp(join(root, "data-"));
  const folder = await mkdtemp(join(root, "no-origin-"));
  await writeFile(join(root, "list.json"), listing(stand.url, "UKT_TEST_TOKEN"));
  // Exactly what Codex gives a hook: its cwd and the event, and no variable of Claude Code's.
  const run = (event: string, input: object) =>
    new Promise<void>((resolve) => {
      const child = spawn("sh", [SCRIPT, event], {
        cwd: folder,
        env: {
          PATH: `${bin}:${process.env["PATH"] ?? ""}`,
          HOME: root,
          CLAUDE_PLUGIN_DATA: data,
          UKT_TEST_TOKEN: TOKEN,
        },
        stdio: ["pipe", "ignore", "ignore"],
      });
      child.on("close", () => resolve());
      child.stdin.end(
        JSON.stringify({ session_id: "t-9", hook_event_name: event, cwd: folder, ...input }),
      );
    });
  try {
    await run("SessionStart", {});
    await run("UserPromptSubmit", { prompt: "First words" });
    await eventually(() => expect(stand.received.length).toBeGreaterThanOrEqual(2));
    const hex = Buffer.from(folder).toString("hex").replace(/../g, "%$&");
    expect(stand.received[1]?.headers["x-uketsugi-directory"]).toBe(hex);
  } finally {
    await stand.close();
  }
});
