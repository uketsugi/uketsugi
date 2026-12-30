/** What the server tells whoever runs it of the agents it refused, so that `ukt doctor` can say an agent is not getting through. */
import { closedAfterEach } from "@uketsugi/testkit";
import { describe, expect, test } from "vitest";
import { startLocalServer, type LocalServer } from "../src/index.ts";
import { UKT_USER_AGENT } from "@uketsugi/contracts";
import { LONGEST_NAME, MOST_CALLERS, printable } from "../src/refused.ts";

const HOST_KEY = `ukh_${"b".repeat(64)}`;
const closing = closedAfterEach();

async function started(requireToken = false): Promise<LocalServer> {
  const server = await startLocalServer({ port: 0, hostKey: HOST_KEY, requireToken });
  closing.push(() => server.close());
  return server;
}

const asHost = (server: LocalServer) =>
  fetch(`${server.url}/healthz`, { headers: { authorization: `Bearer ${HOST_KEY}` } }).then(
    (response) => response.json() as Promise<Record<string, unknown>>,
  );
const call = (server: LocalServer, token: string, agent: string) =>
  fetch(`${server.url}/mcp`, {
    method: "POST",
    headers: {
      ...(token === "" ? {} : { authorization: `Bearer ${token}` }),
      "user-agent": agent,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 0, method: "ping" }),
  });

describe("/healthz as the host's", () => {
  test("says when the server started and which callers stand refused, with what they sent, how often and when last", async () => {
    const server = await started(true);
    expect(await asHost(server)).toMatchObject({
      started_at: expect.stringMatching(/^\d{4}-/) as string,
      accepted_at: null,
      refused: [],
    });

    await call(server, "ukt_not_a_token", "claude-code/2.1.358");
    await call(server, "ukt_not_a_token", "claude-code/2.1.358");
    await call(server, "", "agy/1.5");
    expect(await asHost(server)).toMatchObject({ accepted_at: null });

    const { refused } = (await asHost(server)) as { refused: Record<string, unknown>[] };
    // Newest first.
    expect(refused.map((each) => each["agent"])).toEqual(["agy/1.5", "claude-code/2.1.358"]);
    expect(refused[1]).toMatchObject({ count: 2, sent: "a token this server does not know" });
    expect(refused[0]).toMatchObject({ count: 1, sent: "no token" });
    expect(Number.isNaN(Date.parse(String(refused[0]?.["last_at"])))).toBe(false);
  });

  test("keeps a refused name when a call of that name gets through, and says when", async () => {
    const server = await started();
    await call(server, "ukt_not_a_token", "claude-code/2.1.358");
    await call(server, "ukt_not_a_token", "curl/7.81.0");
    expect((await call(server, server.issuedToken ?? "", "claude-code/2.1.358")).status).not.toBe(
      401,
    );
    // A name never refused is not kept for being let through, though the server has accepted something.
    await call(server, server.issuedToken ?? "", "never-refused/1");
    expect(await asHost(server)).toMatchObject({
      accepted_at: expect.stringMatching(/^\d{4}-/) as string,
    });

    const { refused } = (await asHost(server)) as {
      refused: { agent: string; through_at: string | null }[];
    };
    expect(refused.map((each) => each.agent)).toEqual(["curl/7.81.0", "claude-code/2.1.358"]);
    expect(refused[0]?.through_at).toBeNull();
    expect(Number.isNaN(Date.parse(String(refused[1]?.through_at)))).toBe(false);
  });

  test("shows what a stranger sends as short printable text, and keeps the newest callers, not the first", async () => {
    const server = await started();
    // Bytes above 0x7f reach the server as control characters of Latin-1.
    await call(server, "x", "a\u0080\u009bb\u00ffc");
    await call(server, "x", "long-".repeat(100));
    for (let each = 1; each <= MOST_CALLERS + 4; each += 1) await call(server, "x", `junk${each}`);
    await call(server, "x", "claude-code/real");

    const { refused } = (await asHost(server)) as { refused: { agent: string }[] };
    const names = refused.map((each) => each.agent);
    expect(names).toHaveLength(MOST_CALLERS);
    expect(names[0]).toBe("claude-code/real");
    expect(names).not.toContain("junk1");
    for (const name of names) expect(name).toMatch(/^[\x20-\x7e]{1,60}$/);
  });

  test("lets a flood of callers that sent no token give way before an agent that sent one", async () => {
    const server = await started(true);
    await call(server, "ukt_replaced", "agy-client/1.5");
    for (let each = 1; each <= MOST_CALLERS * 2; each += 1) await call(server, "", `probe${each}`);

    const { refused } = (await asHost(server)) as { refused: { agent: string }[] };
    expect(refused).toHaveLength(MOST_CALLERS);
    expect(refused.map((each) => each.agent)).toContain("agy-client/1.5");
  });

  test("names what it printed of a name with nothing printable, and cuts a long one", () => {
    expect(printable("\u0080\u009b")).toBe("??");
    expect(printable("")).toBe("(no name)");
    expect(printable("x".repeat(500))).toHaveLength(LONGEST_NAME);
  });

  test("is not told to anyone else", async () => {
    const server = await started();
    const body = (await (await fetch(`${server.url}/healthz`)).json()) as Record<string, unknown>;
    expect(body).not.toHaveProperty("refused");
  });

  test("counts as accepted what the server served to a client of the protocol: not a GET it answered 405, not ukt's own call", async () => {
    const server = await started();
    const url = `${server.url}/mcp`;
    const listed = {
      method: "POST",
      headers: {
        authorization: `Bearer ${server.issuedToken ?? ""}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    };
    // A browser's GET, answered with something that is not a success.
    expect((await fetch(url, { headers: { accept: "text/event-stream" } })).ok).toBe(false);
    // `ukt`'s own check of the tool list.
    expect(
      (
        await fetch(url, {
          ...listed,
          headers: { ...listed.headers, "user-agent": UKT_USER_AGENT },
        })
      ).ok,
    ).toBe(true);
    expect(await asHost(server)).toMatchObject({ accepted_at: null });

    // A client of the protocol connecting.
    expect(
      (
        await fetch(url, {
          ...listed,
          headers: { ...listed.headers, "user-agent": "claude-code/2.1" },
        })
      ).ok,
    ).toBe(true);
    expect(await asHost(server)).toMatchObject({
      accepted_at: expect.stringMatching(/^\d{4}-/) as string,
    });
  });
});
