/**
 * What tells a plugin whether a model reads its person's sessions, and the turns a hook sends
 * where one does: the header a start is answered with, and a turn named by its session's display id.
 */
import { acceptToken, createApp, createTokenIdentity } from "@uketsugi/core";
import { expect, test } from "vitest";
import { composeServer, openLocalPorts } from "../src/index.ts";

const TOKEN = "ukt_test_token_for_the_hooks";

test("a session's start says in a header whether a model reads this person's sessions, and nothing else does", async () => {
  const local = await openLocalPorts({});
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  const startedOn = async (runner: unknown, event = "SessionStart") => {
    const server = composeServer({
      ports: { ...local.ports, ...(runner ? { runner } : {}) } as never,
    });
    try {
      const response = await server.fetch(
        new Request("http://127.0.0.1/api/hooks/claude-code", {
          method: "POST",
          headers: {
            host: "127.0.0.1",
            authorization: `Bearer ${TOKEN}`,
            "content-type": "application/json",
            "x-uketsugi-origin": "https://github.com/acme/billing-service.git",
          },
          body: JSON.stringify({ hook_event_name: event, session_id: "c-1" }),
        }),
      );
      expect(response.status).toBe(200);
      return response.headers.get("x-uketsugi-reading");
    } finally {
      await server.close();
    }
  };
  try {
    const serving = (serves: boolean) => ({
      kind: "stand-in",
      serves: () => Promise.resolve(serves),
    });
    expect(await startedOn(serving(true))).toBe("true");
    expect(await startedOn(serving(false))).toBeNull();
    expect(await startedOn(undefined)).toBeNull();
    expect(await startedOn(serving(true), "Stop")).toBeNull();
    // A lookup that fails does not turn the start into an error: the header is left out, and the fault is reported.
    const broken = { kind: "stand-in", serves: () => Promise.reject(new Error("no lookup")) };
    expect(await startedOn(broken)).toBeNull();
  } finally {
    await local.close();
  }
});

test("a prompt and an answer that name their session by its display id are kept as a turn on that session, only where a model reads and the script says so, and /api/connect says whether one does", async () => {
  const local = await openLocalPorts({});
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  const runner = { kind: "stand-in", serves: () => Promise.resolve(true) } as never;
  const ports = { ...local.ports, runner };
  const server = composeServer({ ports });
  const app = createApp({ ...ports, identity: createTokenIdentity(ports) });
  const client = { name: "grok-shell-uketsugi", version: null, conversationId: "connection-2" };
  const send = (path: string, init: RequestInit = {}) =>
    server.fetch(
      new Request(`http://127.0.0.1${path}`, {
        ...init,
        headers: {
          host: "127.0.0.1",
          authorization: `Bearer ${TOKEN}`,
          "content-type": "application/json",
          ...init.headers,
        },
      }),
    );
  try {
    const found = await app.callTool(
      local.owner,
      "search_facts",
      { project: "github.com/acme/billing-service", query: "retry" },
      client,
    );
    const label = String(found.structuredContent["session"]);
    const hook = (event: object, capture: boolean) =>
      send("/api/hooks/claude-code", {
        method: "POST",
        headers: {
          "x-uketsugi-session": label,
          ...(capture ? { "x-uketsugi-capture": "true" } : {}),
        },
        body: JSON.stringify({ session_id: "grok-own-id", ...event }),
      });
    const turns = async () => {
      const [session] = (
        await local.ports.store.sessions.recent(local.owner.orgId, local.owner.principalId, 50)
      ).filter((one) => one.displayId === label);
      return local.ports.store.sessions.turns(local.owner.orgId, session?.id ?? "");
    };
    const prompt = { hook_event_name: "UserPromptSubmit", prompt: "Why do webhooks arrive twice?" };
    const stop = { hook_event_name: "Stop", last_assistant_message: "Because retries." };
    // The script's word is what decides: without it nothing is kept.
    await hook(prompt, false);
    await hook(stop, false);
    expect(await turns()).toEqual([]);
    await hook(prompt, true);
    await hook(stop, true);
    expect(await turns()).toMatchObject([
      { request: "Why do webhooks arrive twice?", answer: "Because retries." },
    ]);
    // Asked whether the server answers, a start learns whether a model reads.
    expect((await send("/api/connect")).headers.get("x-uketsugi-reading")).toBe("true");
  } finally {
    await server.close();
    await local.close();
  }
});

test("a hook that names a harness's own MCP client is kept under it, and a name the server does not know is Claude Code's", async () => {
  const local = await openLocalPorts({});
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  const runner = { kind: "stand-in", serves: () => Promise.resolve(true) } as never;
  const server = composeServer({ ports: { ...local.ports, runner } });
  const prompt = async (client: string, id: string) => {
    const response = await server.fetch(
      new Request("http://127.0.0.1/api/hooks/claude-code", {
        method: "POST",
        headers: {
          host: "127.0.0.1",
          authorization: `Bearer ${TOKEN}`,
          "content-type": "application/json",
          "x-uketsugi-origin": "https://github.com/acme/billing-service.git",
          "x-uketsugi-capture": "true",
          "x-uketsugi-client": client,
        },
        body: JSON.stringify({
          hook_event_name: "UserPromptSubmit",
          session_id: id,
          prompt: "Why?",
        }),
      }),
    );
    expect(response.status).toBe(200);
  };
  const sessionOf = (client: string, id: string) =>
    local.ports.store.sessions.latestIn(local.owner.orgId, local.owner.principalId, client, id);
  try {
    await prompt("codex-mcp-client", "thread-1");
    await prompt("not-a-harness", "thread-2");
    expect(await sessionOf("codex-mcp-client", "thread-1")).not.toBeNull();
    expect(await sessionOf("claude-code", "thread-1")).toBeNull();
    expect(await sessionOf("not-a-harness", "thread-2")).toBeNull();
    expect(await sessionOf("claude-code", "thread-2")).not.toBeNull();
  } finally {
    await server.close();
    await local.close();
  }
});
