/**
 * What a person shows of what they told their agent in a shared project, several at once and with
 * their own say over the quotes: the list of what is theirs and not shown, what one act shows, and
 * that no road the group has holds a quote its person did not release, while the person's own copy
 * keeps every word.
 */
import {
  exportMarkdown,
  exportMine,
  factDetail,
  listFacts,
  listShowable,
  scopeOf,
  showFact,
  showFacts,
  correctFact,
  createApp,
  createTokenIdentity,
  takeBackFact,
  type Caller,
} from "@uketsugi/core";
import { toolCaller } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import { sharedWorld } from "./sharing-world.ts";
import { CLIENT, describeUseCases } from "./use-case-world.ts";

const P = (name: string): string => `github.com/acme/many-${name}`;
const EVERYONE = "everyone in your organization";
/** What a person says in passing: the claim leaves the reason out, the quote holds it. */
const REASON = "my mother is in chemotherapy, so Tuesdays are hers";
const QUOTE = `We keep Tuesdays free, ${REASON}, and the rest is flexible`;

const told = (claim: string, quote = QUOTE) => ({
  claim,
  citations: [{ kind: "person", who: "Ann", quote }],
});

describeUseCases("showing several facts at once", (w) => {
  const s = sharedWorld(w);

  async function shared(project: string) {
    await s.choose(s.ann, project, "shared");
    await s.choose(s.bob, project, "shared");
    return s.calls(s.ann, project);
  }

  const bobReads = async (project: string, id: string) =>
    (await s.calls(s.bob, project)("search_facts", { id })).facts.find((fact) => fact.id === id);

  test("the list holds what is theirs and not shown, each with its words, and not what the group reads or nobody may show", async () => {
    const project = P("list");
    const ann = await shared(project);
    const one = await ann("publish_fact", told("Tuesdays are kept free"));
    const two = await ann("publish_fact", told("The bins go out on Thursday"));
    const phone = await ann("publish_fact", told("Call the plumber on +1 415 555 2671"));
    const read = await ann("publish_fact", {
      claim: "Greetings are cut at 200 characters",
      citations: ["src/greet.ts:10"],
    });
    const hunch = await ann("publish_fact", {
      claim: "The portal feels slow",
      citations: [{ kind: "observation", text: "looked slow" }],
    });

    const { group, facts } = await listShowable(s.ports, s.ann, { project });

    expect(group).toBe(EVERYONE);
    expect(facts.map((fact) => fact.id).sort()).toEqual([one.id, two.id, phone.id].sort());
    expect(facts.map((fact) => fact.id)).not.toContain(read.id);
    expect(facts.map((fact) => fact.id)).not.toContain(hunch.id);
    const first = facts.find((fact) => fact.id === one.id);
    expect(first).toMatchObject({ because: "no_source", look_first: false });
    expect(first?.showing.said.claim).toBe("Tuesdays are kept free");
    expect(JSON.stringify(first?.showing.said.citations)).toContain(REASON);
    // A number is shown only when it is looked at: it is marked, and not in a choice of all.
    expect(facts.find((fact) => fact.id === phone.id)).toMatchObject({
      because: "no_source",
      look_first: true,
      showing: { holds_contact: true },
    });
    // Nothing of Ann's is listed for Bob, and nothing is shown by listing.
    expect((await listShowable(s.ports, s.bob, { project })).facts).toEqual([]);
    expect(await bobReads(project, one.id)).toBeUndefined();
  });

  test("a private project lists nothing to show and names no group", async () => {
    const project = P("private");
    await s.calls(s.ann, project)("publish_fact", told("Tuesdays are kept free"));
    expect(await listShowable(s.ports, s.ann, { project })).toEqual({ group: null, facts: [] });
  });

  test("one act shows all they chose, and a fact that changed since the list is not shown and says so", async () => {
    const project = P("many");
    const ann = await shared(project);
    const made = [];
    for (const claim of [
      "Tuesdays are kept free",
      "The bins go out on Thursday",
      "Rent is due on the 1st",
    ]) {
      made.push(await ann("publish_fact", told(claim)));
    }
    const { facts } = await listShowable(s.ports, s.ann, { project });
    const [a, b, c] = made;
    // The third changes after the list was read.
    await correctFact(s.ports, s.ann, c?.id ?? "", { claim: "Rent is due on the 5th" });

    const result = await showFacts(s.ports, s.ann, {
      facts: facts.map((fact) => ({ id: fact.id, token: fact.showing.token })),
    });

    expect(result.shown.map((one) => one.id).sort()).toEqual([a?.id, b?.id].sort());
    expect(result.not_shown).toHaveLength(1);
    expect(result.not_shown[0]).toMatchObject({ id: c?.id });
    expect(result.not_shown[0]?.what).toContain("changed while you were reading it");
    expect(await bobReads(project, a?.id ?? "")).toBeDefined();
    expect(await bobReads(project, c?.id ?? "")).toBeUndefined();
    // What is left is listed again, with its new words.
    const rest = await listShowable(s.ports, s.ann, { project });
    expect(rest.facts.map((fact) => fact.id)).toEqual([c?.id]);
    expect(rest.facts[0]?.showing.said.claim).toBe("Rent is due on the 5th");
  });

  /** Everything Bob can reach of a fact in a project, by every road there is, as one text. */
  async function whatBobCanReach(project: string, id: string): Promise<string> {
    const bob = s.calls(s.bob, project);
    w.clock.advance(11 * 60 * 1000);
    const parts = [
      await bob("search_facts", { id }),
      await bob("search_facts", { query: "Tuesdays free" }),
      await listFacts(s.ports, s.bob, { project, limit: 50 }),
      await listFacts(s.ports, s.bob, { project, limit: 50, q: "Tuesdays" }),
      await factDetail(s.ports, s.bob, id),
      await exportMarkdown(s.ports, s.bob, project),
      await exportMine(s.ports, s.bob),
    ];
    return JSON.stringify(parts);
  }

  /** What the logs of the group and of the person's own audience hold about a fact. */
  async function whatIsLogged(who: Caller, id: string): Promise<string> {
    const audiences = who.groups.concat({ id: who.privateAudienceId, name: "own" });
    return JSON.stringify(await Promise.all(audiences.map((g) => s.logged(g.id, id))));
  }

  /** What the person's own copy holds of the fact, by every road they have to it. */
  async function whatAnnHolds(project: string, id: string): Promise<string> {
    const fact = await s.ports.store.facts.get(scopeOf(s.ann), id);
    const behind = await s.ports.store.facts.behind(scopeOf(s.ann), id);
    return JSON.stringify([
      fact,
      behind,
      (await factDetail(s.ports, s.ann, id)).fact,
      await exportMarkdown(s.ports, s.ann, project),
    ]);
  }

  /** The words of a fact the person is offered, for the act that shows it. */
  async function offeredOf(project: string, id: string) {
    const { facts } = await listShowable(s.ports, s.ann, { project });
    const offered = facts.find((fact) => fact.id === id);
    if (offered === undefined) throw new Error("the fact is not offered");
    return offered.showing;
  }

  /** What the fact's own page offers its person now. */
  async function pageShowing(id: string) {
    return (await factDetail(s.ports, s.ann, id)).showing;
  }

  /** A fact of Ann's, told with the quote, in a shared project, and what its page offers. */
  async function offered(name: string) {
    const project = P(name);
    const ann = await shared(project);
    const made = await ann("publish_fact", told("Tuesdays are kept free"));
    return { project, made, showing: await offeredOf(project, made.id) };
  }

  test("the roads do reach a quote that is released as it was: what a kept-back quote is missing from is not for want of looking", async () => {
    const { project, made, showing } = await offered("whole");
    await showFacts(s.ports, s.ann, {
      facts: [{ id: made.id, token: showing.token, quotes: [{ words: 0, citation: 0 }] }],
    });
    const reached = await whatBobCanReach(project, made.id);
    expect(reached).toContain("chemotherapy");
    expect((await bobReads(project, made.id))?.citations[0]?.quote_cut).toBeUndefined();
  });

  test("shown with no choice about its quote, the fact is read and its quote is in no road the group has", async () => {
    const { project, made, showing } = await offered("kept");
    expect(JSON.stringify(showing)).toContain(REASON);
    expect(showing.words).toBe("withheld");

    const result = await showFacts(s.ports, s.ann, {
      facts: [{ id: made.id, token: showing.token }],
    });

    expect(result.shown).toEqual([{ id: made.id, shown: "fact" }]);
    const reached = await whatBobCanReach(project, made.id);
    expect(reached).toContain("Tuesdays are kept free");
    for (const word of ["chemotherapy", "Tuesdays are hers", "flexible"]) {
      expect(reached).not.toContain(word);
    }
    const read = await bobReads(project, made.id);
    expect(read?.citations[0]).toMatchObject({ kind: "person", quote_cut: "left_out" });
    expect(read?.citations[0]?.quote).toBeUndefined();
    const text = (await s.calls(s.bob, project)("search_facts", { id: made.id })).text;
    expect(text).toContain("the words were left out by the person who said them");
    expect(await whatIsLogged(s.ann, made.id)).not.toContain("chemotherapy");
  });

  test("the person's own copy keeps every word of a quote the group does not read, on every road they have", async () => {
    const project = P("own");
    const ann = await shared(project);
    const kept = "my brother is in hospital, so I leave early on Fridays";
    const made = await ann("publish_fact", told("Fridays are short", kept));
    const showing = await offeredOf(project, made.id);
    await showFacts(s.ports, s.ann, { facts: [{ id: made.id, token: showing.token }] });

    expect(await whatAnnHolds(project, made.id)).toContain(kept);
    expect(JSON.stringify(await exportMine(s.ports, s.ann))).toContain(kept);
    expect(JSON.stringify(await exportMine(s.ports, s.bob))).not.toContain(kept);
    expect(await whatBobCanReach(project, made.id)).not.toContain("hospital");
    expect(
      (await s.calls(s.ann, project)("search_facts", { id: made.id })).facts[0]?.citations[0],
    ).toMatchObject({ quote: kept });
  });

  test("the fact is found by meaning as a model makes it, with the quote not read, and the quote is not what finds it", async () => {
    const { project, made, showing } = await offered("meaning");
    const model = { ...s.ports, embedder: w.embedder };
    await w.runJobs(model);
    await showFacts(model, s.ann, { facts: [{ id: made.id, token: showing.token }] });
    await w.runJobs(model);
    const bob = toolCaller(
      createApp({ ...model, identity: createTokenIdentity(model) }),
      s.bob,
      CLIENT,
      project,
    );

    const byWords = await bob("search_facts", { query: "Tuesdays are kept free" });
    const byQuote = await bob("search_facts", { query: "chemotherapy mother" });

    expect(byWords.facts.map((fact) => fact.id)).toContain(made.id);
    expect(byQuote.facts.map((fact) => fact.id)).not.toContain(made.id);
    expect(JSON.stringify([byWords, byQuote])).not.toContain("chemotherapy");
  });

  test("a quote shortened keeps only the stretches kept, in order, and says it was shortened; the rest leaves the person's copy too", async () => {
    const { project, made, showing } = await offered("shortened");

    const result = await showFacts(s.ports, s.ann, {
      facts: [
        {
          id: made.id,
          token: showing.token,
          quotes: [
            { words: 0, citation: 0, quote: "We keep Tuesdays free … the rest is flexible" },
          ],
        },
      ],
    });

    expect(result.shown).toHaveLength(1);
    expect(await whatBobCanReach(project, made.id)).not.toContain("chemotherapy");
    expect((await bobReads(project, made.id))?.citations[0]).toMatchObject({
      quote: "We keep Tuesdays free … the rest is flexible",
      quote_cut: "shortened",
    });
    expect(await whatAnnHolds(project, made.id)).not.toContain("chemotherapy");
  });

  test("a text that is not stretches of what was said, or points at no quote, shows nothing and says so", async () => {
    const { project, made, showing } = await offered("refused");
    const { token } = showing;
    const quotes = [
      [{ words: 0, citation: 0, quote: "We keep Tuesdays free, and my mother is well" }],
      [{ words: 0, citation: 0, quote: "the rest is flexible … We keep Tuesdays free" }],
      [{ words: 0, citation: 0, quote: "  " }],
      [{ words: 0, citation: 3 }],
      [{ words: 2, citation: 0 }],
    ];
    for (const one of quotes) {
      const result = await showFacts(s.ports, s.ann, {
        facts: [{ id: made.id, token, quotes: one }],
      });
      expect(result.shown).toEqual([]);
      expect(result.not_shown).toHaveLength(1);
    }
    expect(await bobReads(project, made.id)).toBeUndefined();
    // Nothing was cut either: the words are still there to decide on.
    expect(await whatAnnHolds(project, made.id)).toContain(QUOTE);
    await expect(
      showFact(s.ports, s.ann, made.id, { token, quotes: [{ words: 0, citation: 5 }] }),
    ).rejects.toThrow("holds no words of a person");
  });

  test("the quote of a duplicate merged into a fact is kept back too, and released only when it is chosen", async () => {
    const project = P("merged");
    await s.choose(s.bob, project, "shared");
    const ann = s.calls(s.ann, project);
    const word = { kind: "person", who: "Ann", quote: QUOTE };
    const first = await ann("publish_fact", {
      claim: "Tuesdays are kept free (merged)",
      citations: [word],
    });
    w.clock.advance(1_000);
    const second = await ann("publish_fact", {
      claim: "tuesdays are kept free (merged).",
      citations: ["docs/house.md:3", word],
    });
    await w.runJobs(s.ports);
    await s.choose(s.ann, project, "shared");
    const showing = await offeredOf(project, second.id);
    expect(showing.merged).toHaveLength(1);

    const result = await showFacts(s.ports, s.ann, {
      facts: [{ id: second.id, token: showing.token }],
    });

    expect(result.shown).toHaveLength(1);
    expect(await whatBobCanReach(project, second.id)).not.toContain("chemotherapy");
    expect(await whatAnnHolds(project, second.id)).toContain("chemotherapy");
    expect(await whatAnnHolds(project, first.id)).toContain("chemotherapy");
  });

  test("a quote released once is kept back again when the fact is taken back or corrected and shown again", async () => {
    const { project, made, showing } = await offered("again");
    await showFacts(s.ports, s.ann, {
      facts: [{ id: made.id, token: showing.token, quotes: [{ words: 0, citation: 0 }] }],
    });
    expect(await whatBobCanReach(project, made.id)).toContain("chemotherapy");

    await takeBackFact(s.ports, s.ann, made.id);
    const again = await offeredOf(project, made.id);
    expect(again.words).toBe("withheld");
    await showFacts(s.ports, s.ann, { facts: [{ id: made.id, token: again.token }] });
    expect(await whatBobCanReach(project, made.id)).not.toContain("chemotherapy");

    // A correction ends what was shown; shown again with no choice, it keeps the quote back.
    await takeBackFact(s.ports, s.ann, made.id);
    const once = await offeredOf(project, made.id);
    await showFacts(s.ports, s.ann, {
      facts: [{ id: made.id, token: once.token, quotes: [{ words: 0, citation: 0 }] }],
    });
    await correctFact(s.ports, s.ann, made.id, { claim: "Wednesdays are kept free" });
    const corrected = (await listShowable(s.ports, s.ann, { project })).facts[0];
    expect(corrected?.showing.words).toBe("withheld");
    await showFacts(s.ports, s.ann, {
      facts: [{ id: corrected?.id ?? "", token: corrected?.showing.token ?? "" }],
    });
    expect(await whatBobCanReach(project, corrected?.id ?? "")).not.toContain("chemotherapy");
  });

  test("a quote kept back is released later, from the fact's own page, and a second act that read the page before is told the fact is shown already", async () => {
    const { project, made, showing } = await offered("later");
    const stale = showing.token;
    await showFacts(s.ports, s.ann, { facts: [{ id: made.id, token: stale }] });
    expect(await whatBobCanReach(project, made.id)).not.toContain("chemotherapy");

    // The page, read again, offers the words kept back and the way back.
    const page = await pageShowing(made.id);
    expect(page).toMatchObject({ state: "shown", words: "withheld" });
    const second = await showFacts(s.ports, s.ann, { facts: [{ id: made.id, token: stale }] });
    expect(second.shown).toEqual([]);
    expect(second.not_shown[0]?.what).toBe("This fact is shown already, without its words.");

    const later = await showFact(s.ports, s.ann, made.id, {
      token: page?.token ?? "",
      quotes: [{ words: 0, citation: 0, quote: "We keep Tuesdays free" }],
    });

    expect(later).toEqual({ id: made.id, shown: "words" });
    const reached = await whatBobCanReach(project, made.id);
    expect(reached).toContain("We keep Tuesdays free");
    expect(reached).not.toContain("chemotherapy");
    expect((await bobReads(project, made.id))?.citations[0]).toMatchObject({
      quote: "We keep Tuesdays free",
      quote_cut: "shortened",
    });
    const third = await showFacts(s.ports, s.ann, { facts: [{ id: made.id, token: stale }] });
    expect(third.not_shown[0]?.what).toBe("This fact is shown already, with its words.");
    expect((await pageShowing(made.id))?.words).toBe("shown");
  });

  test("a fact shown with its words first and cut by a second act that read the page before is told it is shown already, with its words", async () => {
    const { project, made, showing } = await offered("order");
    const first = showFact(s.ports, s.ann, made.id, {
      token: showing.token,
      quotes: [{ words: 0, citation: 0 }],
    });
    await first;
    const second = await showFacts(s.ports, s.ann, {
      facts: [
        {
          id: made.id,
          token: showing.token,
          quotes: [{ words: 0, citation: 0, quote: "We keep Tuesdays free" }],
        },
      ],
    });
    expect(second.not_shown[0]?.what).toBe("This fact is shown already, with its words.");
    expect(await whatAnnHolds(project, made.id)).toContain(QUOTE);
    expect((await bobReads(project, made.id))?.citations[0]?.quote).toBe(QUOTE);
  });

  test("the same fact named twice is shown once and counted once", async () => {
    const { made, showing } = await offered("twice");
    const one = { id: made.id, token: showing.token };

    const result = await showFacts(s.ports, s.ann, { facts: [one, one] });

    expect(result).toEqual({ shown: [{ id: made.id, shown: "fact" }], not_shown: [] });
  });

  test("a fact that is not theirs, or that nobody made, is an entry in not_shown in the same words, and the rest are shown", async () => {
    const project = P("foreign");
    const ann = await shared(project);
    const mine = await ann("publish_fact", told("Tuesdays are kept free"));
    const bobs = await s.calls(s.bob, project)("publish_fact", told("The bins go out on Thursday"));
    const showing = await offeredOf(project, mine.id);
    const nobody = "00000000-0000-7000-8000-00000000dead";

    const result = await showFacts(s.ports, s.ann, {
      facts: [
        { id: bobs.id, token: "x" },
        { id: nobody, token: "x" },
        { id: mine.id, token: showing.token },
      ],
    });

    expect(result.shown).toEqual([{ id: mine.id, shown: "fact" }]);
    const said = (id: string) => result.not_shown.find((one) => one.id === id)?.what ?? "";
    expect(said(bobs.id)).toBe(said(nobody).replace(nobody, bobs.id));
    expect(said(nobody)).toContain(nobody);
    expect(said(nobody)).toContain("visible to you");
  });
});
