/**
 * Grok sends calls at once, and they reach the server in any order (2 and 3 together, then 4 and 5,
 * seen with 1.0.77 behind a logging proxy, handoff/lanes/grok-row). It sends no conversation id and
 * no session header, so a call that arrives behind a later number is of its connection by its number
 * alone. Taken for none, it raced the others of its first calls and opened a session of its own.
 */
import { closedAfterEach } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import { startLocalServer } from "../src/index.ts";

const closing = closedAfterEach();
test("calls sent at once are one session, in whatever order they arrive", async () => {
  const server = await startLocalServer({ port: 0, hostKey: `ukh_${"c".repeat(64)}` });
  closing.push(() => server.close());
  const meta = {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientInfo": { name: "grok-shell-uketsugi", version: "1.0.77" },
    "io.modelcontextprotocol/clientCapabilities": {},
  };
  const post = (id: number, method: string, params: Record<string, unknown>) =>
    fetch(`${server.url}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-method": method,
        "mcp-protocol-version": "2026-07-28",
        "user-agent": "grok-cli/1.0.77",
        ...(typeof params["name"] === "string" ? { "mcp-name": params["name"] } : {}),
        ...(server.issuedToken === undefined
          ? {}
          : { authorization: `Bearer ${server.issuedToken}` }),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id,
        method,
        params: { ...params, _meta: { ...meta, progressToken: id } },
      }),
    });
  const rounds = Array.from({ length: 12 }, (_, round) => `example.test/grok/round-${round}`);
  for (const project of rounds) {
    const call = (id: number) =>
      post(id, "tools/call", { name: "search_tasks", arguments: { project, limit: 5 } });
    await post(0, "server/discover", {});
    await post(1, "tools/list", {});
    await Promise.all([call(3), call(2)]);
    await Promise.all([call(5), call(4)]);
    await call(6);
  }
  const activity = (await (
    await fetch(`${server.url}/api/activity`, {
      headers:
        server.issuedToken === undefined ? {} : { authorization: `Bearer ${server.issuedToken}` },
    })
  ).json()) as { recent: { project: string }[] };
  for (const project of rounds)
    expect(
      activity.recent.filter((session) => session.project === project),
      project,
    ).toHaveLength(1);
});
