/**
 * The model step on a server with several people. What is sent to a provider leaves the machine,
 * and only whoever runs the server agreed to that by configuring a model: nobody else's sessions
 * are read, and nobody else's facts are put to the model, shared or not.
 */
import {
  createApp,
  removePerson,
  SESSION_IDLE_MS,
  createTokenIdentity,
  createWorker,
  MemoryMoved,
  scopeOf,
  servedByModel,
  type Caller,
  type CorePorts,
} from "@uketsugi/core";
import { toolCaller } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import { candidate, FOUND, scripted, type Script } from "./digest-world.ts";
import { sharedWorld } from "./sharing-world.ts";
import { CLIENT, describeUseCases } from "./use-case-world.ts";

describeUseCases("the model step among several people", (w) => {
  const s = sharedWorld(w);
  const project = "github.com/acme/digest-shared";

  /** A model as Ann, who runs the server, configured it: it serves her and nobody else. */
  const annsModel = (script: Script) =>
    scripted(script, (person) => person.principalId === s.ann.principalId);

  /** A server of Ann's and Bob's with a scripted model, each one's calls on it and its worker. */
  function served(runner: ReturnType<typeof scripted>) {
    // No listener for what a reading did: it is read all the same.
    const worker = createWorker({ ...w.portsWith(w.embedder), runner });
    const ports: CorePorts = { ...w.portsWith(w.embedder), runner, store: worker.store };
    const app = createApp({ ...ports, identity: createTokenIdentity(ports) });
    return {
      ports,
      app,
      calls: (who: Caller) => toolCaller(app, who, CLIENT, project),
      async end(who: Caller, text: string) {
        const conversation = { client: CLIENT.name, id: `of-${who.displayName}`, project };
        await app.noteSession(who, conversation, text);
        await app.endSession(who, conversation);
      },
      async drain() {
        while ((await worker.drain()) > 0);
      },
    };
  }

  test("only the sessions of whoever runs the server are read: another person's text is sent nowhere", async () => {
    const runner = annsModel({
      extract: () => ({ facts: [candidate("Retries live in the queue", ["src/queue/retry.ts"])] }),
    });
    const server = served(runner);
    expect(await servedByModel(server.ports, s.ann)).toBe(true);
    expect(await servedByModel(server.ports, s.bob)).toBe(false);
    expect(await servedByModel(w.portsWith(null), s.ann)).toBe(false);

    await server.calls(s.bob)("publish_fact", {
      claim: "Bob's deploy notes are in the wiki",
      citations: "docs/deploy.md:1",
    });
    await server.end(s.bob, `Bob's private findings. ${FOUND}`);
    // Had he turned on sending each turn, the server would keep none of it: no model reads his.
    const his = { client: CLIENT.name, id: "of-bob", project };
    expect(await server.app.keepTurn(s.bob, his, { answer: `Bob's turn. ${FOUND}` })).toBe(false);
    await server.drain();
    expect(runner.asked).toEqual([]);
    const [mine] = await w.store.sessions.recent(s.bob.orgId, s.bob.principalId, 1);
    expect(mine).toMatchObject({ digestedAt: null, modelTokens: { input: 0, output: 0 } });
    expect(await w.store.jobs.counts(w.clock.now())).toMatchObject({ waiting: 0, dead: 0 });

    await server.end(s.ann, FOUND);
    await server.drain();
    expect(runner.askedFor("digest.extract")).toHaveLength(1);
    expect(runner.asked.map((chore) => chore.material).join("\n")).not.toContain("Bob");
  });

  test("a model's fact stays its person's own until they check it, and is put only against that person's facts", async () => {
    const theirs = "The webhook queue retries a failed delivery five times";
    const runner = annsModel({
      extract: () => ({
        facts: [
          candidate("A failed delivery is retried five times by the webhook queue", [
            "src/queue/retry.ts",
          ]),
        ],
      }),
      judge: ({ pairs }) => ({ verdicts: pairs.map(({ n }) => ({ n, verdict: "same" })) }),
    });
    const server = served(runner);
    await s.choose(s.ann, project, "shared");
    await s.choose(s.bob, project, "shared");
    const held = await server.calls(s.bob)("publish_fact", {
      claim: theirs,
      citations: "docs/queue.md:12",
    });
    expect(held.audience).toBe("shared");
    await server.drain();

    await server.end(s.ann, FOUND);
    await server.drain();
    // Bob's fact says the same and Ann can read it, but it is his text: the model was not shown it.
    expect(runner.askedFor("digest.judge")).toEqual([]);
    const page = await w.store.facts.list(scopeOf(s.ann), { project, limit: 10 });
    const written = page.find((fact) => fact.author === s.ann.principalId);
    expect(written?.digestSession).not.toBeNull();
    // A model's word is Ann's alone until she has checked it: Bob is shown nothing of it.
    expect(written).toMatchObject({ audienceId: s.ann.privateAudienceId });
    const unseen = await server.calls(s.bob)("search_facts", { query: "failed delivery retried" });
    expect(unseen.facts.map((fact) => fact.id)).not.toContain(written?.id);
    const hers = await server.calls(s.ann)("search_facts", { query: "failed delivery retried" });
    expect(hers.facts.find((fact) => fact.id === written?.id)).toMatchObject({
      audience: "private",
    });

    // Ann checks it, and it is shared, under her name, with the mark that a model wrote it.
    const checked = await server.calls(s.ann)("update_fact", {
      id: written?.id,
      confirm: { checked: "src/queue/retry.ts" },
    });
    expect(checked).toMatchObject({ status: "confirmed", audience: "shared" });
    const found = await server.calls(s.bob)("search_facts", { query: "failed delivery retried" });
    const view = found.facts.find((fact) => fact.id === written?.id);
    expect(view).toMatchObject({ author: "ann", audience: "shared" });
    expect(view?.from_session).toMatch(/^s-/);
  });

  test("a person the model stops serving after their reading was armed is not read, and is again once it serves them", async () => {
    let serving = true;
    const runner = scripted(
      {
        extract: () => ({
          facts: [candidate("Retries live in the queue", ["src/queue/retry.ts"])],
        }),
      },
      () => serving,
    );
    const server = served(runner);
    await server.end(s.ann, FOUND);
    serving = false;
    await server.drain();
    expect(runner.asked).toEqual([]);
    expect(await w.store.jobs.counts(w.clock.now())).toMatchObject({ waiting: 0, dead: 0 });
    serving = true;
    await server.end(s.ann, FOUND);
    await server.drain();
    expect(runner.askedFor("digest.extract")).toHaveLength(1);
  });

  test("a person the model stops serving while their long session is read has no further call carry their words, and no fact is written from what came back", async () => {
    let serving = true;
    const runner = scripted(
      {
        extract: () => {
          // The person says no while the first of the session's three chores is with the provider.
          serving = false;
          return { facts: [candidate("The long session found this", ["src/queue/retry.ts"])] };
        },
      },
      () => serving,
    );
    const server = served(runner);
    const conversation = { client: CLIENT.name, id: "of-ann-long", project };
    // Six turns of 20,000 characters are three chores of 48,000.
    for (let n = 0; n < 6; n++) {
      await server.app.keepTurn(s.ann, conversation, {
        request: `ZXQ-LONG-${n} ${"q".repeat(3900)}`,
      });
      await server.app.keepTurn(s.ann, conversation, {
        answer: `${"a".repeat(15900)} ZXQ-ANS-${n}`,
      });
    }
    await server.app.noteSession(s.ann, conversation, FOUND);
    await server.app.endSession(s.ann, conversation);
    await server.drain();
    expect(runner.askedFor("digest.extract")).toHaveLength(1);
    expect(runner.asked.filter((chore) => chore.material.includes("ZXQ-LONG-")).length).toBe(1);
    const found = await server.calls(s.ann)("search_facts", { query: "queue retry" });
    expect(found.facts.map((fact) => fact.claim)).not.toContain("The long session found this");
    expect(await w.store.jobs.counts(w.clock.now())).toMatchObject({ waiting: 0, dead: 0 });
  });

  test("an answer that comes back after the person said no is thrown away: the one piece they sent writes no fact", async () => {
    let serving = true;
    const runner = scripted(
      {
        extract: () => {
          // The no comes while the only question is with the provider.
          serving = false;
          return { facts: [candidate("The one piece found this", ["src/queue/retry.ts"])] };
        },
      },
      () => serving,
    );
    const server = served(runner);
    await server.end(s.ann, FOUND);
    await server.drain();
    expect(runner.askedFor("digest.extract")).toHaveLength(1);
    const found = await server.calls(s.ann)("search_facts", { query: "queue retry" });
    expect(found.facts.map((fact) => fact.claim)).not.toContain("The one piece found this");
    expect(await w.store.jobs.counts(w.clock.now())).toMatchObject({ waiting: 0, dead: 0 });
  });

  test("a fact published by a person whose memory moved while the call ran is told as stored: it is there, and nothing says it was not written", async () => {
    const server = served(scripted({}));
    // The session has gone with the person when the model step is armed, as the store tells it.
    server.ports.store.jobs.armDigest = () => Promise.reject(new MemoryMoved());
    const said = await server.calls(s.ann)("publish_fact", {
      claim: "A fact that was written while the person moved",
      citations: "src/queue/retry.ts:1",
    });
    expect(said.created).toBe(true);
    const found = await server.calls(s.ann)("search_facts", {
      query: "written while the person moved",
    });
    expect(found.facts.map((fact) => fact.claim)).toContain(
      "A fact that was written while the person moved",
    );
  });

  test("a note, a question and an answer of a person whose memory moved while the call ran are told as kept: arming the model step alone was refused", async () => {
    const server = served(scripted({}));
    server.ports.store.jobs.armDigest = () => Promise.reject(new MemoryMoved());
    const conversation = { client: CLIENT.name, id: "of-ann-moving", project };
    expect(
      await server.app.keepTurn(s.ann, conversation, { request: `What failed? ${FOUND}` }),
    ).toBe(true);
    expect(
      await server.app.keepTurn(s.ann, conversation, { answer: `The delivery. ${FOUND}` }),
    ).toBe(true);
    await expect(server.app.noteSession(s.ann, conversation, FOUND)).resolves.not.toThrow();
    const [mine] = await w.store.sessions.recent(s.ann.orgId, s.ann.principalId, 1);
    expect(mine?.note).not.toBeNull();
  });

  const BOBS = "Why does Bob see webhooks arrive twice?";

  /** Bob's session with a turn kept and no job left for it: what a server stopped between two writes leaves. */
  async function bobWithUnarmedWords(server: ReturnType<typeof served>) {
    await server.calls(s.bob)("search_facts", { query: "how are webhooks retried" });
    const [session] = await w.store.sessions.recent(s.bob.orgId, s.bob.principalId, 1);
    if (session === undefined) throw new Error("Bob has no session");
    await w.store.sessions.addTurn(s.bob.orgId, session.id, {
      id: w.ids.uuid(),
      request: BOBS,
      answer: FOUND,
      at: w.clock.now(),
    });
    return session;
  }

  /** The sweep arms the session, and a pass once it is quiet deletes its turns, sending Bob's words nowhere. */
  async function expectDeletedUnread(
    runner: ReturnType<typeof scripted>,
    server: ReturnType<typeof served>,
    session: { id: string },
  ) {
    await server.drain();
    w.clock.advance(SESSION_IDLE_MS + 1);
    await server.drain();
    // Other sessions of the file may be read; Bob's words are sent to nobody.
    expect(runner.asked.some((chore) => chore.material.includes(BOBS))).toBe(false);
    expect(await w.store.sessions.turns(s.bob.orgId, session.id)).toEqual([]);
  }

  test("swept words of a person the model does not serve are deleted unread", async () => {
    const runner = annsModel({});
    const server = served(runner);
    const session = await bobWithUnarmedWords(server);
    await expectDeletedUnread(runner, server, session);
  });

  test("swept words of a person who was removed are deleted unread", async () => {
    const runner = scripted({});
    const server = served(runner);
    const session = await bobWithUnarmedWords(server);
    await removePerson(server.ports, s.ann, s.bob.principalId);
    await expectDeletedUnread(runner, server, session);
  });
});
