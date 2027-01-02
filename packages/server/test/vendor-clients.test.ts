/**
 * What the server knows of a harness without its plugin: its client's name leads to its row,
 * a Codex call belongs to the conversation named by its `threadId`, and a hook of Codex's, sent as a
 * call of the tool `hook`, is filed under Codex and lands on the session that conversation's calls opened.
 */
import { acceptToken } from "@uketsugi/core";
import { closedAfterEach, connectMcp, type McpTestClient } from "@uketsugi/testkit";
import { describe, expect, test } from "vitest";
import { composeServer, openLocalPorts } from "../src/index.ts";
import { harnessOfClient, instructionFileOf, toolUseOf } from "../src/connect.ts";

const TOKEN = "ukt_test_token_for_vendor_clients";
const PROJECT = "github.com/acme/billing-service";
const CODEX = { name: "codex-mcp-client", version: "0.172.0" };
const closing = closedAfterEach();

describe("a client's name leads to its row", () => {
  test.each([
    ["claude-code", "claude-code"],
    ["antigravity-client", "antigravity"],
    ["codex-mcp-client", "codex"],
    ["grok-shell-uketsugi", "grok"],
    ["grok-shell-memory", "grok"],
  ])("%s is the row %s", (client, id) => {
    expect(harnessOfClient(client)?.id).toBe(id);
  });

  test("a client nobody knows has no row, and what looks a row up behaves as before", () => {
    for (const name of ["unknown", "codex", "grok", "grok-shell", "my-grok-shell-x", ""]) {
      expect(harnessOfClient(name), name).toBeUndefined();
      expect(instructionFileOf(name), name).toBeNull();
      expect(toolUseOf(name, {}), name).toBeUndefined();
    }
  });

  test("what looks a harness up by its client's name finds Codex's and Grok's rows", () => {
    expect(instructionFileOf("codex-mcp-client")).toBe("~/.codex/AGENTS.md");
    expect(instructionFileOf("grok-shell-uketsugi")).toBe("~/.grok/rules/uketsugi.md");
  });
});

async function served() {
  const local = await openLocalPorts({});
  closing.push(() => local.close());
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  const server = composeServer({
    ports: local.ports,
    edition: { name: "signing-in", refusals: undefined as never },
  });
  closing.push(() => server.close());
  const { url } = await server.listen({ port: 0 });
  const agent = async (client = CODEX): Promise<McpTestClient> => {
    const connected = await connectMcp({ url: `${url}/mcp`, token: TOKEN, client });
    closing.push(() => connected.close());
    return connected;
  };
  const sessions = async () =>
    (await local.ports.store.sessions.recent(local.owner.orgId, local.owner.principalId, 20)).map(
      ({ clientName, conversationId, calls, note }) => ({
        clientName,
        conversationId,
        calls,
        note: note?.text ?? null,
      }),
    );
  return { agent, sessions };
}

const search = (agent: McpTestClient, thread: string) =>
  agent.callTool("search_facts", { project: PROJECT, query: "retry job" }, { threadId: thread });

describe("a Codex call belongs to its conversation", () => {
  test("two conversations of one person at once are two sessions, each with its own calls", async () => {
    const { agent, sessions } = await served();
    const codex = await agent();
    await search(codex, "thread-a");
    await search(codex, "thread-b");
    await search(codex, "thread-a");
    const found = (await sessions()).toSorted((a, b) =>
      String(a.conversationId).localeCompare(String(b.conversationId)),
    );
    expect(found).toMatchObject([
      { clientName: "codex-mcp-client", conversationId: "thread-a", calls: 2 },
      { clientName: "codex-mcp-client", conversationId: "thread-b", calls: 1 },
    ]);
  });

  test("a conversation that reconnects is the same session", async () => {
    const { agent, sessions } = await served();
    await search(await agent(), "thread-a");
    await search(await agent(), "thread-a");
    expect(await sessions()).toMatchObject([{ conversationId: "thread-a", calls: 2 }]);
  });
});

describe("a hook of Codex's, sent as a call of the tool hook", () => {
  test("leaves its note on the session its conversation's calls opened, filed under Codex", async () => {
    const { agent, sessions } = await served();
    const codex = await agent();
    await search(codex, "thread-a");
    await search(codex, "thread-b");
    const stopped = await codex.callTool(
      "hook",
      {
        hook_event_name: "Stop",
        session_id: "thread-a",
        last_assistant_message: "Left off at the retry job.",
      },
      { threadId: "thread-a" },
    );
    expect(stopped.isError).toBe(false);
    const found = await sessions();
    expect(found).toHaveLength(2);
    expect(found.find((session) => session.conversationId === "thread-a")).toMatchObject({
      clientName: "codex-mcp-client",
      note: "Left off at the retry job.",
    });
    expect(found.find((session) => session.conversationId === "thread-b")?.note).toBeNull();
  });
});

describe("a harness whose run ends at a command nobody allowed is given none to run", () => {
  test.each([
    ["grok-shell-uketsugi", false],
    ["codex-mcp-client", true],
    ["claude-code", true],
  ])("%s: %s", async (name, checked) => {
    const { agent } = await served();
    const caller = await agent({ name, version: "1.0.0" });
    const claim = "The hall is locked by the caretaker";
    const rests_on = { files: ["keys/*.md"], commit: "a9ec449" };
    const citations = ["keys/holders.md:3"];
    await caller.callTool("publish_fact", { project: PROJECT, claim, citations, rests_on });
    const found = await caller.callTool("search_facts", { project: PROJECT, query: claim });
    // Held back only from whoever can run the line: the others are given the finding as it is.
    expect(JSON.stringify(found).includes(claim)).toBe(!checked);
    expect(JSON.stringify(found).includes("git diff --stat --exit-code a9ec449")).toBe(checked);
    // Whoever is given no line is told that the finding was not checked.
    expect(JSON.stringify(found).includes("not checked: the files it rests on may have")).toBe(
      !checked,
    );
  });
});
