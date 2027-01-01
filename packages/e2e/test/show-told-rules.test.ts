/**
 * What a person agrees to show is what the group then reads, and to the group they were asked
 * about: the question names every field a colleague reads and the audience it goes to, the
 * agreement is stored with its audience, only the author answers, and what a person's words said
 * once is not shown again by being said again. Each case is one guard of those, so that taking a
 * guard away fails one of them.
 */
import {
  chooseTreatment,
  factDetail,
  invitePerson,
  namePerson,
  scopeOf,
  showFact,
  takeBackFact,
  type Caller,
} from "@uketsugi/core";
import { OPEN_DASHBOARD_WORDS } from "@uketsugi/server";
import { expect, test } from "vitest";
import { groupsWorld } from "./groups-world.ts";
import { sharedWorld } from "./sharing-world.ts";
import { describeUseCases } from "./use-case-world.ts";

const P = (name: string): string => `github.com/acme/rules-${name}`;
const SAID = "we always use UTC, whatever the dashboards say";
const word = { kind: "person", who: "Ann", quote: SAID };

/** What a colleague's page says of a fact that is not about the fact: who, when, where it stands. */
const NOT_WORDS = [
  "id",
  "project",
  "audience",
  "group",
  "status",
  "flags",
  "trust",
  "author",
  "from_session",
  "own",
  "can_confirm",
  "can_correct",
  "redacted",
  "created_at",
  "updated_at",
  "confirmed_at",
  "superseded_by",
];

describeUseCases("the question names everything the group will read", (w) => {
  const s = sharedWorld(w);

  async function bothShare(project: string) {
    await s.choose(s.ann, project, "shared");
    await s.choose(s.bob, project, "shared");
    return s.calls(s.ann, project);
  }

  const offerOf = async (id: string) => (await factDetail(s.ports, s.ann, id)).showing;

  test("what the question shows is, field for field, what a colleague reads once it is shown", async () => {
    const project = P("fields");
    const ann = await bothShare(project);
    const made = await ann("publish_fact", {
      claim: "Every time is stored in UTC",
      detail: "Dashboards convert it for display.",
      question: "QUESTIONREAD why is it nightly?",
      citations: [word],
    });
    const offered = await offerOf(made.id);
    expect(offered?.said.question).toBe("QUESTIONREAD why is it nightly?");
    await showFact(s.ports, s.ann, made.id, {
      token: offered?.token ?? "",
      quotes: [{ words: 0, citation: 0 }],
    });

    const read = (await factDetail(s.ports, s.bob, made.id)).fact;
    const { claim, detail, question, citations } = read;
    expect(offered?.said).toEqual({ claim, detail, question, citations });
    // A field a fact later gains is a field of what its readers read: it is in the question too,
    // or here it is named as not being about what the fact says.
    const fields = Object.keys(read).filter((key) => !NOT_WORDS.includes(key));
    expect(fields.sort()).toEqual(Object.keys(offered?.said ?? {}).sort());
  });

  test("a duplicate merged in is asked about with its own question, and the token names it", async () => {
    const project = P("merged-question");
    await s.choose(s.bob, project, "shared");
    const ann = s.calls(s.ann, project);
    const first = await ann("publish_fact", {
      claim: "Deploys freeze on Fridays (merged)",
      question: "MERGEDQUESTION why a freeze?",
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

    const offered = await offerOf(second.id);
    expect(offered?.merged).toHaveLength(1);
    expect(offered?.merged[0]?.question).toBe("MERGEDQUESTION why a freeze?");
  });
});

describeUseCases("who may answer, and what an old text is not", (w) => {
  const s = sharedWorld(w);

  async function bothShare(project: string) {
    await s.choose(s.ann, project, "shared");
    await s.choose(s.bob, project, "shared");
    return s.calls(s.ann, project);
  }
  const offerOf = async (id: string) => (await factDetail(s.ports, s.ann, id)).showing?.token ?? "";
  const bobReads = async (project: string, id: string) =>
    JSON.stringify(
      (await s.calls(s.bob, project)("search_facts", { id })).facts.find((fact) => fact.id === id),
    );

  test("a colleague cannot take back what a person showed, though they can read it", async () => {
    const project = P("author");
    const ann = await bothShare(project);
    const made = await ann("publish_fact", {
      claim: "Backups run at night",
      citations: [word],
    });
    await showFact(s.ports, s.ann, made.id, { token: await offerOf(made.id) });
    await expect(takeBackFact(s.ports, s.bob, made.id)).rejects.toThrow("another person's");
    expect(await bobReads(project, made.id)).toContain("Backups run at night");
  });

  test("words shown once are not shown again when the fact is corrected and corrected back", async () => {
    const project = P("back-again");
    const ann = await bothShare(project);
    const made = await ann("publish_fact", {
      claim: "Greetings are cut at 200 characters",
      citations: ["src/greet.ts:10", word],
    });
    await showFact(s.ports, s.ann, made.id, {
      token: await offerOf(made.id),
      quotes: [{ words: 0, citation: 1 }],
    });
    expect(await bobReads(project, made.id)).toContain(SAID);

    await ann("update_fact", { id: made.id, claim: "Greetings are cut at 300 characters" });
    await ann("update_fact", { id: made.id, claim: "Greetings are cut at 200 characters" });
    expect(await bobReads(project, made.id)).not.toContain(SAID);
  });

  test("words shown once are not shown again when the citations change and change back", async () => {
    const project = P("citations-back");
    const ann = await bothShare(project);
    const citations = ["src/greet.ts:10", word];
    const made = await ann("publish_fact", { claim: "Greetings are logged", citations });
    await showFact(s.ports, s.ann, made.id, {
      token: await offerOf(made.id),
      quotes: [{ words: 0, citation: 1 }],
    });
    await ann("update_fact", { id: made.id, citations: ["src/greet.ts:10", "src/log.ts:2", word] });
    await ann("update_fact", { id: made.id, citations });
    expect(await bobReads(project, made.id)).not.toContain(SAID);
  });

  test("a fact that is shared and holds nothing the person told is offered nothing", async () => {
    const project = P("nothing-told");
    const ann = await bothShare(project);
    const made = await ann("publish_fact", {
      claim: "Retries are capped",
      citations: ["src/retry.ts:3"],
    });
    expect(made.audience).toBe("shared");
    expect((await factDetail(s.ports, s.ann, made.id)).showing).toBeUndefined();
  });

  test("the time and the group a person showed are kept, and are theirs to read", async () => {
    const project = P("trace");
    const ann = await bothShare(project);
    const made = await ann("publish_fact", { claim: "Alerts page the on-call", citations: [word] });
    expect((await factDetail(s.ports, s.ann, made.id)).showing?.shown_at).toBeUndefined();
    w.clock.advance(5_000);
    const at = w.clock.now().toISOString();
    await showFact(s.ports, s.ann, made.id, { token: await offerOf(made.id) });
    const { showing } = await factDetail(s.ports, s.ann, made.id);
    expect(showing).toMatchObject({ state: "shown", group: "everyone in your organization" });
    expect(showing?.shown_at).toBe(at);
    await takeBackFact(s.ports, s.ann, made.id);
    expect((await factDetail(s.ports, s.ann, made.id)).showing?.shown_at).toBeUndefined();
  });
});

describeUseCases("the agreement is to one group", (w) => {
  const g = groupsWorld(w);
  const priv = async (who: Caller, project: string) =>
    chooseTreatment(
      g.ports,
      await g.again(who),
      { project, treatment: "private" },
      OPEN_DASHBOARD_WORDS.add_person,
    );

  test("a page read for one group shows nothing to another, and the agreement is stored with its group", async () => {
    const project = P("groups");
    await g.choose(g.bob, project, "design");
    const made = await g.calls(g.bob, project)("publish_fact", {
      claim: "Mockups are exported at 2x",
      citations: [word],
    });
    const bob = await g.again(g.bob);
    const offered = (await factDetail(g.ports, bob, made.id)).showing;
    expect(offered?.group).toBe("design");

    await priv(g.bob, project);
    await g.choose(g.bob, project);
    const now = (await factDetail(g.ports, await g.again(g.bob), made.id)).showing;
    expect(now?.group).toBe("everyone in your organization");
    expect(now?.token).not.toBe(offered?.token);
    await expect(
      showFact(g.ports, await g.again(g.bob), made.id, { token: offered?.token ?? "" }),
    ).rejects.toThrow("changed while you were reading it");
    const found = await g.calls(await g.again(g.cy), project)("search_facts", { id: made.id });
    expect(found.facts).toHaveLength(0);

    await showFact(g.ports, await g.again(g.bob), made.id, { token: now?.token ?? "" });
    const stored = await g.ports.store.facts.get(scopeOf(await g.again(g.bob)), made.id);
    expect(stored?.shownTo).toBe(stored?.audienceId);
    expect(stored?.shownTo).not.toBeNull();
  });

  test("a name that reads as somebody who has left cannot be taken by a person who is here", async () => {
    await expect(namePerson(g.ports, await g.again(g.cy), "bob (has left)")).rejects.toThrow(
      "cannot be a person's name",
    );
    await expect(namePerson(g.ports, await g.again(g.cy), "Bob ( HAS  Left )")).rejects.toThrow(
      "cannot be a person's name",
    );
    await expect(
      invitePerson(g.ports, g.ann, { name: "dee (has left)", operator_name: "ann" }),
    ).rejects.toThrow("cannot be a person's name");
  });
});
