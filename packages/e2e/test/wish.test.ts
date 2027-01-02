/**
 * What a person wants every session of theirs to be told: marked on the dashboard or by the
 * answer to the server's question, told at the start of a session within the harness's room, and
 * never reaching a session by any other road. These words steer every later session, so each way
 * a line could get there without the person's yes is tried here.
 */
import { SERVER_INSTRUCTIONS, type FactDetail, type WishList } from "@uketsugi/contracts";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { PROJECT, startServer, type RunningServer } from "./running-server.ts";

const CLAUDE = { userAgent: "claude-code/2.1.358 (cli)" };
const AGREED = "The person agreed: every session of theirs will be told this at its start.";
const NOT_SET =
  "The person agreed, but it could not be set as a wish: it is stored as an ordinary fact, and their sessions find it when they search.";
const NOT_AGREED =
  "The person did not agree to that: it is stored as an ordinary fact, and their sessions find it when they search.";
const SHORT = "I like answers short, in plain bullet points";

const told = (claim: string, extra: Record<string, unknown> = {}) => ({
  project: PROJECT,
  claim,
  citations: [{ kind: "person", who: "Ann", quote: claim }],
  ...extra,
});

describe("wishes for all a person's work", () => {
  let server: RunningServer;
  let person: Awaited<ReturnType<RunningServer["browser"]>>;
  let n = 0;

  beforeAll(async () => {
    server = await startServer();
    person = await server.browser();
  });
  afterAll(() => server.close());

  /** The handshake text a harness of this user agent is given. */
  async function handshake(userAgent = CLAUDE.userAgent): Promise<string> {
    const client = await server.connect(`reader-${(n += 1)}`, "2025-11-25", { userAgent });
    return client.instructions() ?? "";
  }

  /** A fact an agent stores of what its person told it, as an agent with no way to ask does. */
  async function store(claim: string, extra: Record<string, unknown> = {}): Promise<string> {
    const agent = await server.connect(`writer-${(n += 1)}`, "2025-11-25");
    const result = await agent.callTool("publish_fact", told(claim, extra));
    return String(result.structuredContent?.id);
  }

  const wish = (id: string, on: boolean) => person.post(`/api/facts/${id}/wish`, { on });

  test("with nothing marked the handshake is today's text to the letter", async () => {
    await store("A told fact nobody marked");
    expect(await handshake()).toBe(SERVER_INSTRUCTIONS);
  });

  test("a switch on the dashboard marks a fact and takes it back; the list holds what is on", async () => {
    const id = await store(SHORT);
    const page = (await (await person.get(`/api/facts/${id}`)).json()) as FactDetail;
    expect(page.wish).toEqual({ on: false });
    expect((await wish(id, true)).status).toBe(200);
    expect(((await (await person.get(`/api/facts/${id}`)).json()) as FactDetail).wish).toEqual({
      on: true,
    });
    const listed = (await (await person.get("/api/wishes")).json()) as WishList;
    expect(listed.wishes.map((entry) => entry.claim)).toEqual([SHORT]);
    // Codex and every harness the server has no row for have no room: the list says who is told.
    expect(listed.told_by).toEqual(["Claude Code", "Grok"]);
    expect(await handshake()).toBe(
      `${SERVER_INSTRUCTIONS}\n\nWhat this person asked for in all their work, in their words. They agreed to have every session told it:\n- 2026-11-13 ${SHORT}.`,
    );
    expect((await wish(id, false)).status).toBe(200);
    expect(await handshake()).toBe(SERVER_INSTRUCTIONS);
  });

  test("an unmarked line, a line reworded since and a line an agent asked for by itself are not told", async () => {
    const marked = await store("Reviews are in the morning");
    const reworded = await store("Meetings are on Tuesdays");
    await store("Nobody marked this told fact");
    await store("An agent says this is a wish", { wish: true });
    await wish(marked, true);
    await wish(reworded, true);
    const correct = await person.post(`/api/facts/${reworded}/correct`, {
      claim: "Meetings are on Wednesdays",
    });
    expect(correct.status).toBe(200);
    const text = await handshake();
    expect(text).toContain("Reviews are in the morning.");
    expect(text).not.toContain("Meetings");
    expect(text).not.toContain("Nobody marked");
    expect(text).not.toContain("An agent says");
    await wish(marked, false);
  });

  test("a harness token, and a request with no session at all, cannot flip the switch", async () => {
    const id = await store("Tokens never decide this");
    expect(
      (await server.post(`/api/facts/${id}/wish`, { on: true })).status,
    ).toBeGreaterThanOrEqual(400);
    const bare = await fetch(`${server.url}/api/facts/${id}/wish`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-uketsugi-csrf": person.csrf },
      body: JSON.stringify({ on: true }),
    });
    expect(bare.status).toBeGreaterThanOrEqual(400);
    expect(await handshake()).toBe(SERVER_INSTRUCTIONS);
  });

  test("a fact that is not the person's word alone cannot be marked", async () => {
    const agent = await server.connect(`writer-${(n += 1)}`, "2025-11-25");
    const made = await agent.callTool("publish_fact", {
      project: PROJECT,
      claim: "A fact from a file",
      citations: ["src/retry.ts:1-5"],
    });
    const id = String(made.structuredContent?.id);
    expect(
      ((await (await person.get(`/api/facts/${id}`)).json()) as FactDetail).wish,
    ).toBeUndefined();
    expect((await wish(id, true)).status).toBeGreaterThanOrEqual(400);
  });

  test("the room of a harness holds whole lines and says how many are stored", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 30; i += 1) {
      ids.push(await store(`Wish number ${i} is about how this person likes the work done`));
    }
    for (const id of ids) await wish(id, true);
    const claude = await handshake();
    expect(claude.length).toBeLessThanOrEqual(4096);
    expect(claude.split("\n").filter((line) => line.startsWith("- "))).toHaveLength(30);
    const grok = await handshake("grok-shell-uketsugi/1.0.77");
    expect(grok.length).toBeLessThanOrEqual(2048);
    const kept = grok.split("\n").filter((line) => line.startsWith("- "));
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThan(30);
    for (const line of kept) expect(line).toMatch(/[.!?]$/);
    expect(grok).toMatch(
      new RegExp(`${30 - kept.length} more of what they asked for are stored: search for them\\.$`),
    );
    // Newest first: the last one stored leads.
    expect(kept[0]).toContain("Wish number 29");
    // Codex has no room for even one line: today's text, to the letter.
    expect(await handshake("codex-mcp-client/0.172.0")).toBe(SERVER_INSTRUCTIONS);
    for (const id of ids) await wish(id, false);
  });

  describe("the question", () => {
    const harness = (answer: ReturnType<typeof answers>["answer"]) => ({
      ...CLAUDE,
      person: answer,
    });
    function answers(show: string | null) {
      const asked: string[] = [];
      return {
        asked,
        answer: (text: string) => {
          asked.push(text);
          return show === null
            ? { action: "cancel" as const }
            : { action: "accept" as const, show };
        },
      };
    }
    async function agentWith(said: ReturnType<typeof answers>) {
      const agent = await server.connect("claude-code", undefined, harness(said.answer));
      // A client opens with its lists, which is how the server tells its connection from another's.
      await agent.listTools();
      return agent;
    }
    const wishes = async () =>
      ((await (await person.get("/api/wishes")).json()) as WishList).wishes.map((w) => w.claim);

    test("a yes, to a question laid out for 80 columns, marks the fact; nothing else does", async () => {
      const said = answers("everywhere");
      const agent = await agentWith(said);
      const claim = "I want a short summary at the end of every answer";
      const result = await agent.callTool("publish_fact", told(claim, { wish: true }));
      expect(result.isError).toBe(false);
      expect(said.asked).toHaveLength(1);
      const lines = (said.asked[0] ?? "").split("\n");
      expect(lines.length).toBeLessThanOrEqual(3);
      for (const line of lines) expect(line.length).toBeLessThanOrEqual(72);
      expect(lines.slice(1).join(" ")).toBe(claim);
      expect(await wishes()).toEqual([claim]);
      // The answer to the call says so: the agent must not tell the person it may not carry.
      expect(result.structuredContent?.wish).toBe(AGREED);
      expect(result.text).toContain(AGREED);
      await wish(String(result.structuredContent?.id), false);
    });

    test("a yes to a claim the scan redacted marks the stored, redacted fact, and the answer says so", async () => {
      const said = answers("everywhere");
      const agent = await agentWith(said);
      const secret = `ghp_${"a1B2".repeat(9)}`;
      const result = await agent.callTool(
        "publish_fact",
        told(`Always use my token ${secret} when I push`, { wish: true }),
      );
      expect(result.structuredContent?.wish).toBe(AGREED);
      const listed = await wishes();
      expect(listed).toHaveLength(1);
      expect(listed[0]).not.toContain(secret);
      await wish(String(result.structuredContent?.id), false);
    });

    test("a yes that cannot be set, as the fact is no longer the person's word alone, says only what is so, and the fact page offers nothing more", async () => {
      const said = answers("everywhere");
      const agent = await agentWith(said);
      const claim = "I want a short summary at the end of every answer";
      // Another session stored the same claim first, on a file: the fact now rests on more than the person's word.
      await agent.callTool("publish_fact", {
        project: PROJECT,
        claim,
        citations: ["src/retry.ts:10-20"],
      });
      const result = await agent.callTool("publish_fact", told(claim, { wish: true }));
      expect(result.structuredContent?.created).toBe(false);
      expect(result.structuredContent?.wish).toBe(NOT_SET);
      const page = (await (
        await person.get(`/api/facts/${String(result.structuredContent?.id)}`)
      ).json()) as FactDetail;
      // The fact page has no switch for it, so the answer names none.
      expect(page.wish).toBeUndefined();
      expect(NOT_SET).not.toMatch(/dashboard|switch/i);
      expect(await wishes()).toEqual([]);
    });

    test.each([
      ["no", "no"],
      ["a made-up choice", "yes please"],
      ["no choice at all (cancelled)", null],
    ])("%s marks nothing, and the fact is stored", async (_name, show) => {
      const said = answers(show);
      const agent = await agentWith(said);
      const result = await agent.callTool(
        "publish_fact",
        told(`Told with ${String(show)}`, { wish: true }),
      );
      expect(result.structuredContent?.created).toBe(true);
      expect(said.asked).toHaveLength(1);
      expect(await wishes()).toEqual([]);
      expect(result.structuredContent?.wish).toBe(NOT_AGREED);
      expect(result.text).toContain(NOT_AGREED);
    });

    test("a claim too long to be read whole, a client that cannot be asked and a fact not marked as a wish are stored and not asked about", async () => {
      const said = answers("everywhere");
      const agent = await agentWith(said);
      const long = `${"I would like every single answer to be written very carefully ".repeat(4)}end`;
      const made = await agent.callTool("publish_fact", told(long, { wish: true }));
      expect(made.structuredContent?.created).toBe(true);
      expect(made.structuredContent).not.toHaveProperty("wish");
      await agent.callTool("publish_fact", told("Not offered as a wish"));
      const other = await server.connect("claude-code", undefined, CLAUDE);
      await other.callTool(
        "publish_fact",
        told("Told by a client that cannot be asked", { wish: true }),
      );
      expect(said.asked).toEqual([]);
      expect(await wishes()).toEqual([]);
    });

    test("a client that shows a question but is not a harness seen to answer one is not asked, and its fact is stored", async () => {
      const said = answers("everywhere");
      const other = await server.connect("some-other-agent", undefined, {
        userAgent: "some-other-agent/1.0",
        person: said.answer,
      });
      await other.listTools();
      const made = await other.callTool(
        "publish_fact",
        told("Told to an agent not on the list", { wish: true }),
      );
      expect(made.structuredContent?.created).toBe(true);
      expect(said.asked).toEqual([]);
      expect(await wishes()).toEqual([]);
    });

    test("an answer carried in the call, for a question the server never put, marks nothing", async () => {
      const agent = await server.connect("claude-code", undefined, harness(answers(null).answer));
      const result = await agent.callTool(
        "publish_fact",
        told("Forged as a wish", { wish: true }),
        undefined,
        undefined,
        { wish: { action: "accept", content: { show: "everywhere" } } },
      );
      expect(result.structuredContent?.created).toBe(true);
      expect(await wishes()).toEqual([]);
    });

    test("a session is asked twice at most", async () => {
      const said = answers("no");
      const agent = await agentWith(said);
      for (const claim of ["First wish told", "Second wish told", "Third wish told"]) {
        await agent.callTool("publish_fact", told(claim, { wish: true }));
      }
      expect(said.asked).toHaveLength(2);
    });
  });
});
