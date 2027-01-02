/** What a fact was worked out from: kept as it is written, and given back to its author, and to nobody else, as one command. */
import { exportMine, redactFact, renderMine } from "@uketsugi/core";
import { expect, test } from "vitest";
import { sharedWorld } from "./sharing-world.ts";
import { describeUseCases, PROJECT } from "./use-case-world.ts";

/** A file of the set, which anyone with the repository can open. */
const CHECKABLE = "minutes/2026-05.md:1";
const RESTS = { files: ["minutes/*.md"], commit: "A9EC4491" };

describeUseCases("what a fact rests on", (w) => {
  const s = sharedWorld(w);
  let claims = 0;

  const publish = (more: object = { rests_on: RESTS }) => {
    claims += 1;
    const claim = `The choir pays ${claims} euros for hall number ${claims}`;
    return w
      .plain("publish_fact", { claim, citations: CHECKABLE, ...more })
      .then(({ id }) => ({ id, claim }));
  };
  const found = async (id: string) =>
    (await w.plain("search_facts", { id })).facts.find((fact) => fact.id === id);

  test("is kept as names and a commit, and comes back as a command", async () => {
    const { id } = await publish();
    const { restsOn } = await w.factOf(id);
    expect(restsOn).toEqual({ files: RESTS.files, commit: "a9ec4491" });
    const fact = await found(id);
    expect(fact?.check).toContain(
      "git diff --stat --exit-code a9ec4491 -- ':(top,glob)minutes/*.md'",
    );
    expect(fact?.check).toContain("If that is only UNCHANGED and a word,");
  });

  test("a fact that does not say has no check", async () => {
    const { id } = await publish({});
    expect(await found(id)).not.toHaveProperty("check");
  });

  test("a claim that cites files alone and does not say is asked to, and no other is", async () => {
    const say = (citations: unknown[], more = {}) =>
      w.plain("publish_fact", { claim: `Said ${(claims += 1)} times`, citations, ...more });
    const told = { kind: "person", who: "the chair" };
    expect((await say([CHECKABLE])).rests_on).toMatch(/call update_fact with this id/);
    expect((await say([{ kind: "observation", text: "a.md, item 3" }])).rests_on).toMatch(/call/);
    expect(await say([CHECKABLE, told])).not.toHaveProperty("rests_on");
  });

  test("names that leave out a file the claim cites are refused, by either tool, and mended by naming it", async () => {
    const claim = "The hall is swept on Mondays";
    const cited = { claim, citations: ["rota.md:3", "minutes/2026-05.md:1"] };
    const call = w.plain("publish_fact", { ...cited, rests_on: RESTS });
    await expect(call).rejects.toThrow(/does not take in `rota\.md`, which the claim cites/);
    // One refusal says all that is missing: a call refused twice was given up.
    const both = w.plain("publish_fact", { ...cited, rests_on: { files: RESTS.files } });
    await expect(both).rejects.toThrow(
      /take in `rota\.md`.*and with `commit`: what `git rev-parse/,
    );
    for (const files of [[...RESTS.files, "./rota.md"], ["rota.md", "minutes/"], ["."]]) {
      await w.plain("publish_fact", { ...cited, rests_on: { ...RESTS, files } });
    }
    const { id } = await w.plain("publish_fact", cited);
    await expect(w.plain("update_fact", { id, rests_on: RESTS })).rejects.toThrow(/take in/);
  });

  test("a publish that gives files in place of citations is taken as citing them", async () => {
    const claim = "The hall has two doors";
    const said = await w.plain("publish_fact", { claim, rests_on: RESTS });
    expect(said.citations.map(({ ref }) => ref)).toEqual(["Worked out from minutes/*.md"]);
  });

  test("facts of one piece of work say their check once", async () => {
    const claims = ["The organ is tuned in May", "The organ is tuned by Mr Holm"];
    const made: { id: string }[] = [];
    for (const claim of claims) {
      made.push(await w.plain("publish_fact", { claim, citations: CHECKABLE, rests_on: RESTS }));
    }
    const { facts } = await w.plain("search_facts", { query: "the organ is tuned" });
    const checks = facts
      .filter((fact) => made.some(({ id }) => id === fact.id))
      .map((f) => f.check);
    expect(checks.filter((check) => check?.startsWith("Run "))).toHaveLength(1);
    expect(checks.filter((check) => check?.startsWith("The one of "))).toHaveLength(1);
  });

  test("the same claim worked out again takes the new files in place of the old, and a repeat that does not say leaves them", async () => {
    const { id, claim } = await publish();
    const again = { claim, citations: CHECKABLE };
    await w.plain("publish_fact", { ...again, rests_on: { ...RESTS, commit: "b1b1b1b" } });
    expect((await w.factOf(id)).restsOn).toMatchObject({ commit: "b1b1b1b" });
    await w.plain("publish_fact", again);
    expect((await w.factOf(id)).restsOn).toMatchObject({ commit: "b1b1b1b" });
  });

  test("other words rest on nothing until their author says so again, by either tool", async () => {
    const { id } = await publish();
    await w.plain("update_fact", { id, claim: "The choir pays nothing for the hall" });
    expect((await w.factOf(id)).restsOn).toBeNull();
    await w.plain("update_fact", { id, rests_on: RESTS });
    expect((await w.factOf(id)).restsOn?.files).toEqual(RESTS.files);
    const claim = "The choir pays a fee for the hall after all";
    const rests_on = { ...RESTS, files: ["fees/*.md"] };
    await w.plain("publish_fact", { claim, citations: "fees/may.md:1", supersedes: id, rests_on });
    expect((await w.factOf(id)).restsOn?.files).toEqual(["fees/*.md"]);
  });

  test("a name that could not be checked is refused, and nothing is stored", async () => {
    const call = publish({ rests_on: { ...RESTS, files: ["../letters/a.md"] } });
    await expect(call).rejects.toThrow(/rests_on\.files holds/);
  });

  test("a name that holds a secret is not kept, and the fact is", async () => {
    const files = [`backups/ghp_${"a1B2".repeat(9)}.txt`];
    const { id } = await publish({ rests_on: { ...RESTS, files } });
    expect((await w.factOf(id)).restsOn).toBeNull();
  });

  test("a teammate is shown the fact without its check or its files, and cannot set them", async () => {
    await s.choose(s.ann, PROJECT, "shared");
    await s.choose(s.bob, PROJECT, "shared");
    const [ann, bob] = [s.calls(s.ann, PROJECT), s.calls(s.bob, PROJECT)];
    const claim = "The spring concert is in the big hall";
    const { id } = await ann("publish_fact", { claim, citations: CHECKABLE, rests_on: RESTS });
    const theirs = await bob("search_facts", { id });
    expect(theirs.facts.map((fact) => fact.id)).toEqual([id]);
    expect(JSON.stringify(theirs)).not.toMatch(/minutes\/\*|a9ec4491|"check"/);
    const mine = await ann("search_facts", { id });
    expect(mine.facts[0]?.check).toContain("minutes/*.md");
    await expect(bob("update_fact", { id, rests_on: RESTS })).rejects.toThrow();
  });

  test("its author's download holds it, and a redaction takes it away", async () => {
    const { id } = await publish();
    const mine = await exportMine(w.portsWith(null), w.owner);
    expect(JSON.stringify(mine)).toContain("minutes/*.md at commit a9ec4491");
    expect(JSON.stringify(renderMine(mine))).toContain("Worked out from: minutes/*.md");
    await redactFact(w.portsWith(null), w.owner, { id });
    expect((await w.factOf(id)).restsOn).toBeNull();
  });
});
