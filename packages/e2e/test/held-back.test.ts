/**
 * A search holds a person's own finding back until the line that checks it has been run: an agent
 * that had the figure beside the check was seen to answer from it unchecked. Whoever cannot run
 * a line, and whatever no line can check, is given what it was always given.
 */
import { createApp, createTokenIdentity, SESSION_IDLE_MS } from "@uketsugi/core";
import { toolCaller } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import { sharedWorld } from "./sharing-world.ts";
import { CLIENT, describeUseCases, PROJECT } from "./use-case-world.ts";

/** A file of the set, which anyone with the repository can open. */
const CHECKABLE = "ledger/may.md:3";
const RESTS = { files: ["ledger/*.md"], commit: "a9ec4491" };
const question = "What does the boathouse cost a year?";
const claim = "The boathouse costs 10,642 euros a year";
const counted = { kind: "observation", text: "Added up to 10,642 from ledger/*.md" };
const detail = "Of the 10,642 the roof is 1,200.";

describeUseCases("a finding held back", (w) => {
  const s = sharedWorld(w);
  const fact = { claim, question, detail, citations: [CHECKABLE, counted], rests_on: RESTS };
  const publish = async (more: object = {}) =>
    (await w.plain("publish_fact", { ...fact, ...more })).id;
  const search = async () => w.plain("search_facts", { query: question, explain: true });

  test("a search says that it is stored, what it answers and how to check it, and nothing of what was found", async () => {
    const id = await publish();
    const { facts, message, explain } = await search();
    expect(facts).toMatchObject([{ id, held: true }]);
    expect(JSON.stringify([facts, message, explain])).not.toMatch(/10,642|1,200/);
    expect(facts[0]?.claim).toContain(question);
    expect(facts[0]?.check).toContain("git diff --stat --exit-code a9ec4491");
    expect(message).toMatch(/^1 fact below is stored and held back/);
    expect(message).not.toContain("nothing found");
  });

  /** The word a check's line prints where nothing changed, made as the shell makes it. */
  const wordOf = (check = "") => {
    const [, digits = "", letters = ""] =
      /UNCHANGED: (\d{6}) \| tr 0123456789 ([a-z]{10}) /.exec(check) ?? [];
    return [...digits].map((digit) => letters[Number(digit)]).join("");
  };

  test("a question that holds the figure of the finding is shown without it, and with every other", async () => {
    await publish({
      claim: "Swedish invoices take 25.5% since 3 May, for all 12 shops",
      question: "Why do the 7 Swedish invoices of 2026 take 25.5% and not 25%?",
      detail: undefined,
    });
    const { facts } = await w.plain("search_facts", { query: "Swedish invoices" });
    const shown = facts.find((one) => one.claim.includes("Swedish"))?.claim;
    expect(shown).toMatch(/Why do the 7 Swedish invoices of 2026 take …% and not 25%\?$/);
  });

  test("the finding is given, as settled and with nothing more to run, for the word its check prints", async () => {
    const id = await publish();
    const check = (await search()).facts[0]?.check;
    const word = `UNCHANGED: ${wordOf(check)}`;
    expect(check).not.toContain(word);
    const { facts, message } = await w.plain("search_facts", { unchanged: [id], word });
    expect(facts).toMatchObject([{ id, claim, detail }]);
    expect(facts[0]).not.toHaveProperty("check");
    expect(facts[0]).not.toHaveProperty("held");
    expect(message).toMatch(/^checked, nothing it rests on has changed/);
  });

  test("without that word it counts as changed, which is an answer and no error, and no other road gives it after", async () => {
    const id = await publish();
    const given = [];
    for (const word of [
      undefined,
      "UNCHANGED",
      "CHANGED: the finding no longer holds.",
      "qqqqqq",
    ]) {
      given.push(await w.plain("search_facts", { unchanged: [id], ...(word && { word }) }));
    }
    for (const { message } of given) expect(message).toMatch(/^not given: /);
    given.push(await search(), await w.plain("search_facts", { id }));
    const unable = await w.plain("search_facts", { id, unchecked: true });
    expect(unable.message).toMatch(/^not given: /);
    for (const { facts } of [...given, unable]) expect(facts).toMatchObject([{ id, held: true }]);
    expect(JSON.stringify([given, unable])).not.toMatch(/10,642|1,200/);
  });

  test("asked for by its id it is held back too, and given as unchecked to who cannot run a line", async () => {
    // A session that never said what a line printed.
    w.clock.advance(SESSION_IDLE_MS + 1);
    const id = await publish();
    const asked = await w.plain("search_facts", { id });
    expect(asked.facts).toMatchObject([{ id, held: true }]);
    expect(asked.message).toMatch(/^1 fact below is stored and held back/);
    const { facts, message } = await w.plain("search_facts", { id, unchecked: true });
    expect(facts).toMatchObject([{ claim, detail }]);
    expect(message).toMatch(/^not checked/);
  });

  test("in another folder than its own it is not given, by word or by id, and the folder is named", async () => {
    w.clock.advance(SESSION_IDLE_MS + 1);
    const club = s.calls(w.owner, "file://box/home/ann/club");
    const rests_on = { files: ["log-*.txt"], count: 30 };
    const { id } = await club("publish_fact", { ...fact, citations: ["log-00.txt:3"], rests_on });
    const word = wordOf((await club("search_facts", { id })).facts[0]?.check);
    const ports = w.portsWith(null);
    const app = createApp({ ...ports, identity: createTokenIdentity(ports) });
    for (const at of ["club-copy", "club/reports", "letters"]) {
      const from = toolCaller(app, w.owner, CLIENT, `file://box/home/ann/${at}`);
      const found = await from("search_facts", { query: question });
      const offered = found.facts.find((one) => one.id === id);
      expect(offered).toMatchObject({ held: true });
      expect(offered?.check).toMatch(/^worked out from the files in \/home\/ann\/club, not from/);
      expect(found.message).toMatch(/1 fact below was worked out from the files of another folder/);
      const replies = [
        found,
        await from("search_facts", { id, unchecked: true }),
        await from("search_facts", { unchanged: [id], word }),
      ];
      for (const reply of replies)
        expect(JSON.stringify(reply)).not.toMatch(/10,642|1,200|^checked/);
    }
    const given = await club("search_facts", { unchanged: [id], word });
    expect(given.facts).toMatchObject([{ id, claim }]);
  });

  test("whoever has run a line in one project is not one that cannot, in any other, and no other client is", async () => {
    w.clock.advance(SESSION_IDLE_MS + 1);
    const at = "file://box/home/ann/shed";
    const rests_on = { files: ["log-*.txt"], count: 30 };
    const shed = s.calls(w.owner, at);
    const { id } = await shed("publish_fact", { ...fact, citations: ["log-00.txt:3"], rests_on });
    await w.plain("search_facts", { unchanged: [await publish()], word: "qqqqqq" });
    const ask = { id, unchecked: true };
    expect((await shed("search_facts", ask)).message).toMatch(/^not given: /);
    const ports = w.portsWith(null);
    const app = createApp({ ...ports, identity: createTokenIdentity(ports) });
    const other = toolCaller(app, w.owner, { ...CLIENT, name: "another client" }, at);
    expect((await other("search_facts", ask)).message).toMatch(/^not checked/);
    // A repository is a wall: what no search there shows, no id or word gives there.
    for (const call of [ask, { unchanged: [id], word: "qqqqqq" }]) {
      expect((await w.plain("search_facts", call)).facts).toEqual([]);
    }
  });

  test("a line run just before its word turns gives it just after, and still an hour later, but not in the one after that", async () => {
    const hour = 60 * 60_000;
    const toTheTurn = () => w.clock.advance(hour - (w.clock.now().getTime() % hour));
    const id = await publish();
    toTheTurn();
    w.clock.advance(hour - 1);
    const word = wordOf((await search()).facts[0]?.check);
    w.clock.advance(1);
    expect(wordOf((await search()).facts[0]?.check)).not.toBe(word);
    const given = async () => (await w.plain("search_facts", { unchanged: [id], word })).facts;
    expect(await given()).toMatchObject([{ id, claim }]);
    w.clock.advance(hour - 1);
    expect(await given()).toMatchObject([{ id, claim }]);
    w.clock.advance(1);
    expect(await given()).toMatchObject([{ id, held: true }]);
  });

  test("a fact that has no check is not called checked", async () => {
    const claim = "The boathouse has a cost a year that nobody added up";
    const id = await publish({
      claim,
      detail: undefined,
      citations: [CHECKABLE],
      rests_on: undefined,
    });
    const { facts, message } = await w.plain("search_facts", {
      unchanged: [id],
      word: "UNCHANGED",
    });
    expect(facts).toMatchObject([{ claim }]);
    expect(message).toMatch(/^not checked/);
  });

  test("the brief in the very reply that holds it back holds it back as well", async () => {
    await publish();
    const next = { ...CLIENT, conversationId: "the next day" };
    const ports = w.portsWith(null);
    const app = createApp({ ...ports, identity: createTokenIdentity(ports) });
    const call = toolCaller(app, w.owner, next, PROJECT);
    const { brief, text } = await call("search_facts", { query: question });
    expect(JSON.stringify(brief)).toContain(question);
    expect(`${JSON.stringify(brief)}${text}`).not.toMatch(/10,642|1,200/);
  });

  test("what no line can check is never held back: a person's word, a web page, a fact that does not say", async () => {
    const told = { kind: "person", who: "the chair" };
    const web = { kind: "web", url: "https://example.com/fees" };
    for (const more of [
      { citations: [CHECKABLE, told] },
      { citations: [CHECKABLE, web] },
      { rests_on: undefined },
    ]) {
      const other = `${claim}, by ${JSON.stringify(more).length}`;
      const id = await publish({ ...more, claim: other });
      const shown = (await search()).facts.find((one) => one.id === id);
      expect(shown?.claim).toBe(other);
      expect(shown).not.toHaveProperty("held");
    }
  });

  test("a colleague, who has no line to run, is given it whole", async () => {
    await s.choose(s.ann, PROJECT, "shared");
    await s.choose(s.bob, PROJECT, "shared");
    const mine = { ...fact, citations: [CHECKABLE] };
    const { id } = await s.calls(s.ann, PROJECT)("publish_fact", mine);
    const { facts } = await s.calls(s.bob, PROJECT)("search_facts", { query: question });
    expect(facts.find((one) => one.id === id)).toMatchObject({ claim });
  });
});
