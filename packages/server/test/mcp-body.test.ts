/** What `/mcp` is sent is counted for what it is: a body above the most a road reads is refused, and a list of calls is not one request. */
import { TOOLS, type ToolDefinition } from "@uketsugi/contracts";
import { request as httpRequest } from "node:http";
import { connectMcp } from "@uketsugi/testkit";
import { acceptToken } from "@uketsugi/core";
import { afterEach, expect, test } from "vitest";
import { composeServer, openLocalPorts, type MeteredRequest, type Metering } from "../src/index.ts";
import { MAX_BODY_BYTES } from "../src/body-read.ts";

const TOKEN = "ukt_test_token_for_the_body";
const closing: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close();
});

async function served() {
  const requests: MeteredRequest[] = [];
  const calls: string[] = [];
  const metering: Metering = {
    before: (_caller, call) => {
      calls.push(call.tool);
      return Promise.resolve(null);
    },
    after: () => Promise.resolve(),
    request: (_caller, request) => {
      requests.push(request);
      return Promise.resolve(null);
    },
  };
  const local = await openLocalPorts({});
  closing.push(() => local.close());
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  const server = composeServer({
    ports: local.ports,
    edition: { name: "body", refusals: undefined as never, metering },
  });
  closing.push(() => server.close());
  const { url } = await server.listen({ port: 0 });
  /** The server answers before it has read what is too large, so a connection is not used again. */
  const post = (path: string, body: string, extra: Record<string, string> = {}) =>
    fetch(`${url}${path}`, {
      method: "POST",
      body,
      headers: {
        authorization: `Bearer ${TOKEN}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        connection: "close",
        ...extra,
      },
    });
  return { post, requests, calls, url };
}

const call = (id: number, name: string, args: object) => ({
  jsonrpc: "2.0",
  id,
  method: "tools/call",
  params: { name, arguments: args },
});
const search = (id: number) =>
  call(id, "search_facts", { project: "github.com/acme/api", query: "retry" });
const BIG = "x".repeat(300_000);

test("a body above the limit is refused with a 413 that names it, and is not counted as less than it is", async () => {
  const { post, requests, calls } = await served();
  const refused = await post("/mcp", JSON.stringify(call(1, "search_facts", { query: BIG })));
  expect(refused.status).toBe(413);
  const said = JSON.stringify(await refused.json());
  expect(said).toContain(String(MAX_BODY_BYTES));
  expect(requests).toEqual([]);
  expect(calls).toEqual([]);
});

test("the same limit on /api is told in the same words", async () => {
  const { post } = await served();
  const hook = { hook_event_name: "Stop", session_id: "s1", last_assistant_message: BIG };
  const refused = await post("/api/hooks/claude-code", JSON.stringify(hook));
  expect(refused.status).toBe(413);
  expect(JSON.stringify(await refused.json())).toContain(String(MAX_BODY_BYTES));
});

test("a body sent with no length is cut off at the limit as well", async () => {
  const { url, calls } = await served();
  const { port } = new URL(url);
  const status = await new Promise<number>((resolve, reject) => {
    const request = httpRequest(
      {
        port,
        host: "127.0.0.1",
        path: "/mcp",
        method: "POST",
        headers: {
          authorization: `Bearer ${TOKEN}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "transfer-encoding": "chunked",
        },
      },
      (response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
        request.destroy();
      },
    );
    request.on("error", (error) => (request.destroyed ? undefined : reject(error)));
    request.write(`{"jsonrpc":"2.0","id":1,"method":"ping","params":{"pad":"${BIG}"}}`);
    request.end();
  });
  expect(status).toBe(413);
  expect(calls).toEqual([]);
});

test("a hook too large, as the SDK's client writes it (the id after the arguments), is answered as a hook turned away is: nothing, and no error", async () => {
  const { url } = await served();
  const agent = await connectMcp({
    url: `${url}/mcp`,
    token: TOKEN,
    client: { name: "claude-code", version: "2.1.358" },
  });
  closing.push(() => agent.close());
  const hook = { hook_event_name: "Stop", session_id: "s1", last_assistant_message: BIG };
  const answered = await agent.callTool("hook", hook);
  expect(answered.isError).toBe(false);
  expect(answered.text).toBe("{}");
});

test("a hook longer than is read through is refused with the limit named", async () => {
  const { post } = await served();
  const huge = call(9, "hook", {
    hook_event_name: "Stop",
    last_assistant_message: "x".repeat(MAX_BODY_BYTES * 5),
  });
  expect((await post("/mcp", JSON.stringify(huge))).status).toBe(413);
});

test("a hook at the largest size is read and answered as before", async () => {
  const { post, requests } = await served();
  const message = "x".repeat(MAX_BODY_BYTES - 1024);
  const hook = call(8, "hook", {
    hook_event_name: "Stop",
    session_id: "s1",
    last_assistant_message: message,
  });
  const answered = await post("/mcp", JSON.stringify(hook));
  expect(answered.status).toBe(200);
  expect(requests.map((request) => request.road)).toEqual(["hook"]);
});

test("a list of calls is refused in JSON-RPC's own error, and none of its calls is run", async () => {
  const { post, calls, requests } = await served();
  const refused = await post("/mcp", JSON.stringify([search(1), search(2), search(3)]));
  expect(refused.status).toBe(400);
  const error = (await refused.json()) as { jsonrpc: string; id: null; error: { code: number } };
  expect(error).toMatchObject({ jsonrpc: "2.0", id: null, error: { code: -32600 } });
  expect(calls).toEqual([]);
  expect(requests).toEqual([]);
});

test("one call of ordinary size is counted once and run", async () => {
  const { post, calls, requests } = await served();
  const answered = await post("/mcp", JSON.stringify(search(1)));
  expect(answered.status).toBe(200);
  expect(calls).toEqual(["search_facts"]);
  expect(requests.map((request) => request.road)).toEqual(["mcp"]);
});

test("the largest call the contract allows, as a client writes it, is under the limit", () => {
  // Every string at its longest, each character written as a six-byte escape (a control
  // character: the worst a JSON writer does to a character), in the tool with the most.
  const lengths = (schema: unknown): number => {
    if (typeof schema !== "object" || schema === null) return 0;
    const own = (schema as { maxLength?: number }).maxLength ?? 0;
    return own + Object.values(schema).reduce<number>((sum, part) => sum + lengths(part), 0);
  };
  const largest = Math.max(...TOOLS.map((tool: ToolDefinition) => lengths(tool.inputSchema)));
  expect(largest).toBeGreaterThan(20_000);
  expect(largest * 6 + 1024).toBeLessThan(MAX_BODY_BYTES);
});

test("a chunked body of exactly the limit is answered, not held", async () => {
  const { url } = await served();
  const { port } = new URL(url);
  const status = await new Promise<number>((resolve, reject) => {
    const request = httpRequest(
      {
        port,
        host: "127.0.0.1",
        path: "/api/hooks/claude-code",
        method: "POST",
        headers: {
          authorization: `Bearer ${TOKEN}`,
          "content-type": "application/json",
          "transfer-encoding": "chunked",
          connection: "close",
        },
      },
      (response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      },
    );
    request.on("error", reject);
    const head = '{"hook_event_name":"Stop","session_id":"s1","last_assistant_message":"';
    const tail = '"}';
    request.end(head + "x".repeat(MAX_BODY_BYTES - head.length - tail.length) + tail);
  });
  expect(status).toBe(200);
}, 8000);
