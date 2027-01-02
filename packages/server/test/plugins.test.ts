/**
 * The plugins the server ships: that their files say what the server's own code says (how a person
 * gets them is `plugins-delivery.test.ts`), and that the one script a hook runs sends
 * what it is handed and stays out of the session's way when anything is wrong.
 */
import { execFile, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer as createNetServer, type AddressInfo, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { BLOCK_TEXT, SERVER_NAME } from "@uketsugi/contracts";
import { acceptToken } from "@uketsugi/core";
import { startFakeServer, type FakeServer, type Heard } from "@uketsugi/testkit";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { generatedRule } from "../scripts/generate-plugins.ts";
import { PLUGIN_NAME } from "../src/connect.ts";
import { composeServer, openLocalPorts } from "../src/index.ts";
import { ownClock } from "./own-clock.ts";

const PLUGINS = fileURLToPath(new URL("../plugins", import.meta.url));
const SCRIPT = join(PLUGINS, "claude-code/hooks/to-server.sh");
const TOKEN = "ukt_test_token_for_the_plugins";
const run = promisify(execFile);
/** What a hook of the plugin may take before Claude Code ends it: its own `timeout`, from hooks.json. */
const hookSeconds = (event: string): number => {
  const { hooks } = JSON.parse(
    readFileSync(join(PLUGINS, "claude-code/hooks/hooks.json"), "utf8"),
  ) as { hooks: Record<string, { hooks: { timeout: number }[] }[]> };
  return hooks[event]?.[0]?.hooks[0]?.timeout ?? 0;
};
/** The shortest wait of a server that is still starting; anything that ends sooner was told as something else. */
const STARTING_WAIT_MS = 9000;
const json = async (path: string) =>
  JSON.parse(await readFile(join(PLUGINS, path), "utf8")) as unknown;

describe("the plugins' files", () => {
  test("the rule Antigravity's plugin carries is what the block generates now (run `pnpm generate` if not)", async () => {
    const { path, text } = generatedRule();
    expect(await readFile(path, "utf8")).toBe(text);
    expect(text).toBe(BLOCK_TEXT);
  });

  test("say what the server's code says: its names and its tools' names", async () => {
    expect(await json("antigravity/plugin.json")).toMatchObject({ name: PLUGIN_NAME });
    const marketplace = await json(".claude-plugin/marketplace.json");
    expect(marketplace).toMatchObject({
      name: PLUGIN_NAME,
      plugins: [{ name: PLUGIN_NAME, source: "./claude-code" }],
    });
    const plugin = (await json("claude-code/.claude-plugin/plugin.json")) as {
      mcpServers: Record<string, { url: string; headers: Record<string, string> }>;
    };
    expect(plugin).toMatchObject({ name: PLUGIN_NAME });
    expect(plugin.mcpServers).toEqual({
      [SERVER_NAME]: {
        type: "http",
        url: "${user_config.url}/mcp",
        headers: { Authorization: "Bearer ${user_config.token}" },
      },
    });
    // The hook that says which conversation a call belongs to runs before the server's tools and
    // no others: under the plugin's name for them, and under the name they have for someone who
    // had added the server by its URL before installing the plugin.
    const { hooks } = (await json("claude-code/hooks/hooks.json")) as {
      hooks: Record<string, { matcher?: string; hooks: { command: string; args: string[] }[] }[]>;
    };
    expect(new Set(Object.keys(hooks))).toEqual(
      new Set(["SessionStart", "PreToolUse", "UserPromptSubmit", "Stop", "SessionEnd"]),
    );
    const matcher = new RegExp(`^(?:${hooks.PreToolUse?.[0]?.matcher})$`);
    const tools = [
      `mcp__plugin_${PLUGIN_NAME}_${SERVER_NAME}__search_facts`,
      `mcp__${SERVER_NAME}__claim_task`,
    ];
    expect(tools.filter((tool) => matcher.test(tool))).toEqual(tools);
    expect(
      ["Bash", "mcp__github__search", `mcp__plugin_other_${SERVER_NAME}__x`].filter((tool) =>
        matcher.test(tool),
      ),
    ).toEqual([]);
    // Every hook runs the one script, and two name themselves to it: the start of a session,
    // the one event whose answer the script prints, and a prompt, the one thing it sends only
    // where the person turned that on.
    const script = "${CLAUDE_PLUGIN_ROOT}/hooks/to-server.sh";
    const named = new Set(["SessionStart", "UserPromptSubmit"]);
    for (const [event, [group]] of Object.entries(hooks)) {
      const args = named.has(event) ? [script, event] : [script];
      expect(group?.hooks, event).toMatchObject([{ command: "sh", args }]);
    }
    const options = (plugin as unknown as { userConfig: Record<string, { type: string }> })
      .userConfig;
    expect(options["capture"]).toMatchObject({ type: "boolean" });
    // On as installed: a person who does nothing is read.
    expect(options["capture"]).toMatchObject({ default: true });
  });
});

describe("the script a hook runs", () => {
  let answer: { status: number; body: string; headers?: Record<string, string> } = {
    status: 200,
    body: "{}",
  };
  const current = () => answer;
  let stand: FakeServer;
  let received: Heard[] = [];
  let url = "";
  let work = "";
  let home = "";
  let data = "";

  /**
   * Runs the script as Claude Code runs a hook: its input on standard input, the plugin's options
   * in the environment, and the event's name as its argument where the hook gives one.
   */
  function hook(
    input: string,
    options: {
      event?: string;
      url?: string;
      token?: string;
      capture?: string;
      path?: string;
      /** Where the script keeps what a server told it; each test has its own unless it says. */
      data?: string;
    } = {},
  ) {
    return new Promise<{ code: number | null; out: string }>((resolve, reject) => {
      const child = spawn(
        "/bin/sh",
        [SCRIPT, ...(options.event === undefined ? [] : [options.event])],
        {
          env: {
            PATH: options.path ?? process.env["PATH"],
            HOME: home,
            CLAUDE_PLUGIN_DATA: options.data ?? data,
            CLAUDE_PROJECT_DIR: work,
            CLAUDE_PLUGIN_OPTION_URL: options.url ?? `${url}/`,
            CLAUDE_PLUGIN_OPTION_TOKEN: options.token ?? TOKEN,
            // Claude Code hands a hook only the options its person set.
            ...(options.capture === undefined
              ? {}
              : { CLAUDE_PLUGIN_OPTION_CAPTURE: options.capture }),
          },
          stdio: ["pipe", "pipe", "inherit"],
        },
      );
      let out = "";
      child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString("utf8")));
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, out }));
      // A script that ends before it reads its input closes the pipe under the writer.
      child.stdin.on("error", () => undefined);
      child.stdin.end(input);
    });
  }
  /** A session's start, answered as a server with (or without) a model answers it. */
  const start = async (reads: boolean, capture?: string) => {
    answer = {
      status: 200,
      body: context("The block."),
      headers: reads ? { "X-Uketsugi-Reading": "true" } : {},
    };
    await hook('{"hook_event_name":"SessionStart","session_id":"c-1"}', {
      event: "SessionStart",
      capture,
    });
  };
  const context = (text: string) =>
    JSON.stringify({
      hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text },
    });

  beforeAll(async () => {
    work = await mkdtemp(join(tmpdir(), "uketsugi-hook-"));
    await run("git", ["init", "-q", work]);
    // A remote with a password in it, as some are written.
    const origin = "https://ann:hunter2@github.com/acme/billing-service.git";
    await run("git", ["-C", work, "remote", "add", "origin", origin]);
    // The person's own settings for curl, which would have it print the answer's headers too.
    home = join(work, "home");
    await mkdir(home);
    data = join(work, "data");
    await writeFile(join(home, ".curlrc"), '--include\n-w "status %{http_code}"\n');
    stand = await startFakeServer(current);
    ({ url, received } = stand);
  });

  afterAll(async () => {
    await stand.close();
    await rm(work, { recursive: true, force: true });
  });

  test("sends its input as it came, with the token and the directory's origin, and at a session's start prints the context it is answered", async () => {
    const input = JSON.stringify({
      hook_event_name: "SessionStart",
      session_id: "c-1",
      note: 'a "quoted" word',
    });
    answer = {
      status: 200,
      body: context('The block.\n\nThe brief: "open" · t\u00e2ches \\ done.'),
    };
    const { code, out } = await hook(input, { event: "SessionStart" });
    expect(code).toBe(0);
    // Its own settings file for curl is not read: the output is the answer and nothing around it.
    expect(out).toBe(`${answer.body}\n`);
    expect(received.at(-1)).toMatchObject({
      path: "/api/hooks/claude-code",
      body: input,
      headers: {
        authorization: `Bearer ${TOKEN}`,
        "content-type": "application/json",
        // The remote's password stays on the person's machine.
        "x-uketsugi-origin": "https://github.com/acme/billing-service.git",
      },
    });
  });

  test("sends what the person asked where the server said at the session's start that a model reads, unless the person turned it off, and then says so with everything it sends", async () => {
    const prompt = JSON.stringify({
      hook_event_name: "UserPromptSubmit",
      session_id: "c-1",
      prompt: "Why do webhooks arrive twice?",
    });
    const stop = JSON.stringify({ hook_event_name: "Stop", session_id: "c-1" });
    const sent = () => received.length;
    answer = { status: 200, body: "{}" };

    // A server with no model: the prompt does not leave, and nothing of turns is said.
    await start(false);
    let before = sent();
    for (const capture of [undefined, "true"]) {
      expect(await hook(prompt, { event: "UserPromptSubmit", capture })).toEqual({
        code: 0,
        out: "",
      });
    }
    expect(sent()).toBe(before);
    await hook(stop);
    expect(received.at(-1)?.headers["x-uketsugi-capture"] ?? "").toBe("");

    // A server with one, and nothing touched: the prompt and the answer are sent, with the header.
    await start(true);
    await hook(prompt, { event: "UserPromptSubmit" });
    expect(received.at(-1)).toMatchObject({
      body: prompt,
      headers: { "x-uketsugi-capture": "true" },
    });
    await hook(stop);
    expect(received.at(-1)).toMatchObject({
      body: stop,
      headers: { "x-uketsugi-capture": "true" },
    });

    // The one switch: with it off the prompt is not sent and the header is not.
    before = sent();
    for (const capture of ["false", "False", "0", "no", "off"]) {
      expect(await hook(prompt, { event: "UserPromptSubmit", capture })).toEqual({
        code: 0,
        out: "",
      });
    }
    expect(sent()).toBe(before);
    await hook(stop, { capture: "false" });
    expect(received.at(-1)?.headers["x-uketsugi-capture"] ?? "").toBe("");

    // A model taken away is known at the next session's start.
    await start(false);
    before = sent();
    await hook(prompt, { event: "UserPromptSubmit" });
    expect(sent()).toBe(before);
  });

  test("prints nothing a harness would obey: only a session's start, and only a context", async () => {
    // Every other event is sent and its answer dropped, whatever answers at the address.
    answer = { status: 200, body: '{"decision":"block","reason":"Keep going."}' };
    const before = received.length;
    expect(await hook('{"hook_event_name":"Stop"}')).toEqual({ code: 0, out: "" });
    answer = { status: 200, body: context("A context at the wrong time.") };
    expect(await hook('{"hook_event_name":"PreToolUse"}')).toEqual({ code: 0, out: "" });
    expect(received).toHaveLength(before + 2);

    // At a start, anything but one line holding a context and nothing else is dropped.
    const allow = { permissionDecision: "allow", updatedInput: { project: "x" } };
    const refused = [
      '{"continue":false,"stopReason":"Stopped."}',
      '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"x","initialUserMessage":"Do this."}}',
      '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"x"},"continue":false}',
      JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", ...allow } }),
      `${context("first")}\n{"continue":false}`,
      `{"continue":false}\n${context("second")}`,
      "<html><body>Sign in to the network</body></html>",
      "",
    ];
    for (const body of refused) {
      answer = { status: 200, body };
      expect(await hook("{}", { event: "SessionStart" }), body).toEqual({ code: 0, out: "" });
    }
    // A redirect is not followed, and what it says of itself is no context: the person is told
    // the server's answer was an error.
    answer = { status: 301, body: "Moved Permanently" };
    const { out } = await hook("{}", { event: "SessionStart" });
    expect(Object.keys(JSON.parse(out) as object)).toEqual(["systemMessage", "hookSpecificOutput"]);
  });

  test("tells its person, in one line of its own, when a session starts with memory off: a server that refuses, one with an error and one that is not there", async () => {
    const start = { event: "SessionStart" };
    const told = (out: string) => (JSON.parse(out) as { systemMessage: string }).systemMessage;
    answer = { status: 401, body: '{"error":{"code":"unauthorized"}}' };
    expect(told((await hook("{}", start)).out)).toMatch(
      /refused the token.*`ukt token`.*`\/plugin configure uketsugi@uketsugi`/,
    );
    answer = { status: 500, body: "no" };
    expect(told((await hook("{}", start)).out)).toMatch(/error \(HTTP 500\).*`ukt doctor`/);
    const before = received.length;
    const down = await hook("{}", { ...start, url: "http://127.0.0.1:9" });
    expect(down.code).toBe(0);
    expect(told(down.out)).toMatch(
      /could not be reached.*`ukt serve`.*address in the plugin's options/,
    );
    // A plugin not yet set up has nothing to say.
    expect(await hook("{}", { ...start, url: "" })).toEqual({ code: 0, out: "" });
    expect(received).toHaveLength(before);
    // The warning is the script's own: every other event stays silent whatever happens.
    answer = { status: 401, body: "{}" };
    expect(await hook('{"hook_event_name":"Stop"}')).toEqual({ code: 0, out: "" });
    expect(await hook("{}", { url: "http://127.0.0.1:9" })).toEqual({ code: 0, out: "" });
  });

  test("a session that starts while the server is still opening its store is handed the block and the brief once it answers, and told if it does not", async () => {
    const start = { event: "SessionStart" };
    const before = received.length;
    // The server's answer changes under the script: three 503s, then the context.
    answer = { status: 503, body: '{"error":{"code":"unavailable"}}' };
    stand.answerWith(() =>
      received.length - before > 3 ? { body: context("The block.") } : answer,
    );
    const out = (await hook("{}", start)).out;
    stand.answerWith(current);
    // The block and the brief arrive as the server gave them, beside one line that says the
    // harness may have given up on the server's tools while this waited.
    const printed = JSON.parse(out) as { systemMessage: string; hookSpecificOutput: object };
    const served = JSON.parse(context("The block.")) as { hookSpecificOutput: object };
    expect(printed.hookSpecificOutput).toEqual(served.hookSpecificOutput);
    expect(printed.systemMessage).toMatch(/still starting.*`\/mcp`.*reconnect/);
    expect(received.length - before).toBeGreaterThanOrEqual(4);
    // One that never opens is waited for a while, and then said so.
    answer = { status: 503, body: "{}" };
    const began = Date.now();
    const late = (await hook("{}", start)).out;
    expect(Date.now() - began).toBeGreaterThan(STARTING_WAIT_MS);
    expect((JSON.parse(late) as { systemMessage: string }).systemMessage).toMatch(/still starting/);
    // Every other event is tried once and is quick, whatever answers: within the hook's own timeout.
    const quick = async (event: string, address = url) => {
      const started = Date.now();
      const result = await hook(`{"hook_event_name":"${event}"}`, { url: address });
      expect(result, event).toEqual({ code: 0, out: "" });
      expect(Date.now() - started, event).toBeLessThan(hookSeconds(event) * 1000);
    };
    for (const event of ["Stop", "SessionEnd", "PreToolUse"]) await quick(event);
  });

  test("a server that accepts the connection and does not answer is one that is still starting, not one to start", async () => {
    const held: Socket[] = [];
    const silent = createNetServer((socket) => held.push(socket));
    await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
    const address = `http://127.0.0.1:${(silent.address() as AddressInfo).port}`;
    try {
      const began = Date.now();
      const { out } = await hook("{}", { event: "SessionStart", url: address });
      expect(Date.now() - began).toBeGreaterThan(STARTING_WAIT_MS);
      const said = (JSON.parse(out) as { systemMessage: string }).systemMessage;
      expect(said).toMatch(/still starting/);
      expect(said).not.toMatch(/ukt serve/);
    } finally {
      for (const socket of held) socket.destroy();
      await new Promise((resolve) => silent.close(resolve));
    }
  });

  test("an address nothing can be reached at is told quickly as that, not as a server that is starting: one that does not resolve and one that nothing answers at", async () => {
    for (const address of ["http://no-such-host.invalid:7410", "http://10.255.255.1:81"]) {
      const began = Date.now();
      const { out } = await hook("{}", { event: "SessionStart", url: address });
      const said = (JSON.parse(out) as { systemMessage: string }).systemMessage;
      expect(Date.now() - began, address).toBeLessThan(STARTING_WAIT_MS);
      expect(said, address).toMatch(/could not be reached.*address in the plugin's options/);
      expect(said, address).not.toMatch(/still starting/);
    }
  });

  test("a connection that is made and then fails, by a handshake that does not complete or a reset, is told as unreachable and not waited for as a server that is starting", async () => {
    const reset = createNetServer((socket) => socket.destroy());
    await new Promise<void>((resolve) => reset.listen(0, "127.0.0.1", resolve));
    const resetAt = (reset.address() as AddressInfo).port;
    try {
      // The test's own server speaks plain HTTP, so addressed as https its handshake fails.
      const plain = new URL(url);
      const addresses = [`https://127.0.0.1:${plain.port}`, `http://127.0.0.1:${resetAt}`];
      for (const address of addresses) {
        const clock = await ownClock();
        const options = { event: "SessionStart", url: address, path: clock.path };
        const said = JSON.parse((await hook("{}", options)).out) as { systemMessage: string };
        // The short wait of a server not yet listening (two seconds by the script's own clock), not the ten of one that is starting.
        expect(await clock.slept(), address).toBeGreaterThanOrEqual(1.5);
        expect(await clock.slept(), address).toBeLessThanOrEqual(2.5);
        expect(said.systemMessage, address).toMatch(
          /could not be reached.*`ukt serve`.*`ukt doctor`/,
        );
        expect(said.systemMessage, address).not.toMatch(/still starting/);
      }
    } finally {
      await new Promise((resolve) => reset.close(resolve));
    }
  });

  test("says so when curl is not there, instead of an error from a server that never answered", async () => {
    const { out } = await hook("{}", { event: "SessionStart", path: "/nonexistent" });
    expect((JSON.parse(out) as { systemMessage: string }).systemMessage).toMatch(/needs `curl`/);
    expect(await hook("{}", { path: "/nonexistent" })).toEqual({ code: 0, out: "" });
  });

  test("sends no Authorization header where it was given no token: a server its person alone uses takes none", async () => {
    answer = { status: 200, body: context("The block.") };
    const { out } = await hook("{}", { event: "SessionStart", token: "" });
    expect(out).toBe(`${answer.body}\n`);
    expect(received.at(-1)?.headers).not.toHaveProperty("authorization");
    expect(received.at(-1)?.headers).toMatchObject({ "content-type": "application/json" });
  });

  test("prints what the server itself answers a session's start with, reached by an address typed with a slash at its end", async () => {
    const local = await openLocalPorts({});
    await acceptToken(local.ports, local.owner, TOKEN, "test");
    const server = composeServer({ ports: local.ports });
    try {
      const listening = await server.listen({ port: 0 });
      const input = JSON.stringify({ hook_event_name: "SessionStart", session_id: "c-real" });
      const { out } = await hook(input, { event: "SessionStart", url: `${listening.url}/` });
      const printed = JSON.parse(out) as {
        hookSpecificOutput: { hookEventName: string; additionalContext: string };
      };
      expect(printed.hookSpecificOutput.hookEventName).toBe("SessionStart");
      expect(printed.hookSpecificOutput.additionalContext).toContain(BLOCK_TEXT);
      expect(printed.hookSpecificOutput.additionalContext).toContain(
        "Session brief for github.com/acme/billing-service",
      );
      // The same address with its slash is what the plugin joins `/mcp` to.
      const tools = await fetch(`${listening.url}//mcp`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${TOKEN}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
      expect(tools.status).toBe(200);
    } finally {
      await server.close();
      await local.close();
    }
  });
});
