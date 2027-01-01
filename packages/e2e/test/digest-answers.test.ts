/**
 * An answer the model step cannot read is asked for again, within bounds; words kept for a
 * reading are read or deleted whatever happened between their keeping and the arming.
 */
import {
  AnswerError,
  MemoryMoved,
  ModelError,
  SESSION_IDLE_MS,
  SESSION_TOKENS,
} from "@uketsugi/core";
import { expect, test } from "vitest";
import { candidate, FOUND, scripted, serverWith } from "./digest-world.ts";
import { CLIENT, describeUseCases } from "./use-case-world.ts";

const broken = () => new AnswerError("the model's answer could not be read (SyntaxError)");
const THE_FACT = "Retries live in the queue";

describeUseCases("an answer that cannot be read", (w) => {
  const { clock } = w;
  /** A model that answers the first `unreadable` askings of a step with a broken answer. */
  function breaking(step: "extract" | "judge", unreadable: number) {
    let left = unreadable;
    const spoil = <T>(good: T): T | AnswerError => (left-- > 0 ? broken() : good);
    return scripted({
      extract: () =>
        step === "extract"
          ? spoil({ facts: [candidate(THE_FACT, ["src/queue/retry.ts"])] })
          : { facts: [candidate(THE_FACT, ["src/queue/retry.ts"])] },
      judge: () => (step === "judge" ? spoil({ verdicts: [] }) : { verdicts: [] }),
    });
  }

  const stored = async (server: ReturnType<typeof serverWith>) =>
    (await server.call("search_facts", { query: "queue retries" })).facts.filter(
      (fact) => fact.claim === THE_FACT,
    );

  test("is asked again, its tokens are counted each time, and the facts are stored once", async () => {
    const runner = breaking("extract", 1);
    const server = serverWith(w, runner);
    await server.call("search_facts", { query: "how are webhooks retried" });
    await server.end(FOUND);
    await server.drain();
    expect(runner.askedFor("digest.extract")).toHaveLength(2);
    expect(server.failures).toEqual([]);
    expect(await stored(server)).toHaveLength(1);
    // Both askings are counted: the failed one at the estimate, as no count came back with it.
    const [asking] = runner.askedFor("digest.extract");
    const one = (asking?.instructions.length ?? 0) + (asking?.material.length ?? 0);
    expect(server.reports[0]?.tokens.input).toBeGreaterThan(one);
    expect(server.reports[0]?.tokens.output).toBeGreaterThan(2_000);
  });

  test("a judgement that cannot be read is asked again as well, and nothing is stored twice", async () => {
    const runner = breaking("judge", 1);
    const server = serverWith(w, runner);
    await server.call("publish_fact", {
      claim: "The queue retries a failed delivery from its retry module",
      citations: "src/queue/retry.ts:1",
    });
    await server.end(FOUND);
    await server.drain();
    expect(runner.askedFor("digest.judge")).toHaveLength(2);
    expect(server.failures).toEqual([]);
    expect(await stored(server)).toHaveLength(1);
  });

  test("is asked three times in all, and then fails as a failure does", async () => {
    const runner = breaking("extract", 99);
    const server = serverWith(w, runner);
    await server.end(FOUND);
    await server.drain();
    expect(runner.askedFor("digest.extract")).toHaveLength(3);
    expect(server.failures).toHaveLength(1);
    expect(server.failures[0]).toBeInstanceOf(AnswerError);
    expect(await server.session()).toMatchObject({
      digestFailure: { reason: expect.stringContaining("could not be read") as unknown },
    });
  });

  test("is not asked again where the day's limit has no room for another asking", async () => {
    const runner = breaking("extract", 99);
    const server = serverWith(w, runner);
    // Room for the first asking and its closing questions, and not for a second beside it.
    const used = await w.store.sessions.spentSince(new Date(clock.now().getTime() - 86_400_000));
    runner.dailyTokens = used + 14_000;
    await server.end(FOUND);
    await server.drain();
    expect(runner.askedFor("digest.extract")).toHaveLength(1);
  });

  test("a choice of the next brief's facts that cannot be read is asked again as well", async () => {
    let unreadable = 1;
    const runner = scripted({
      choose: ({ facts }) =>
        unreadable-- > 0 ? broken() : { show: facts.slice(0, 2).map((fact) => fact.n) },
    });
    const server = serverWith(w, runner);
    for (let n = 1; n <= 40; n += 1) {
      const about = `Subsystem number ${n} keeps its settings in a file of its own and reloads them when the file changes`;
      await server.call("publish_fact", { claim: about, citations: `config/part-${n}.toml:1` });
      clock.advance(1000);
    }
    await server.end(FOUND);
    await server.drain();
    expect(runner.askedFor("digest.choose")).toHaveLength(2);
    expect(server.failures).toEqual([]);
    expect(server.reports.at(-1)).toMatchObject({ chose: true });
  });

  test("is not asked again where the session's own room has none for another asking", async () => {
    const runner = breaking("extract", 99);
    const server = serverWith(w, runner);
    await server.call("search_facts", { query: "how are webhooks retried" });
    const { orgId, id } = await server.session();
    // What earlier readings of this session cost: room for one asking and its closing questions.
    await w.store.sessions.spent(
      orgId,
      id,
      { input: SESSION_TOKENS - 14_000, output: 0 },
      clock.now(),
    );
    await server.end(FOUND);
    await server.drain();
    expect(runner.askedFor("digest.extract")).toHaveLength(1);
  });

  test("what the provider itself refuses is not asked again by this rule", async () => {
    const limited = new ModelError("the provider refused the call (status 429): slow down", true);
    const runner = scripted({ extract: () => limited });
    const server = serverWith(w, runner);
    await server.end(FOUND);
    await server.drain();
    expect(runner.askedFor("digest.extract")).toHaveLength(1);
  });
});

describeUseCases("words kept for a reading", (w) => {
  const { clock } = w;

  test("whose arming never happened are read once their session has gone silent", async () => {
    const runner = scripted({
      extract: () => ({ facts: [candidate(THE_FACT, ["src/queue/retry.ts"])] }),
    });
    const server = serverWith(w, runner);
    await server.call("search_facts", { query: "how are webhooks retried" });
    const { orgId, id } = await server.session();
    // The state a server killed between the two writes leaves: a turn, and no job.
    await w.store.sessions.addTurn(orgId, id, {
      id: w.ids.uuid(),
      request: "Why do webhooks arrive twice?",
      answer: FOUND,
      at: clock.now(),
    });
    await server.drain();
    expect(runner.asked).toEqual([]);
    clock.advance(SESSION_IDLE_MS + 1);
    await server.drain();
    expect(runner.askedFor("digest.extract")).toHaveLength(1);
    expect(await w.store.sessions.turns(orgId, id)).toEqual([]);
  });

  test("of a server whose model was taken away are deleted, not kept unread", async () => {
    const server = serverWith(w, undefined);
    await server.call("search_facts", { query: "how are webhooks retried" });
    const { orgId, id } = await server.session();
    await w.store.sessions.addTurn(orgId, id, {
      id: w.ids.uuid(),
      request: "Why do webhooks arrive twice?",
      answer: FOUND,
      at: clock.now(),
    });
    await server.drain();
    clock.advance(SESSION_IDLE_MS + 1);
    await server.drain();
    expect(await w.store.sessions.turns(orgId, id)).toEqual([]);
  });

  test("whose arming was refused because their person moved meanwhile are read", async () => {
    const runner = scripted({});
    const server = serverWith(w, runner);
    await server.call("search_facts", { query: "how are webhooks retried" });
    const { jobs } = server.ports.store;
    const arm = jobs.armDigest.bind(jobs);
    server.ports.store.jobs.armDigest = () => Promise.reject(new MemoryMoved());
    const conversation = {
      client: CLIENT.name,
      id: server.conversationId,
      project: server.project,
    };
    await server.app.keepTurn(w.owner, conversation, { request: `What failed? ${FOUND}` });
    await server.app.keepTurn(w.owner, conversation, { answer: `The delivery. ${FOUND}` });
    server.ports.store.jobs.armDigest = arm;
    await server.drain();
    clock.advance(SESSION_IDLE_MS + 1);
    await server.drain();
    expect(runner.askedFor("digest.extract")).toHaveLength(1);
  });
});
