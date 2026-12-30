/** What an edition has to say to a person: under the answer by the plugin's hook, else on the session's first answer, and to nobody who is not there. */
import { acceptToken, ToolFailure } from "@uketsugi/core";
import { connectMcp } from "@uketsugi/testkit";
import { afterEach, expect, test } from "vitest";
import { composeServer, openLocalPorts, type Edition, type Listener } from "../src/index.ts";
import { CLAUDE_CODE_TELLING } from "../src/telling.ts";

const TOKEN = "ukt_test_token_for_the_telling";
const PROJECT = "github.com/acme/billing-service";
// As Claude Code 2.1.358 sent them (handoff: customer-messages/evidence/hook-user-agent.txt).
const TERMINAL = "claude-code/2.1.358 (cli)";
const PRINT = "claude-code/2.1.358 (sdk-cli)";
const closing: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close();
});

/** A server whose edition always has something to say to an attended session, after `takes` ms. */
async function served(takes = 0, edition: Partial<Edition> = {}) {
  const local = await openLocalPorts({});
  closing.push(() => local.close());
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  const asked: { attended: boolean; gone: boolean }[] = [];
  const tell = async (_caller: unknown, { attended, gone }: Listener) => {
    await new Promise((done) => setTimeout(done, takes));
    asked.push({ attended, gone: gone() });
    return attended && !gone() ? { you: "To you.", they: "To them." } : null;
  };
  const server = composeServer({
    ports: local.ports,
    edition: {
      name: "telling",
      refusals: undefined as never,
      messages: { shown: () => Promise.resolve([]), tell },
      ...edition,
    },
  });
  closing.push(() => server.close());
  const { url } = await server.listen({ port: 0 });
  const client = async (
    userAgent: string,
    protocol: "2025-11-25" | "2026-07-28" = "2025-11-25",
    name = "claude-code",
  ) => {
    const made = await connectMcp({
      url: `${url}/mcp`,
      token: TOKEN,
      client: { name, version: "2.1.358" },
      userAgent,
      protocol,
    });
    closing.push(() => made.close());
    return made;
  };
  return { asked, client, url };
}
const STOP = { hook_event_name: "Stop", session_id: "one", last_assistant_message: "Done." };
const SEARCH = { project: PROJECT, query: "retry" };

test.each([
  ["a terminal", TERMINAL, true],
  ["claude -p", PRINT, false],
  ["a text that has changed", "claude-code/9.0.0 (terminal)", true],
  ["no text of the kind", "node", true],
])("the hook's reply, to %s", async (_name, userAgent, told) => {
  const { client } = await served();
  const answer: unknown = JSON.parse((await (await client(userAgent)).callTool("hook", STOP)).text);
  expect(answer).toEqual(told ? { systemMessage: "To you." } : {});
});

test("a hook that is turned away for a limit still tells", async () => {
  const over = () =>
    new ToolFailure("unavailable", { what: "Too many.", meaning: "Slow down.", next: "Wait." });
  const { client } = await served(0, {
    metering: {
      before: () => Promise.resolve(null),
      after: () => Promise.resolve(),
      held: () => Promise.resolve(over()),
    },
  });
  const answer: unknown = JSON.parse((await (await client(TERMINAL)).callTool("hook", STOP)).text);
  expect(answer).toEqual({ systemMessage: "To you." });
});

test("the first answer carries it where no hook of ours speaks for the session, and only the first", async () => {
  const { client } = await served();
  const agent = await client(TERMINAL);
  const first = await agent.callTool("search_facts", SEARCH);
  expect(first.structuredContent).toMatchObject({ service_notice: "To them." });
  expect(first.text).toContain("To them.");
  expect((await agent.callTool("search_facts", SEARCH)).text).not.toContain("To them.");
});

test("a session whose hook has spoken gets it from the hook alone", async () => {
  const { client } = await served();
  const agent = await client(TERMINAL);
  const event = { hook_event_name: "PreToolUse", session_id: "one", tool_use_id: "toolu_1" };
  await agent.callTool("hook", event);
  const first = await agent.callTool("search_facts", SEARCH, {
    "claudecode/toolUseId": "toolu_1",
  });
  expect(first.structuredContent).toHaveProperty("brief");
  expect(first.text).not.toContain("To them.");
});

test("a harness that has hung up is seen to have gone, and is told the next time", async () => {
  const { asked, client } = await served(600);
  const agent = await client(TERMINAL, "2026-07-28");
  await expect(agent.callTool("hook", STOP, undefined, 200)).rejects.toThrow();
  await expect.poll(() => asked).toEqual([{ attended: true, gone: true }]);
  expect((await agent.callTool("hook", STOP)).text).toContain("To you.");
});

test("a hook's reply that is over four seconds late tells nothing: the older protocol's client gives up without hanging up", async () => {
  const { asked, client } = await served(4200);
  const agent = await client(TERMINAL);
  expect(JSON.parse((await agent.callTool("hook", STOP)).text)).toEqual({});
  await expect.poll(() => asked).toEqual([{ attended: true, gone: true }]);
});

test.each([
  ["Claude Code, address only", "claude-code", TERMINAL],
  ["Antigravity", "antigravity", "antigravity/1.5.11"],
  ["Codex", "codex", "codex_cli_rs/0.172.0"],
  ["a Claude app, by a custom connector", "claude-ai", "Claude-User"],
])("%s is told on the session's first answer, to the agent", async (_name, name, userAgent) => {
  const { client } = await served();
  const agent = await client(userAgent, "2025-11-25", name);
  const first = await agent.callTool("search_facts", SEARCH);
  expect(first.structuredContent).toMatchObject({ service_notice: "To them." });
  expect(first.text.endsWith("\n\nTo them.")).toBe(true);
});

test("the first answer of a script that nobody watches says nothing and uses nothing up", async () => {
  const { asked, client } = await served();
  const print = await client(PRINT);
  const first = await print.callTool("search_facts", SEARCH);
  expect(first.structuredContent).not.toHaveProperty("service_notice");
  expect(first.text).not.toContain("To them.");
  expect(asked).toEqual([{ attended: false, gone: false }]);
});

test("the first answer is the same to the byte where there is nothing to say, and always on an edition with no messages", async () => {
  const seen: string[] = [];
  for (const messages of [undefined, { tell: () => Promise.resolve(null) }]) {
    const { client } = await served(0, { messages: messages as Edition["messages"] });
    const first = await (await client(TERMINAL)).callTool("search_facts", SEARCH);
    // The session's id is made fresh by each server: it is not what is compared.
    seen.push(
      JSON.stringify([
        first.text.replace(/session: \S+/g, ""),
        Object.keys(first.structuredContent ?? {}),
      ]),
    );
  }
  expect(seen[1]).toBe(seen[0]);
  expect(seen[0]).toContain("brief");
});

test("a message that cannot be read leaves the session as it was", async () => {
  const broken = {
    shown: () => Promise.resolve([]),
    tell: () => Promise.reject(new Error("the database is away")),
  };
  const { client } = await served(0, { messages: broken });
  const agent = await client(TERMINAL);
  const first = await agent.callTool("search_facts", SEARCH);
  expect(first.isError).toBe(false);
  expect(first.structuredContent).toHaveProperty("brief");
  expect(first.structuredContent).not.toHaveProperty("service_notice");
  expect(JSON.parse((await agent.callTool("hook", STOP)).text)).toEqual({});
});

test("the plugin's timeout and the server's wait for a hook are one number", () => {
  expect(CLAUDE_CODE_TELLING.hookWaitsSeconds).toBe(5);
});

test("a slow read does not hold a session's first answer or use its brief up: the notice goes with a later one", async () => {
  let asks = 0;
  const marked: string[] = [];
  const tell = async (_caller: unknown, { gone }: Listener) => {
    asks += 1;
    await new Promise((done) => setTimeout(done, asks === 1 ? 3000 : 0));
    if (gone()) return null;
    marked.push("told");
    return { you: "To you.", they: "To them." };
  };
  const { client } = await served(0, {
    messages: { shown: () => Promise.resolve([]), tell },
  });
  const slow = await client(TERMINAL);
  const began = performance.now();
  const first = await slow.callTool("search_facts", SEARCH);
  expect(performance.now() - began).toBeLessThan(2000);
  expect(first.structuredContent).toHaveProperty("brief");
  expect(first.structuredContent).not.toHaveProperty("service_notice");
  // The read that finished too late said nothing and marked nothing.
  await new Promise((done) => setTimeout(done, 3200));
  expect(marked).toEqual([]);
  // Another project is another session, which has its own brief.
  const other = { project: "github.com/acme/other-service", query: "retry" };
  const next = await (await client(TERMINAL)).callTool("search_facts", other);
  expect(next.structuredContent).toMatchObject({ service_notice: "To them." });
  expect(marked).toEqual(["told"]);
});

test("a call is heard by the hook only where that hook is one that tells: a token plugin's is not", async () => {
  const { client, url } = await served();
  const agent = await client(TERMINAL);
  const event = { hook_event_name: "PreToolUse", session_id: "one", tool_use_id: "toolu_9" };
  const sent = await fetch(`${url}/api/hooks/claude-code`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(event),
  });
  expect(sent.status).toBe(200);
  const first = await agent.callTool("search_facts", SEARCH, { "claudecode/toolUseId": "toolu_9" });
  expect(first.structuredContent).toMatchObject({ service_notice: "To them." });
});
