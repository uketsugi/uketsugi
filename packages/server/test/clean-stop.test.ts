/** A server told to stop answers the calls that reached it, or refuses them saying so, and ends cleanly. */
import { closedAfterEach } from "@uketsugi/testkit";
import type { Embedder } from "@uketsugi/core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { startLocalServer, type LocalServer } from "../src/index.ts";

const closing = closedAfterEach();

/** What escapes every handler of the process during a test: a stop must leave none. */
let escaped: unknown[] = [];
const note = (error: unknown): number => escaped.push(error);
beforeEach(() => {
  escaped = [];
  process.on("unhandledRejection", note);
  process.on("uncaughtException", note);
});
afterEach(() => {
  process.off("unhandledRejection", note);
  process.off("uncaughtException", note);
});

/** An embedder whose answer waits until the test lets it go, and says when a question has reached it. */
function held() {
  let reached = (): void => undefined;
  let release = (): void => undefined;
  const hasReached = new Promise<void>((done) => (reached = done));
  const gate = new Promise<void>((done) => (release = done));
  const embedder: Embedder = {
    model: "held",
    dims: 3,
    embed: async (texts, kind) => {
      // Only the test's own question holds: the server asks a question of its own at start.
      if (kind === "query" && texts[0] === "anything") {
        reached();
        await gate;
      }
      return texts.map(() => new Float32Array([1, 0, 0]));
    },
  };
  return { embedder, hasReached, release };
}

const search = (server: LocalServer, signal?: AbortSignal): Promise<Response> =>
  fetch(`${server.url}/mcp`, {
    signal,
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "user-agent": "claude-code/2.1.358",
      authorization: `Bearer ${server.issuedToken ?? ""}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "search_facts",
        arguments: { project: "example.test/stop/one", query: "anything" },
      },
    }),
  });

test("a call held in the model's embedding when the stop begins is answered with its real result, and the stop leaves no error behind", async () => {
  const wait = held();
  const server = await startLocalServer({ port: 0, embedder: wait.embedder });
  closing.push(() => server.close().catch(() => undefined));
  const call = search(server);
  await wait.hasReached;

  const closed = server.close();
  wait.release();

  const answered = await (await call).text();
  expect(answered).not.toContain("internal");
  expect(answered).toContain('"isError":false');
  await closed;
  await new Promise((done) => setTimeout(done, 200));
  expect(escaped).toEqual([]);
});

test("a call whose client has gone when the stop begins reaches a store that refuses it as the server stopping, and nothing is logged as a fault", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const wait = held();
  const server = await startLocalServer({ port: 0, embedder: wait.embedder });
  closing.push(() => server.close().catch(() => undefined));
  const hangup = new AbortController();
  const call = search(server, hangup.signal).catch(() => "gone");
  await wait.hasReached;
  hangup.abort();
  await call;

  await server.close();
  wait.release();
  await new Promise((done) => setTimeout(done, 300));

  expect(logged.mock.calls).toEqual([]);
  expect(escaped).toEqual([]);
  logged.mockRestore();
});
