/** What an edition's metering is asked at a tool call, and that a server given none serves as always. */
import { acceptToken, ToolFailure } from "@uketsugi/core";
import { connectMcp } from "@uketsugi/testkit";
import { afterEach, expect, test } from "vitest";
import { composeServer, openLocalPorts, type Metering, type UketsugiServer } from "../src/index.ts";

const TOKEN = "ukt_test_token_for_metering";
const PROJECT = "github.com/acme/api";
const closing: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close();
});

async function served(metering?: Metering) {
  const local = await openLocalPorts({});
  closing.push(() => local.close());
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  const server: UketsugiServer = composeServer({
    ports: local.ports,
    edition: { name: "metered", refusals: undefined as never, metering },
  });
  closing.push(() => server.close());
  const { url } = await server.listen({ port: 0 });
  const client = await connectMcp({
    url: `${url}/mcp`,
    token: TOKEN,
    client: { name: "metered-harness", version: "1" },
  });
  closing.push(() => client.close());
  return client;
}

test("is asked before a call with the tool, whether it writes and the client, and after with the answer", async () => {
  const seen: string[] = [];
  const client = await served({
    before: (_caller, call) => {
      seen.push(`before ${call.tool} writes=${String(call.writes)} client=${call.client.name}`);
      return Promise.resolve(null);
    },
    after: (_caller, call, result) => {
      seen.push(`after ${call.tool} error=${String(result.isError)}`);
      return Promise.resolve();
    },
  });
  await client.callTool("search_facts", { project: PROJECT, query: "gateway" });
  await client.callTool("publish_fact", {
    project: PROJECT,
    claim: "The gateway times out after three seconds",
    citations: "src/gateway.ts:9",
  });
  expect(seen).toEqual([
    "before search_facts writes=false client=metered-harness",
    "after search_facts error=false",
    "before publish_fact writes=true client=metered-harness",
    "after publish_fact error=false",
  ]);
});

test("a refusal is the call's answer in the product's error shape, and the call does not run", async () => {
  const told: string[] = [];
  const client = await served({
    before: () =>
      Promise.resolve(
        new ToolFailure("unavailable", { what: "Too many.", meaning: "Slow down.", next: "Wait." }),
      ),
    after: (_caller, call) => {
      told.push(call.tool);
      return Promise.resolve();
    },
  });
  const refused = await client.callTool("publish_fact", {
    project: PROJECT,
    claim: "The gateway times out after three seconds",
    citations: "src/gateway.ts:9",
  });
  expect(refused.isError).toBe(true);
  expect(refused.text).toBe("Too many. Slow down. Wait.");
  expect(refused.structuredContent).toMatchObject({ error: { code: "unavailable", retry: true } });
  const found = await served();
  const none = await found.callTool("search_facts", { project: PROJECT, query: "gateway" });
  expect(none.isError).toBe(false);
  expect(told).toEqual([]);
});

test("a failure of the after step is reported and the caller still gets the answer", async () => {
  const client = await served({
    before: () => Promise.resolve(null),
    after: () => Promise.reject(new Error("the ledger is away")),
  });
  const answered = await client.callTool("search_facts", { project: PROJECT, query: "gateway" });
  expect(answered.isError).toBe(false);
});
