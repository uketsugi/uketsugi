/** What an edition that counts requests is asked, on every road, and what a person is answered when it refuses. */
import { acceptToken, ToolFailure } from "@uketsugi/core";
import { connectMcp } from "@uketsugi/testkit";
import { BLOCK_TEXT } from "@uketsugi/contracts";
import { afterEach, expect, test } from "vitest";
import {
  composeServer,
  openLocalPorts,
  type MeteredRequest,
  type Metering,
  type UketsugiServer,
} from "../src/index.ts";

const TOKEN = "ukt_test_token_for_counting";
const closing: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close();
});

const NO_CALLS: Pick<Metering, "before" | "after"> = {
  before: () => Promise.resolve(null),
  after: () => Promise.resolve(),
};

async function served(metering: Metering | undefined) {
  const local = await openLocalPorts({});
  closing.push(() => local.close());
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  const server: UketsugiServer = composeServer({
    ports: local.ports,
    edition: { name: "counted", refusals: undefined as never, metering },
  });
  closing.push(() => server.close());
  const { url } = await server.listen({ port: 0 });
  const send = (path: string, init: RequestInit = {}) =>
    fetch(`${url}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${TOKEN}`,
        "content-type": "application/json",
        ...(init.headers as Record<string, string> | undefined),
      },
    });
  return { send, url };
}

const hook = (event: string) => ({
  method: "POST",
  body: JSON.stringify({ hook_event_name: event, session_id: "s1" }),
});

const SLOW_DOWN = new ToolFailure("unavailable", {
  what: "Too many requests.",
  meaning: "Nothing was done.",
  next: "Wait a moment.",
});

test("every road is asked once, with what it is, before its work", async () => {
  const seen: MeteredRequest[] = [];
  const { send } = await served({
    ...NO_CALLS,
    request: (_caller, request) => {
      seen.push(request);
      return Promise.resolve(null);
    },
  });
  await send("/api/projects");
  await send("/api/export?project=github.com/acme/api");
  await send("/api/hooks/claude-code", hook("PreToolUse"));
  await send("/mcp", { method: "POST", body: "{}" });
  expect(seen.map((request) => request.road)).toEqual(["api", "export", "hook", "mcp"]);
  expect(seen[0]?.bytes).toBe(0);
  expect(seen[2]?.bytes).toBeGreaterThan(0);
});

test("a refused request is a 429 in the error shape, and its work is not done", async () => {
  const { send } = await served({
    ...NO_CALLS,
    request: () => Promise.resolve({ failure: SLOW_DOWN, seconds: 7 }),
  });
  const refused = await send("/api/projects");
  expect(refused.status).toBe(429);
  expect(await refused.json()).toMatchObject({ error: { what: "Too many requests." } });
  expect((await send("/mcp", { method: "POST", body: "{}" })).status).toBe(429);
});

test("a refused hook is no error: a session that starts is told why, any other hook is answered with nothing", async () => {
  const { send } = await served({
    ...NO_CALLS,
    request: () => Promise.resolve({ failure: SLOW_DOWN, seconds: 7 }),
  });
  const started = await send("/api/hooks/claude-code", hook("SessionStart"));
  expect(started.status).toBe(200);
  const said = (await started.json()) as { hookSpecificOutput: { additionalContext: string } };
  expect(said.hookSpecificOutput.additionalContext).toContain(BLOCK_TEXT);
  expect(said.hookSpecificOutput.additionalContext).toContain("Too many requests.");
  const stopped = await send("/api/hooks/claude-code", hook("Stop"));
  expect(stopped.status).toBe(200);
  expect(await stopped.json()).toEqual({});
});

test("a person who may not hold another session is turned away the same way, asked with the event", async () => {
  const asked: string[] = [];
  const { send } = await served({
    ...NO_CALLS,
    held: (_caller, event) => {
      asked.push(event);
      return Promise.resolve(SLOW_DOWN);
    },
  });
  const started = await send("/api/hooks/claude-code", hook("SessionStart"));
  expect(await started.text()).toContain("Too many requests.");
  expect(asked).toEqual(["SessionStart"]);
});

test("an edition with no count, and the open one, serve every request as always", async () => {
  for (const metering of [undefined, NO_CALLS]) {
    const { send } = await served(metering);
    expect((await send("/api/projects")).status).toBe(200);
    const started = await send("/api/hooks/claude-code", hook("SessionStart"));
    expect(started.status).toBe(200);
  }
});

test("what a request costs by what it sends: nothing for no body, what is read for a body that does not say its length, and an export's road for both exports", async () => {
  const seen: MeteredRequest[] = [];
  const { send, url } = await served({
    ...NO_CALLS,
    request: (_caller, request) => {
      seen.push(request);
      return Promise.resolve(null);
    },
  });
  await send("/mcp", { method: "DELETE" });
  await send("/api/export/mine");
  await send("/api/export?project=github.com/acme/api");
  // A body sent in pieces, with no length: counted as it is read.
  const piece = new Uint8Array(3000);
  const chunked = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(piece);
      controller.enqueue(piece);
      controller.close();
    },
  });
  await fetch(`${url}/api/hooks/claude-code`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: chunked,
    duplex: "half",
  });
  expect(seen.map((request) => [request.road, request.bytes])).toEqual([
    ["mcp", 0],
    ["export", 0],
    ["export", 0],
    ["hook", 6000],
  ]);
});

test("a refused tool call is the call's own error result, anything else of /mcp a 429 that says when to come again", async () => {
  const refusal = { failure: SLOW_DOWN, seconds: 7 };
  const { send, url } = await served({ ...NO_CALLS, request: () => Promise.resolve(refusal) });
  const call = await send("/mcp", {
    method: "POST",
    headers: { accept: "application/json, text/event-stream" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "search_facts", arguments: {} },
    }),
  });
  expect(call.status).toBe(200);
  const answered = (await call.json()) as {
    id: number;
    result: { isError: boolean; content: { text: string }[] };
  };
  expect(answered.id).toBe(5);
  expect(answered.result.isError).toBe(true);
  expect(answered.result.content[0]?.text).toContain("Too many requests.");
  const handshake = await fetch(`${url}/mcp`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
  });
  expect(handshake.status).toBe(429);
  expect(handshake.headers.get("retry-after")).toBe("7");
});

test.each(["2026-07-28", "2025-11-25"] as const)(
  "a refused tool call is an answer the MCP SDK's own client reads, on the %s revision",
  async (protocol) => {
    let refusing = false;
    const { url } = await served({
      ...NO_CALLS,
      request: () => Promise.resolve(refusing ? { failure: SLOW_DOWN, seconds: 7 } : null),
    });
    const agent = await connectMcp({ url: `${url}/mcp`, token: TOKEN, protocol });
    closing.push(() => agent.close());
    refusing = true;
    const refused = await agent.callTool("search_facts", {});
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("Too many requests.");
  },
);

/** What a test sends as a conversation's last word, and the notes that were kept. */
async function closingNotes(extra: Partial<Metering>): Promise<string[]> {
  const refusal = { failure: SLOW_DOWN, seconds: 7 };
  const { send } = await served({
    ...NO_CALLS,
    request: (_caller, request) => Promise.resolve(request.road === "hook" ? refusal : null),
    ...extra,
  });
  const stop = (text: string) => ({
    method: "POST",
    headers: { "x-uketsugi-origin": "https://github.com/acme/api.git" },
    body: JSON.stringify({
      hook_event_name: "Stop",
      session_id: "closing",
      last_assistant_message: text,
    }),
  });
  await send("/api/hooks/claude-code", stop("the retry budget is three, set in gateway.ts"));
  await send("/api/hooks/claude-code", stop(`a long final message ${"x".repeat(20_000)}`));
  const activity = (await (await send("/api/activity?days=30")).json()) as {
    recent: { note: { text: string } | null }[];
  };
  return activity.recent.map((session) => session.note?.text ?? "").filter((text) => text !== "");
}

test("a closing note of a few KiB is taken although the rate turns hooks away, and a large one is not", async () => {
  expect(await closingNotes({})).toEqual(["the retry budget is three, set in gateway.ts"]);
});

test("an edition that has an allowance for closing notes is asked, and its refusal turns the note away", async () => {
  const asked: number[] = [];
  const spent = await closingNotes({
    closing: () => {
      asked.push(1);
      return Promise.resolve(SLOW_DOWN);
    },
  });
  expect(spent).toEqual([]);
  expect(asked.length).toBe(1);
  expect(await closingNotes({ closing: () => Promise.resolve(null) })).toEqual([
    "the retry budget is three, set in gateway.ts",
  ]);
});
