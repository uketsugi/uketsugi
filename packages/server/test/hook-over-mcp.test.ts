/**
 * A hook of Claude Code's sent as a call of the tool `hook` over `/mcp`, the connection the
 * harness has signed in: it leaves the same notes as a hook of `/api/hooks/claude-code`, no agent
 * is offered it, and a limit is never an error to it.
 */
import { type ClaudeCodeHookOutput } from "@uketsugi/contracts";
import { acceptToken, ToolFailure } from "@uketsugi/core";
import { connectMcp, type McpTestClient } from "@uketsugi/testkit";
import { afterEach, describe, expect, test } from "vitest";
import {
  composeServer,
  openLocalPorts,
  type Edition,
  type MeteredRequest,
  type Metering,
} from "../src/index.ts";

const TOKEN = "ukt_test_token_for_the_hook_tool";
const PROJECT = "github.com/acme/billing-service";
const TOOL_USE = "claudecode/toolUseId";
const closing: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close();
});

const turnedAway = () =>
  new ToolFailure("unavailable", { what: "Too many.", meaning: "Slow down.", next: "Wait." });

/** An edition that counts every request, and turns away what `turnsAway` says; its roads are what it was asked of. */
function counting(turnsAway: (request: MeteredRequest) => boolean = () => false) {
  const seen: string[] = [];
  const metering: Metering = {
    before: (_caller, call) => {
      seen.push(`before ${call.tool}`);
      return Promise.resolve(null);
    },
    after: () => Promise.resolve(),
    request: (_caller, request) => {
      seen.push(`request ${request.road}`);
      return Promise.resolve(turnsAway(request) ? { failure: turnedAway(), seconds: 3 } : null);
    },
    closing: () => {
      seen.push("closing");
      return Promise.resolve(null);
    },
    held: (_caller, what) => {
      seen.push(`held ${what}`);
      return Promise.resolve(null);
    },
  };
  return { seen, metering };
}

async function served(edition: Partial<Edition> = {}) {
  const local = await openLocalPorts({});
  closing.push(() => local.close());
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  const server = composeServer({
    ports: local.ports,
    edition: { name: "signing-in", refusals: undefined as never, ...edition },
  });
  closing.push(() => server.close());
  const { url } = await server.listen({ port: 0 });
  const agent = async (): Promise<McpTestClient> => {
    const client = await connectMcp({
      url: `${url}/mcp`,
      token: TOKEN,
      client: { name: "claude-code", version: "2.1.358" },
    });
    closing.push(() => client.close());
    return client;
  };
  const sessionIn = (project: string) =>
    local.ports.store.sessions.latest(local.owner.orgId, local.owner.principalId, project);
  return { agent, sessionIn };
}

/** What Claude Code's two hooks send: the event's fields as the plugin names them. */
const preToolUse = (session: string, toolUse: string) => ({
  hook_event_name: "PreToolUse",
  session_id: session,
  tool_use_id: toolUse,
});
const stop = (session: string, message: string) => ({
  hook_event_name: "Stop",
  session_id: session,
  last_assistant_message: message,
});
const outputOf = (text: string) => JSON.parse(text) as ClaudeCodeHookOutput;

/** A session as Claude Code runs it: the hook says which conversation the call belongs to, then the call is made. */
async function session(agent: McpTestClient, id: string, call = "search_facts") {
  const hook = await agent.callTool("hook", preToolUse(id, `toolu_${id}`));
  expect(hook.isError).toBe(false);
  return agent.callTool(
    call,
    { project: PROJECT, query: "retry job" },
    { [TOOL_USE]: `toolu_${id}` },
  );
}

describe("the closing note over the harness's own connection", () => {
  test("a turn that ends leaves its note on the session its calls opened, and the next session's first call shows it", async () => {
    const { agent, sessionIn } = await served();
    const first = await agent();
    expect((await session(first, "one")).isError).toBe(false);
    const stopped = await first.callTool(
      "hook",
      stop("one", "Left off at the retry job: tests next."),
    );
    expect(stopped.isError).toBe(false);
    expect(outputOf(stopped.text)).toEqual({});
    expect((await sessionIn(PROJECT))?.note?.text).toBe("Left off at the retry job: tests next.");

    const second = await agent();
    const found = await session(second, "two");
    expect(found.text).toContain("Left off at the retry job: tests next.");
  });

  test("a second end-of-turn hook with the same message changes nothing", async () => {
    const { agent, sessionIn } = await served();
    const first = await agent();
    await session(first, "one");
    await first.callTool("hook", stop("one", "Left off at the retry job."));
    const before = await sessionIn(PROJECT);
    await first.callTool("hook", stop("one", "Left off at the retry job."));
    const after = await sessionIn(PROJECT);
    expect(after?.id).toBe(before?.id);
    expect(after?.note?.text).toBe("Left off at the retry job.");
    expect(after?.calls).toBe(before?.calls);
  });

  test("no agent is offered it: the tools are the contract's", async () => {
    const { agent } = await served();
    const names = (await (await agent()).listTools()).map((tool) => tool.name);
    expect(names).not.toContain("hook");
    expect(names).toContain("search_facts");
  });

  test("a hook that is not what the route takes is a failure that says so, and the event it names is not acted on", async () => {
    const { agent } = await served();
    const bad = await (await agent()).callTool("hook", { session_id: "one" });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain("not what this route takes");
  });
});

describe("the same bounds as a hook sent to the route, and no error for a limit", () => {
  test("a hook is counted on the hook road and uses none of the plan's calls; any other call of the tool is counted as before", async () => {
    const { seen, metering } = counting();
    const { agent } = await served({ metering });
    const client = await agent();
    seen.length = 0;
    await client.callTool("hook", preToolUse("one", "toolu_1"));
    expect(seen).toEqual(["request hook", "held PreToolUse"]);
    seen.length = 0;
    await client.callTool("search_facts", { project: PROJECT, query: "x" });
    expect(seen).toEqual(["request mcp", "before search_facts"]);
  });

  test("a hook the count turns away is answered with nothing, not an error, and leaves nothing", async () => {
    const { metering } = counting((request) => request.road === "hook");
    const { agent, sessionIn } = await served({ metering });
    const client = await agent();
    await session(client, "one").catch(() => null);
    const turned = await client.callTool("hook", stop("one", "Left off at the retry job."));
    expect(turned.isError).toBe(false);
    expect(outputOf(turned.text)).toEqual({});
    expect((await sessionIn(PROJECT))?.note ?? null).toBeNull();
  });

  test("a small closing note that the count turned away is taken from the closing allowance, and a large one is not", async () => {
    const { seen, metering } = counting((request) => request.road === "hook");
    const { agent } = await served({ metering });
    const client = await agent();
    seen.length = 0;
    const small = await client.callTool("hook", stop("one", "Left off at the retry job."));
    expect(small.isError).toBe(false);
    expect(seen).toEqual(["request hook", "closing", "held Stop"]);
    seen.length = 0;
    const large = await client.callTool("hook", stop("one", "x".repeat(20_000)));
    expect(large.isError).toBe(false);
    expect(seen).toEqual(["request hook"]);
  });

  test("a hold on what a person leaves behind is told as a hook is told it, and is no error", async () => {
    const { metering } = counting();
    const held: Metering = { ...metering, held: () => Promise.resolve(turnedAway()) };
    const { agent } = await served({ metering: held });
    const client = await agent();
    const answered = await client.callTool("hook", stop("one", "Left off at the retry job."));
    expect(answered.isError).toBe(false);
    expect(outputOf(answered.text)).toEqual({});
  });
});
