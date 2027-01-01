/**
 * What a session's record holds beside sources others can open: the person's decision, cited to
 * their words and only to words they wrote; what they say of themself, kept in their own memory;
 * and what the agent gave them, cited to the agent's own words.
 */
import { expect, test } from "vitest";
import { candidate, FOUND, scripted, serverWith, type Script } from "./digest-world.ts";
import { describeUseCases } from "./use-case-world.ts";

const RULE = "from now on always use UTC in job logs";

const ASKED =
  "I'm Ana's godmother and she turns nine in May. Which books would she like? She has read every Narnia book twice.";
const GAVE =
  "For a reader like her I would start with **The Dark Is Rising**, then A Wizard of Earthsea, and keep The Hobbit for the summer.";

describeUseCases("what the model step writes of a person's decision", (w) => {
  test("a decision is cited to the person's words, with no file; words or a person the model made up leave it out", async () => {
    const runner = scripted({
      extract: () => ({
        facts: [
          candidate("Job logs always use UTC timestamps", [], "", "", RULE),
          candidate("Job logs never carry a zone", [], "", "", "never write a zone in a log"),
          candidate("Nobody deploys on Fridays", [
            '[{"kind":"person","who":"Priya, on call","quote":"never deploy on Fridays"}]',
          ]),
        ],
      }),
    });
    const server = serverWith(w, runner);
    await server.call("search_facts", { query: "how are job logs written" });
    const { orgId, id } = await server.session();
    await w.store.sessions.addTurn(orgId, id, {
      id: w.ids.uuid(),
      request: `Why is the refresh slow? Also, ${RULE}.`,
      answer: FOUND,
      at: w.clock.now(),
    });
    await server.end("Noted.");
    await server.drain();

    expect(server.reports[0]).toMatchObject({ written: 1, refused: { uncited: 2 } });
    const [fact] = await w.store.facts.list(w.scope, { project: server.project, limit: 10 });
    expect(fact?.claim).toBe("Job logs always use UTC timestamps");
    expect((await w.factOf(fact?.id ?? "")).citations).toEqual([
      {
        citation: { kind: "person", who: "you", quote: `Also, ${RULE}.` },
        class: "testimony",
        reason: "a person said so",
      },
    ]);
  });

  /** One session in a repository that says all of `ASKED` and `GAVE`, read by a model that proposes these. */
  async function read(
    facts: unknown[],
    judge?: Script["judge"],
    recorded: string[] = [],
    request = ASKED,
  ) {
    const server = serverWith(w, scripted({ extract: () => ({ facts }), ...(judge && { judge }) }));
    await server.call("search_facts", { query: "books" });
    for (const claim of recorded)
      await server.call("publish_fact", { claim, citations: "what the person said" });
    const { orgId, id } = await server.session();
    const turn = { id: w.ids.uuid(), request, answer: GAVE, at: w.clock.now() };
    await w.store.sessions.addTurn(orgId, id, turn);
    await server.end("Noted.");
    await server.drain();
    const kept = (project: string) => w.store.facts.list(w.scope, { project, limit: 50 });
    return { server, session: id, kept };
  }

  test("what the person says of themself is kept in their own memory and not in the repository's project", async () => {
    const told = "I'm Ana's godmother … she turns nine in May";
    const about = { ...candidate("Their godchild Ana turns nine in May", [], "", "", told) };
    const { server, session, kept } = await read([{ ...about, about: "person" }]);

    expect(server.reports[0]).toMatchObject({ written: 1 });
    expect(await kept(server.project)).toEqual([]);
    const [fact] = await kept("me");
    expect(fact).toMatchObject({ claim: about.claim, digestSession: session });
    expect((await w.factOf(fact?.id ?? "")).citations).toMatchObject([
      {
        citation: {
          kind: "person",
          who: "you",
          quote: "I'm Ana's godmother and she turns nine in May.",
        },
      },
    ]);
  });

  /** Who the model says spoke, whose life it says the fact is about, and what of it is kept where. */
  let notes = 0;
  async function passedOnBy(
    said_by: string,
    about: "person" | "work",
    request: string,
    told = "I'm moving to Porto in May.",
  ) {
    // Its own claim each time: the person's memory outlives a session, and a fact said again is not kept twice.
    const claim = `Marta is moving to Porto in May, note ${++notes}`;
    const { server, kept } = await read(
      [{ ...candidate(claim, [], "", "", told), said_by, about }],
      undefined,
      [],
      request,
    );
    const places = { me: await kept("me"), project: await kept(server.project) };
    const at = async (place: "me" | "project") => {
      const fact = places[place].find((one) => one.claim === claim);
      return fact === undefined
        ? null
        : (await w.factOf(fact.id)).citations.map((entry) => entry.citation);
    };
    return { me: await at("me"), project: await at("project") };
  }
  const CHAT = "Keep this chat for me.\nMarta: I'm moving to Porto in May.\nBea: Good for you!";

  test("anybody's private life is kept in the person's own memory, whoever is said to have said it", async () => {
    for (const said_by of ["Marta", "", "a", "Bea", "Beatriz"])
      expect(await passedOnBy(said_by, "person", CHAT)).toMatchObject({
        me: [{ kind: expect.any(String) as string }],
        project: null,
      });
  });

  test("somebody else's words about the work stay with the project, cited by the name they stand under", async () => {
    expect(await passedOnBy("marta", "work", CHAT)).toEqual({
      me: null,
      project: [
        {
          kind: "observation",
          text: "Marta's words, passed on in the session: Marta: I'm moving to Porto in May.",
        },
      ],
    });
  });

  test("a talk itself names who spoke where the model does not, unless the words run over two speakers", async () => {
    const talk = `${CHAT}\nMarta: Thanks!\nBea: See you.`;
    expect((await passedOnBy("", "work", talk)).project).toMatchObject([
      {
        text: expect.stringMatching(/^Marta's words, passed on in the session: Marta: /) as string,
      },
    ]);
    const both = talk.replace(
      "Marta: I'm moving to Porto in May.",
      "Marta: I'm moving\nBea: to Porto in May.",
    );
    expect(
      (await passedOnBy("", "work", both, "I'm moving … to Porto in May")).project,
    ).toMatchObject([
      { text: expect.stringMatching(/^words in the session, whose is not clear: /) as string },
    ]);
  });

  test("a name alone before words is the person's quote with that name in it, unless the model gives that name", async () => {
    for (const said_by of ["", "a", "Bea", "Beatriz"])
      expect((await passedOnBy(said_by, "work", CHAT)).project).toEqual([
        { kind: "person", who: "you", quote: "Marta: I'm moving to Porto in May." },
      ]);
  });

  test("a rule the person gives after a log is theirs, and none of the log's", async () => {
    const log = "ERROR: disk full\nINFO: retrying\nERROR: disk full";
    for (const between of ["\n", "\n\n", "\nAlso, "])
      expect(
        (await passedOnBy("", "work", `${log}${between}${RULE}.`, RULE)).project,
      ).toMatchObject([
        { kind: "person", who: "you", quote: expect.stringContaining(RULE) as string },
      ]);
  });

  test("a fact that does not say whom it is about is kept where nobody else reads", async () => {
    const bare = { claim: "Ana's godparent is ill", told: "she turns nine in May" };
    const { server, kept } = await read([bare]);
    expect(await kept(server.project)).toEqual([]);
    expect((await kept("me")).map((fact) => fact.claim)).toContain(bare.claim);
  });

  test("what the person says of themself is judged against their own memory", async () => {
    const claim = "Ana, their godchild, has read every Narnia book twice";
    const told = "She has read every Narnia book twice.";
    const earlier = await w.plain("publish_fact", { project: "me", claim, citations: "a photo" });
    const again = "The person's godchild Ana has read every Narnia book twice";
    const { server, kept } = await read(
      [{ ...candidate(again, [], "", "", told), about: "person" }],
      ({ pairs }) => ({ verdicts: pairs.map(({ n }) => ({ n, verdict: "same" })) }),
    );

    expect(server.reports[0]).toMatchObject({ written: 0, refused: { repeat: 1 } });
    expect((await kept("me")).filter((fact) => fact.claim?.includes("Narnia"))).toMatchObject([
      { id: earlier.id },
    ]);
  });

  test("what the agent recorded in the project is not said again in the person's own memory", async () => {
    const told = "She has read every Narnia book twice.";
    const claims = ["Ana owns the Narnia books", "The godchild has finished Narnia two times"];
    const { server, kept } = await read(
      claims.map((claim) => ({ ...candidate(claim, [], "", "", told), about: "person" })),
      ({ pairs }) => ({
        verdicts: pairs.map(({ n, a, b }) => ({
          n,
          verdict:
            a === claims[1] && b === "The godchild has read Narnia two times"
              ? "same"
              : "different",
        })),
      }),
      ["Ana owns the Narnia books.", "The godchild has read Narnia two times"],
    );

    expect(server.reports[0]).toMatchObject({ written: 0, refused: { repeat: 2 } });
    expect(await kept(server.project)).toHaveLength(2);
  });

  test("what the agent gave the person is cited to the agent's own words, and only to words it wrote", async () => {
    const answered = "start with The Dark Is Rising, then A Wizard of Earthsea";
    const claim = "The agent recommended The Dark Is Rising, then A Wizard of Earthsea, for Ana";
    const { server, kept } = await read([
      { ...candidate(claim, []), answered },
      { ...candidate("The agent recommended Matilda", []), answered: "I would start with Matilda" },
      { ...candidate("The agent chose from a file", ["src/books.ts"]), answered },
    ]);

    expect(server.reports[0]).toMatchObject({ written: 1, refused: { uncited: 2 } });
    const facts = await kept(server.project);
    expect(facts.map((fact) => fact.claim)).toEqual([claim]);
    expect((await w.factOf(facts[0]?.id ?? "")).citations).toEqual([
      {
        citation: {
          kind: "observation",
          text: `the agent's answer in the session: For a reader like her I would ${answered}, and keep The Hobbit for the summer.`,
        },
        class: "testimony",
        reason: "a local observation",
      },
    ]);
  });
});
