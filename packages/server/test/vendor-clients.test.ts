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

describe("a harness whose run ends at a command nobody allowed is given a line of those it runs unasked", () => {
  const MEASURED = "&& ! git ls-files -o";
  const UNASKED = "&& git ls-files --others";
  test.each([
    ["grok-shell-uketsugi", UNASKED, MEASURED],
    ["codex-mcp-client", MEASURED, UNASKED],
    ["antigravity-client", MEASURED, UNASKED],
    ["claude-code", MEASURED, UNASKED],
  ])("%s", async (name, given, other) => {
    const { agent } = await served();
    const caller = await agent({ name, version: "1.0.0" });
    const claim = "The hall is locked by the caretaker";
    const rests_on = { files: ["keys/*.md"], commit: "a9ec449" };
    const citations = ["keys/holders.md:3"];
    await caller.callTool("publish_fact", { project: PROJECT, claim, citations, rests_on });
    const found = JSON.stringify(
      await caller.callTool("search_facts", { project: PROJECT, query: claim }),
    );
    // Held back from every harness alike, until its line has been run.
    expect(found).not.toContain(claim);
    expect(found).toContain("git diff --stat --exit-code a9ec449");
    expect(found).toContain(given);
    expect(found).not.toContain(other);
  });

  const NOTES = "file://mini/home/ana/notes";
  const claim = "The hall is locked by the caretaker";
  const from = async (name: string) => {
    const caller = await (await served()).agent({ name, version: "1.0.0" });
    const publish = async (rests_on: object, cited = "keys/holders.md:3") =>
      JSON.stringify(
        await caller.callTool("publish_fact", {
          project: NOTES,
          claim,
          citations: [cited],
          rests_on,
        }),
      );
    const search = async () =>
      JSON.stringify(await caller.callTool("search_facts", { project: NOTES, query: claim }));
    return { publish, search };
  };

  test("its tools name no command but three that it runs unasked or the Connect page allows", async () => {
    const caller = await (await served()).agent({ name: "grok-shell-uketsugi", version: "1.0.0" });
    const told = JSON.stringify(await caller.listTools());
    const commands = [...told.matchAll(/`((?:git|ls|find|uname|wc) [^`]+)`/g)].map(
      ([, line]) => line,
    );
    expect([...new Set(commands)].sort()).toEqual([
      "git remote get-url origin",
      "git rev-parse HEAD",
      "ls letters/*.txt | wc -l",
    ]);
  });

  test("a count left out is asked for by a command it runs unasked, and by the measured one from any other", async () => {
    const rests_on = { files: ["keys/*.md"] };
    const grok = await (await from("grok-shell-uketsugi")).publish(rests_on);
    expect(grok).toContain("Send the same call again with `count`: what `ls -Agocq ");
    expect(grok).not.toContain("find ");
    for (const name of ["codex-mcp-client", "antigravity-client", "claude-code"]) {
      const other = await (await from(name)).publish(rests_on);
      expect(other).toContain(
        "Send the same call again with `count`: what `find ./keys -maxdepth 1 \\\\( -path './keys/*.md' \\\\) ! -type d | wc -l` prints. Name the whole set",
      );
    }
  });

  test.each([
    ["patterns of two folders", { files: ["keys/*.md", "halls/*.md"] }],
    [
      "names made wider, whose count was of fewer",
      { files: ["keys/holders.md", "plan.toml"], count: 2 },
    ],
  ])(
    "where no such command can count, the fact is taken and is not checked: %s",
    async (_, rests_on) => {
      const { publish, search } = await from("grok-shell-uketsugi");
      expect(await publish(rests_on)).toContain("published ");
      const found = await search();
      expect(found).toContain(claim);
      expect(found).toContain("not checked: the files it rests on may have");
    },
  );

  test("a file it cites and left out is still asked for, with no command", async () => {
    const { publish } = await from("grok-shell-uketsugi");
    const refused = await publish({ files: ["halls/*.md", "plans/*.md"] });
    expect(refused).toContain("does not take in `keys/holders.md`");
    expect(refused).not.toMatch(/find |wc -l|`count`/);
  });

  test("where no such line can be made it is given the finding, as not checked", async () => {
    const { agent } = await served();
    const caller = await agent({ name: "grok-shell-uketsugi", version: "1.0.77" });
    const project = "file://mini/home/ana/notes";
    const claim = "The hall is locked by the caretaker";
    const rests_on = { files: ["keys/*.md", "plan.toml"], count: 4 };
    const call = { project, claim, citations: ["keys/holders.md:3"], rests_on };
    await caller.callTool("publish_fact", call);
    const found = JSON.stringify(await caller.callTool("search_facts", { project, query: claim }));
    expect(found).toContain(claim);
    expect(found).toContain("not checked: the files it rests on may have");
  });
});
