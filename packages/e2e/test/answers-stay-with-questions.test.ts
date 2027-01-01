/**
 * What a hook's turns come to when a prompt and its answer are sent apart. Within a session an
 * answer goes to the newest question with none, or is kept alone. A pause that parts the two
 * into two sessions does not part them: the answer goes to its question's session, which is read
 * with it, once. Every other case here is as it was before, and each says what it stored.
 */
import { toolCaller } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import { FOUND, scripted, serverWith } from "./digest-world.ts";
import { describeUseCases } from "./use-case-world.ts";

const MINUTE = 60_000;

describeUseCases("a question and its answer stay together", (w) => {
  const { clock } = w;
  const turnsOf = async (conversationId: string) => {
    const { orgId, principalId } = w.owner;
    const sessions = await w.store.sessions.recent(orgId, principalId, 100);
    const own = sessions.filter((session) => session.conversationId === conversationId);
    const turns = await Promise.all(own.map((s) => w.store.sessions.turns(orgId, s.id)));
    return turns.map((each) => each.map((t) => [t.request, t.answer]));
  };

  const flatTurns = async (conversationId: string) => (await turnsOf(conversationId)).flat();

  test("conversations of one person at once take their own answers: one folder or two, one harness or two", async () => {
    const server = serverWith(w, scripted({}));
    const other = "github.com/acme/elsewhere";
    const ask = (
      client: string,
      id: string,
      project: string,
      side: Parameters<typeof server.turn>[0],
    ) => server.app.keepTurn(w.owner, { client, id, project }, side);
    const cases = [
      ["claude-code", "one", server.project],
      ["claude-code", "two", server.project],
      ["claude-code", "three", other],
      ["codex", "four", server.project],
      ["codex", "five", other],
    ] as const;
    for (const [client, id, project] of cases) {
      await toolCaller(
        server.app,
        w.owner,
        { name: client, version: null, conversationId: id },
        project,
      )("search_facts", { query: "queue" });
    }
    for (const [client, id, project] of cases)
      await ask(client, id, project, { request: `Q of ${id}` });
    clock.advance(MINUTE);
    for (const [client, id, project] of [...cases].reverse())
      expect(await ask(client, id, project, { answer: `A of ${id}` })).toBe(true);
    for (const [, id] of cases) expect(await turnsOf(id)).toEqual([[[`Q of ${id}`, `A of ${id}`]]]);
  });

  test("a pause between the question and its answer: the answer is on its question's session, which is read once with it", async () => {
    const runner = scripted({ extract: () => ({ facts: [] }) });
    const server = serverWith(w, runner);
    await server.call("search_facts", { query: "queue" });
    expect(await server.turn({ request: "Why twice?" })).toBe(true);
    clock.advance(30 * MINUTE);
    // A call of the conversation after the pause opens a session of its own.
    await server.call("search_facts", { query: "queue" });
    expect(await server.turn({ answer: FOUND })).toBe(true);
    expect(await flatTurns(server.conversationId)).toEqual([["Why twice?", FOUND]]);
    clock.advance(2 * 60 * MINUTE);
    await server.drain();
    const asked = runner.askedFor("digest.extract");
    expect(asked.filter((chore) => chore.material.includes("Why twice?"))).toHaveLength(1);
    expect(await flatTurns(server.conversationId)).toEqual([]);
  });

  test("a question worked on, a notice that is not kept, then the final answer: the pair, as before", async () => {
    const server = serverWith(w, scripted({}));
    await server.call("search_facts", { query: "queue" });
    await server.turn({ request: "WORKQ" });
    clock.advance(MINUTE);
    expect(await server.turn({ request: "   " })).toBe(false);
    clock.advance(MINUTE);
    expect(await server.turn({ answer: "FINAL" })).toBe(true);
    expect(await flatTurns(server.conversationId)).toEqual([["WORKQ", "FINAL"]]);
  });

  test("question, answer, notice, answer, notice, answer: as before, each answer kept", async () => {
    const server = serverWith(w, scripted({}));
    await server.call("search_facts", { query: "queue" });
    const step = async (side: Parameters<typeof server.turn>[0]) => {
      clock.advance(MINUTE);
      return server.turn(side);
    };
    await step({ request: "Q" });
    await step({ answer: "A1" });
    await step({ answer: "A2, to a notice" });
    await step({ answer: "A3, final" });
    expect(await flatTurns(server.conversationId)).toEqual([
      ["Q", "A1"],
      [null, "A2, to a notice"],
      [null, "A3, final"],
    ]);
  });

  test("an interrupted question takes the answer to a notice, as before", async () => {
    const server = serverWith(w, scripted({}));
    await server.call("search_facts", { query: "queue" });
    await server.turn({ request: "Q1, interrupted" });
    clock.advance(MINUTE);
    await server.turn({ request: "   " });
    clock.advance(MINUTE);
    expect(await server.turn({ answer: "A to the notice" })).toBe(true);
    expect(await flatTurns(server.conversationId)).toEqual([
      ["Q1, interrupted", "A to the notice"],
    ]);
  });

  test("an answer with no question kept at all is kept alone, as before", async () => {
    const server = serverWith(w, scripted({}));
    await server.call("search_facts", { query: "queue" });
    expect(await server.turn({ answer: FOUND })).toBe(true);
    expect(await flatTurns(server.conversationId)).toEqual([[null, FOUND]]);
  });

  test("two prompts sent before the first is answered, then two answers: both questions answered, as before", async () => {
    const server = serverWith(w, scripted({}));
    await server.call("search_facts", { query: "queue" });
    await server.turn({ request: "Q1" });
    clock.advance(MINUTE);
    await server.turn({ request: "Q2" });
    clock.advance(MINUTE);
    await server.turn({ answer: "A1" });
    clock.advance(MINUTE);
    await server.turn({ answer: "A2" });
    expect(await flatTurns(server.conversationId)).toEqual([
      ["Q2", "A1"],
      ["Q1", "A2"],
    ]);
  });

  test("a session ended between the question and its answer: the answer goes to the question, as a pause does (before, it was kept alone in a new session)", async () => {
    const server = serverWith(w, scripted({}));
    await server.call("search_facts", { query: "queue" });
    await server.turn({ request: "Q" });
    await server.note("Working on it.");
    const of = { client: "use-cases", id: server.conversationId, project: server.project };
    await server.app.endSession(w.owner, of);
    clock.advance(MINUTE);
    expect(await server.turn({ answer: FOUND })).toBe(true);
    expect(await flatTurns(server.conversationId)).toEqual([["Q", FOUND]]);
  });

  test("a question already given up and deleted when its answer comes: the answer is kept alone, and nothing is read twice", async () => {
    const runner = scripted({ extract: () => ({ facts: [] }) });
    const server = serverWith(w, runner);
    await server.call("search_facts", { query: "queue" });
    await server.turn({ request: "Lost question, 4f2a" });
    clock.advance(13 * 60 * MINUTE);
    await server.drain();
    expect(await flatTurns(server.conversationId)).toEqual([]);
    await server.call("search_facts", { query: "queue" });
    expect(await server.turn({ answer: FOUND })).toBe(true);
    expect(await flatTurns(server.conversationId)).toEqual([[null, FOUND]]);
    const before = runner.askedFor("digest.extract").length;
    clock.advance(2 * 60 * MINUTE);
    await server.drain();
    const asked = runner.askedFor("digest.extract").slice(before);
    expect(asked.filter((chore) => chore.material.includes("Lost question"))).toHaveLength(0);
  });
});
