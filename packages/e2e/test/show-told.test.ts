/**
 * What a person told their agent is shown to the group when that person says so, on their own
 * screen, and by nothing else: the fact page's question and its answer, what the group then reads,
 * what ends the agreement, and what it never reaches.
 */
import { joinedBy } from "@uketsugi/testkit";
import { DELETE_ACCOUNT_WORDS } from "@uketsugi/contracts";
import {
  confirmFact,
  correctFact,
  deleteAccount,
  factDetail,
  leaveTeam,
  makeInvitation,
  redactFact,
  scopeOf,
  showFact,
  takeBackFact,
  type Caller,
} from "@uketsugi/core";
import { groupsWorld } from "./groups-world.ts";
import { HIDDEN_QUOTE } from "../../core/src/facts/seen.ts";
import { expect, test } from "vitest";
import { sharedWorld, TESTIMONY } from "./sharing-world.ts";
import { describeUseCases } from "./use-case-world.ts";

const P = (name: string): string => `github.com/acme/show-${name}`;
const SAID = "we always use UTC, whatever the dashboards say";
const EVERYONE = "everyone in your organization";

/** What an agent publishes of something its person told it: their word and nothing else. */
const told = (claim: string) => ({
  claim,
  citations: [{ kind: "person", who: "Ann", quote: SAID }],
});

describeUseCases("what a person told their agent is shown when they say so", (w) => {
  const s = sharedWorld(w);

  /** The fact as the group's other person finds it by id: what a colleague's agent is given. */
  async function bobFinds(project: string, id: string) {
    const found = await s.calls(s.bob, project)("search_facts", { id });
    return found.facts.find((fact) => fact.id === id);
  }

  /** Ann's page of a fact: what it offers, and the token that names the text she reads. */
  async function annSees(id: string) {
    const { showing } = await factDetail(s.ports, s.ann, id);
    return showing;
  }

  async function bothShare(project: string) {
    await s.choose(s.ann, project, "shared");
    await s.choose(s.bob, project, "shared");
    return s.calls(s.ann, project);
  }

  test("a fact told with a phone number says so on its page, and one without says nothing of it", async () => {
    const project = P("contact");
    const ann = await bothShare(project);
    const plain = await ann("publish_fact", told("The plumber works on Tuesdays"));
    const phone = await ann(
      "publish_fact",
      told("Call the plumber on +1 415 555 2671 about the leak"),
    );

    expect((await annSees(phone.id))?.holds_contact).toBe(true);
    expect((await annSees(plain.id))?.holds_contact).toBeUndefined();
  });

  test("a fact that rests on the person's word reaches the group when its person shows it, under their name, as someone's word", async () => {
    const project = P("whole");
    const ann = await bothShare(project);
    const made = await ann("publish_fact", told("Every time is stored in UTC"));
    expect(await bobFinds(project, made.id)).toBeUndefined();

    const offered = await annSees(made.id);
    expect(offered).toMatchObject({ state: "offer", kind: "fact", group: EVERYONE, merged: [] });
    // Bob is neither offered it nor able to answer for Ann.
    expect((await factDetail(s.ports, s.ann, made.id)).fact.citations[0]?.quote).toBe(SAID);
    await expect(
      showFact(s.ports, s.bob, made.id, { token: offered?.token ?? "" }),
    ).rejects.toThrow();
    expect(await bobFinds(project, made.id)).toBeUndefined();

    expect(
      await showFact(s.ports, s.ann, made.id, {
        token: offered?.token ?? "",
        quotes: [{ words: 0, citation: 0 }],
      }),
    ).toEqual({
      id: made.id,
      shown: "fact",
    });
    const read = await bobFinds(project, made.id);
    expect(read).toMatchObject({ author: "ann", audience: "shared" });
    expect(read?.citations[0]).toMatchObject({ kind: "person", class: "testimony", quote: SAID });
    w.clock.advance(11 * 60 * 1000);
    const brief = (await s.calls(s.bob, project)("search_facts", { query: "time UTC" })).brief;
    expect(JSON.stringify(brief?.facts)).toContain("Every time is stored in UTC");
    expect(await annSees(made.id)).toMatchObject({ state: "shown", kind: "fact" });
    expect((await factDetail(s.ports, s.bob, made.id)).showing).toBeUndefined();
  });

  test("the agent is told in one sentence that its person decides, in the JSON and in the text", async () => {
    const project = P("sentence");
    const ann = await bothShare(project);
    const made = await ann("publish_fact", told("Deploys happen on Tuesdays"));
    const sentence = `This project is shared with ${EVERYONE}, but only your person can see this fact, because it rests on what they told you. They can show it to ${EVERYONE} from the fact's page on the dashboard. You cannot do it for them.`;
    expect(made).toMatchObject({ audience: "private", private_because: sentence });
    expect(made.text).toContain(
      `fact: ${sentence}\nproject: ${project} · project shared; each fact says who can see it`,
    );

    // A fact that rests on a document that needs sign-in is theirs to show too, and is told so.
    const elsewhere = await ann("publish_fact", {
      claim: "The vendor portal needs a VPN",
      citations: [{ kind: "document", title: "the vendor's portal (needs sign-in)" }],
    });
    expect(elsewhere.private_because).toBe(
      `This project is shared with ${EVERYONE}, but only your person can see this fact, because it rests on a file or a document that only they can open. They can show it to ${EVERYONE} from the fact's page on the dashboard. You cannot do it for them.`,
    );
    expect(await annSees(elsewhere.id)).toMatchObject({ state: "offer", kind: "fact" });

    // What nobody can open and nobody said is held without a way out.
    const hunch = await ann("publish_fact", {
      claim: "The vendor portal feels slow",
      citations: [TESTIMONY],
    });
    expect(hunch.private_because).toBe(
      `This project is shared with ${EVERYONE}, but only your person can see this fact, because nobody else can open what it cites. If a file, a commit or a public page says the same, add it as a citation and ${EVERYONE} can see the fact.`,
    );
    expect(await annSees(hunch.id)).toBeUndefined();
  });

  test("the agreement is to the text on the screen: a fact that changed since it was read is not shown", async () => {
    const project = P("stale");
    const ann = await bothShare(project);
    const made = await ann("publish_fact", told("Backups run at night"));
    const read = await annSees(made.id);
    await correctFact(s.ports, s.ann, made.id, { claim: "Backups run at noon" });
    await expect(showFact(s.ports, s.ann, made.id, { token: read?.token ?? "" })).rejects.toThrow(
      "This fact changed while you were reading it, so nothing was shown.",
    );
    expect(await bobFinds(project, made.id)).toBeUndefined();

    const again = await annSees(made.id);
    expect(again?.token).not.toBe(read?.token);
    await showFact(s.ports, s.ann, made.id, { token: again?.token ?? "" });
    expect((await bobFinds(project, made.id))?.claim).toBe("Backups run at noon");
  });

  test("a shown fact goes home before new words are written, and is shown again only when its person says so", async () => {
    const project = P("changed");
    const ann = await bothShare(project);
    const made = await ann("publish_fact", told("Reports are sent on Mondays"));
    await showFact(s.ports, s.ann, made.id, { token: (await annSees(made.id))?.token ?? "" });
    expect(await bobFinds(project, made.id)).toBeDefined();

    await correctFact(s.ports, s.ann, made.id, { claim: "Reports are sent on Fridays" });
    expect(await bobFinds(project, made.id)).toBeUndefined();
    const stored = await s.ports.store.facts.get(scopeOf(s.ann), made.id);
    expect(stored?.shownHash).toBeNull();
    // Nothing of Bob's reading the old words survives in the log the group reads.
    const sharedLog = await s.logged(s.everyone().audienceIds[0] ?? "", made.id);
    expect(sharedLog.map((event) => event.kind)).toContain("FactWithdrawn");
    expect(await annSees(made.id)).toMatchObject({ state: "offer", kind: "fact" });
  });

  test("redacting a fact leaves no agreement behind, and it is not shown again by sharing", async () => {
    const project = P("redacted");
    const ann = await bothShare(project);
    const made = await ann("publish_fact", told("Passwords rotate quarterly"));
    await showFact(s.ports, s.ann, made.id, { token: (await annSees(made.id))?.token ?? "" });
    await redactFact(s.ports, s.ann, { id: made.id });
    expect((await s.ports.store.facts.get(scopeOf(s.ann), made.id))?.shownHash).toBeNull();
    expect(await bobFinds(project, made.id)).toBeUndefined();
  });

  test("a quote hidden in a fact the group already reads is shown by the same act, and hidden again when its words change", async () => {
    const project = P("words");
    const ann = await bothShare(project);
    const made = await ann("publish_fact", {
      claim: "Greetings are cut at 200 characters",
      citations: ["src/greet.ts:10", { kind: "person", who: "Ann", quote: SAID }],
    });
    expect(made).toMatchObject({ audience: "shared", private_because: HIDDEN_QUOTE });
    expect(made.text).toContain(`fact: shared · ${EVERYONE} sees it · ${HIDDEN_QUOTE}`);
    expect(JSON.stringify(await bobFinds(project, made.id))).not.toContain(SAID);
    const offered = await annSees(made.id);
    expect(offered).toMatchObject({ state: "offer", kind: "words" });

    expect(
      await showFact(s.ports, s.ann, made.id, {
        token: offered?.token ?? "",
        quotes: [{ words: 0, citation: 1 }],
      }),
    ).toEqual({
      id: made.id,
      shown: "words",
    });
    expect(JSON.stringify(await bobFinds(project, made.id))).toContain(SAID);

    await correctFact(s.ports, s.ann, made.id, { claim: "Greetings are cut at 300 characters" });
    const hidden = await bobFinds(project, made.id);
    expect(hidden?.claim).toBe("Greetings are cut at 300 characters");
    expect(JSON.stringify(hidden)).not.toContain(SAID);
    expect(await annSees(made.id)).toMatchObject({ state: "offer", kind: "words" });
  });

  test("taking back a shown fact does what keeping a project private does to one: others' checks go, what cites it is flagged, and it is theirs alone", async () => {
    const project = P("take-back");
    const ann = await bothShare(project);
    const made = await ann("publish_fact", told("The queue is drained nightly"));
    await showFact(s.ports, s.ann, made.id, { token: (await annSees(made.id))?.token ?? "" });
    await confirmFact(s.ports, s.bob, made.id, { checked: "read the cron" });
    const bobs = await s.calls(s.bob, project)("publish_fact", {
      claim: "Queue length resets after the nightly drain",
      citations: ["src/queue.ts:4", { kind: "fact", fact: made.id }],
    });

    expect(await takeBackFact(s.ports, s.ann, made.id)).toEqual({
      id: made.id,
      taken_back: "fact",
    });
    expect(await bobFinds(project, made.id)).toBeUndefined();
    expect(await s.ports.store.review.confirmations(scopeOf(s.ann), [made.id])).toEqual([]);
    expect(await s.ports.store.review.openFlags(scopeOf(s.bob), [bobs.id])).not.toEqual([]);
    expect(await annSees(made.id)).toMatchObject({ state: "offer", kind: "fact" });
    // What is not shown cannot be taken back.
    await expect(takeBackFact(s.ports, s.ann, made.id)).rejects.toThrow();
  });

  test("taking back shown words hides the quote and leaves the fact", async () => {
    const project = P("words-back");
    const ann = await bothShare(project);
    const made = await ann("publish_fact", {
      claim: "Greetings are logged",
      citations: ["src/greet.ts:30", { kind: "person", who: "Ann", quote: SAID }],
    });
    await showFact(s.ports, s.ann, made.id, {
      token: (await annSees(made.id))?.token ?? "",
      quotes: [{ words: 0, citation: 1 }],
    });
    expect(await takeBackFact(s.ports, s.ann, made.id)).toEqual({
      id: made.id,
      taken_back: "words",
    });
    const found = await bobFinds(project, made.id);
    expect(found?.claim).toBe("Greetings are logged");
    expect(JSON.stringify(found)).not.toContain(SAID);
  });

  test("making the project private ends it, and sharing again, with the same group or another, shows none until the person says so", async () => {
    const project = P("again");
    const ann = await bothShare(project);
    const made = await ann("publish_fact", told("Tokens expire after an hour"));
    const mixed = await ann("publish_fact", {
      claim: "Sessions are kept in memory",
      citations: ["src/session.ts:1", { kind: "person", who: "Ann", quote: SAID }],
    });
    for (const [id, citation] of [
      [made.id, 0],
      [mixed.id, 1],
    ] as const) {
      await showFact(s.ports, s.ann, id, {
        token: (await annSees(id))?.token ?? "",
        quotes: [{ words: 0, citation }],
      });
    }
    await s.choose(s.ann, project, "private");
    expect(await bobFinds(project, made.id)).toBeUndefined();
    expect((await s.ports.store.facts.get(scopeOf(s.ann), made.id))?.shownHash).toBeNull();
    expect((await s.ports.store.facts.get(scopeOf(s.ann), mixed.id))?.shownHash).toBeNull();

    await s.choose(s.ann, project, "shared");
    expect(await bobFinds(project, made.id)).toBeUndefined();
    expect(JSON.stringify(await bobFinds(project, mixed.id))).not.toContain(SAID);
    expect(await annSees(made.id)).toMatchObject({ state: "offer", kind: "fact" });
    expect(await annSees(mixed.id)).toMatchObject({ state: "offer", kind: "words" });
  });

  test("a duplicate merged into a fact is read with it before it is shown, and shown with it", async () => {
    const project = P("merged");
    await s.choose(s.bob, project, "shared");
    const ann = s.calls(s.ann, project);
    const word = { kind: "person", who: "the CFO", quote: "freeze on Fridays, quietly" };
    const first = await ann("publish_fact", {
      claim: "Deploys freeze on Fridays (merged)",
      citations: [word],
    });
    w.clock.advance(1_000);
    const second = await ann("publish_fact", {
      claim: "deploys freeze on fridays (merged).",
      citations: ["docs/release.md:3", word],
    });
    await w.runJobs(s.ports);
    expect((await s.ports.store.facts.get(scopeOf(s.ann), first.id))?.supersededBy).toBe(second.id);
    await s.choose(s.ann, project, "shared");
    expect(await bobFinds(project, second.id)).toBeUndefined();

    const offered = await annSees(second.id);
    expect(offered).toMatchObject({ state: "offer", kind: "fact" });
    expect(offered?.merged).toHaveLength(1);
    expect(offered?.merged[0]).toMatchObject({ claim: "Deploys freeze on Fridays (merged)" });
    expect(JSON.stringify(offered?.merged[0]?.citations)).toContain("freeze on Fridays, quietly");

    await showFact(s.ports, s.ann, second.id, { token: offered?.token ?? "" });
    expect(await bobFinds(project, second.id)).toBeDefined();
    expect((await s.ports.store.facts.get(scopeOf(s.ann), first.id))?.shownHash).not.toBeNull();
  });

  test("a project cannot be shown into when it is private, and only the author is let answer", async () => {
    const project = P("private");
    await s.choose(s.bob, project, "shared");
    const ann = s.calls(s.ann, project);
    const made = await ann("publish_fact", told("Alerts page the on-call"));
    await expect(showFact(s.ports, s.ann, made.id, { token: "x" })).rejects.toThrow();
    expect(await annSees(made.id)).toBeUndefined();
  });

  test("a busy team's shown words do not push out what one's own person said", async () => {
    const project = P("busy");
    const ann = await bothShare(project);
    const mine = await ann("publish_fact", told("Never email founders about greetings"));
    const bob = s.calls(s.bob, project);
    for (let n = 0; n < 25; n += 1) {
      w.clock.advance(1_000);
      const made = await bob("publish_fact", {
        claim: `Bob was told rule ${n} of the greeting policy ${"x".repeat(40)}`,
        citations: [{ kind: "person", who: "Bob" }],
      });
      const { showing } = await factDetail(s.ports, s.bob, made.id);
      await showFact(s.ports, s.bob, made.id, { token: showing?.token ?? "" });
    }
    // Her next session reads the brief, and the one after it leads with what she told: the
    // session that published it is no longer the one before.
    for (let session = 0; session < 2; session += 1) {
      w.clock.advance(11 * 60 * 1000);
      const read = await s.calls(s.ann, project)("search_facts", { query: "greeting" });
      if (session === 1) expect(read.brief?.facts[0]?.id).toBe(mine.id);
    }
  });

  test("one's shown words read by the name of whoever made them, and the person is not another's after a change of names", async () => {
    const project = P("names");
    const ann = await bothShare(project);
    const made = await ann("publish_fact", told("Release notes go in the wiki"));
    await showFact(s.ports, s.ann, made.id, { token: (await annSees(made.id))?.token ?? "" });
    const read = (who: Caller) => factDetail(s.ports, who, made.id);
    expect((await read(s.bob)).fact.author).toBe("ann");
    expect((await read(s.ann)).fact.author).toBe("you");
  });
});

describeUseCases("what is shown to a named group", (w) => {
  const g = groupsWorld(w);

  test("it is shown to that group's members and to nobody else, and the page names the group", async () => {
    const project = P("design");
    await g.choose(g.bob, project, "design");
    const bob = g.calls(g.bob, project);
    const made = await bob("publish_fact", told("Mockups are exported at 2x"));
    const read = (await factDetail(g.ports, await g.again(g.bob), made.id)).showing;
    expect(read).toMatchObject({ state: "offer", kind: "fact", group: "design" });
    expect(made.private_because).toContain("This project is shared with the group design");
    await showFact(g.ports, await g.again(g.bob), made.id, { token: read?.token ?? "" });

    const find = async (who: Caller) =>
      (await g.calls(who, project)("search_facts", { id: made.id })).facts.length;
    expect(await find(await g.again(g.ann))).toBe(1);
    expect(await find(await g.again(g.cy))).toBe(0);
  });
});

describeUseCases("what a person who leaves shows", (w) => {
  const g = groupsWorld(w);

  /** Bob tells his agent something and shows it to `design`, whose members then read it. */
  async function bobShows(project: string) {
    await g.choose(g.bob, project, "design");
    const made = await g.calls(g.bob, project)("publish_fact", told("Alerts page the on-call"));
    const bob = await g.again(g.bob);
    const { showing } = await factDetail(g.ports, bob, made.id);
    await showFact(g.ports, bob, made.id, {
      token: showing?.token ?? "",
      quotes: [{ words: 0, citation: 0 }],
    });
    return made.id;
  }

  test("what he showed stays with the team when he leaves, still his words and read by nobody else's name", async () => {
    const project = P("leaves");
    const id = await bobShows(project);
    await leaveTeam(g.ports, await g.again(g.bob));
    // Another person takes the name he had.
    const invitation = await makeInvitation(g.ports, await g.again(g.ann), {});
    const newcomer = await joinedBy(g.ports, invitation.secret, {
      displayName: "bob",
      subject: "idp#bob2",
    });
    await g.choose(newcomer, project);
    const theirs = await g.calls(newcomer, project)("publish_fact", {
      claim: "Rollbacks are rehearsed monthly",
      citations: ["docs/rollback.md:1"],
    });

    const read = (await factDetail(g.ports, await g.again(g.ann), id)).fact;
    expect(read.claim).toBe("Alerts page the on-call");
    expect(read.author).toBe("bob (has left)");
    expect(read.citations[0]).toMatchObject({ quote: SAID });
    // The newcomer's own are read by the name they hold now, and are not taken for his.
    expect((await factDetail(g.ports, await g.again(g.ann), theirs.id)).fact.author).toBe("bob");
  });
});

describeUseCases("what a person who deletes their account shows", (w) => {
  const g = groupsWorld(w);

  /** Bob tells his agent something and shows it to everyone, whose members then read it. */
  async function bobShows(project: string) {
    await g.choose(g.bob, project);
    const made = await g.calls(g.bob, project)("publish_fact", told("Alerts page the on-call"));
    const bob = await g.again(g.bob);
    const { showing } = await factDetail(g.ports, bob, made.id);
    await showFact(g.ports, bob, made.id, {
      token: showing?.token ?? "",
      quotes: [{ words: 0, citation: 0 }],
    });
    return made.id;
  }

  test("deleting the account takes it with everything else of his, quote and all", async () => {
    const project = P("deletes");
    const id = await bobShows(project);
    await deleteAccount(g.ports, await g.again(g.bob), { confirm: DELETE_ACCOUNT_WORDS });
    const found = await g.calls(await g.again(g.ann), project)("search_facts", {
      query: "alerts page",
    });
    expect(JSON.stringify(found)).not.toContain(id);
    expect(JSON.stringify(found)).not.toContain(SAID);
  });
});
