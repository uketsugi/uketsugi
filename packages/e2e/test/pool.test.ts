/**
 * The pool: a search from a folder or from `me` reads all of the person's folders and `me`, in one
 * ranking, and says which project a fact from elsewhere is kept in. A repository's project and a
 * named one read only themselves and are read by no search from elsewhere. A pool is one person's.
 */
import { createNamedProject } from "@uketsugi/core";
import { expect, test } from "vitest";
import { CHECKABLE, TESTIMONY } from "./sharing-world.ts";
import { describeUseCases } from "./use-case-world.ts";
import { groupsWorld } from "./groups-world.ts";

describeUseCases("a person's pool of folders and me", (w) => {
  const s = groupsWorld(w);
  let made = 0;
  const unique = () => (made += 1);
  const folder = (machine = "sandbox") => `file://${machine}/home/ann/pool-${unique()}`;

  const store = async (project: string, claim: string, who = s.ann) =>
    s.calls(who, project)("publish_fact", { claim, citations: TESTIMONY });
  const search = (project: string, query: string, who = s.ann) =>
    s.calls(who, project)("search_facts", { query });
  const claims = async (project: string, query: string, who = s.ann) =>
    (await search(project, query, who)).facts.map((fact) => fact.claim);

  test("me exists for everyone without being made, and a fact told there is found from a folder, labelled", async () => {
    const claim = "Ana cannot fly on Sundays, said the person about the lisbon trip";
    await store("me", claim);
    const found = await search(folder(), "Ana fly Sundays lisbon trip");
    expect(found.facts.map((fact) => fact.claim)).toEqual([claim]);
    expect(found.facts[0]?.project).toBe("me");
    expect(found.message ?? "").not.toContain("nothing found");
  });

  test("a fact told in one folder is found from another, and says which; one of the folder's own says nothing", async () => {
    const [one, other] = [folder(), folder()];
    const told = "The payment terms of the orchard client are forty five days";
    await store(one, told);
    const own = "Orchard invoices go out on the first of the month";
    await store(other, own);
    const found = await search(other, "orchard payment terms invoices");
    const byClaim = new Map(found.facts.map((fact) => [fact.claim, fact]));
    expect(byClaim.get(told)?.project).toBe(one);
    expect(byClaim.get(own)?.project).toBeUndefined();
  });

  test("the label is in the text a client shows, and a fact found from me is labelled with its folder", async () => {
    const one = folder();
    await store(one, "The plumber's leak repair is due in march");
    const rendered = await s.calls(s.ann, "me")("search_facts", { query: "plumber leak repair" });
    expect(rendered.facts.map((fact) => fact.project)).toEqual([one]);
  });

  test("a repository reads only itself and no search from elsewhere reads it", async () => {
    const repository = `github.com/acme/pool-${unique()}`;
    const inRepository = "The gateway rotates the zebra signing keys nightly";
    const inFolder = "The zebra signing keys of the folder rotate weekly";
    await store(repository, inRepository);
    const here = folder();
    await store(here, inFolder);
    expect(await claims(repository, "zebra signing keys rotate")).toEqual([inRepository]);
    expect(await claims(here, "zebra signing keys rotate")).toEqual([inFolder]);
    expect(await claims("me", "zebra signing keys rotate")).toEqual([inFolder]);
  });

  test("a named project reads only itself and no search from elsewhere reads it", async () => {
    const slug = `wall-${unique()}`;
    await createNamedProject(s.ports, await s.again(s.ann), { slug });
    const named = `me/${slug}`;
    const inNamed = "The walled quokka budget is twelve thousand";
    const inFolder = "The quokka budget of the folder is eight thousand";
    await store(named, inNamed);
    const here = folder();
    await store(here, inFolder);
    expect(await claims(named, "quokka budget")).toEqual([inNamed]);
    expect(await claims(here, "quokka budget")).toEqual([inFolder]);
    expect(await claims("me", "quokka budget")).toEqual([inFolder]);
  });

  test("a pool is one person's: the same folder name and me, and a fact the other shared, show nothing of the other's", async () => {
    const shared = `file://sandbox/home/demo/pool-${unique()}`;
    const repository = `github.com/acme/pool-shared-${unique()}`;
    await s.choose(s.bob, repository, "design");
    await store(shared, "Ann keeps the walrus invoice at the back door", s.ann);
    await store(shared, "Bob keeps the walrus invoice in the garage", s.bob);
    await store("me", "Bob's own walrus note: the invoice is in the shed", s.bob);
    await store(repository, "The walrus invoice is built by the billing job", s.bob);
    await s.choose(s.ann, repository, "design");
    // Ann's pool, from the folder and from me.
    for (const from of [shared, "me", folder()]) {
      const found = await search(from, "walrus invoice", s.ann);
      const text = JSON.stringify(found);
      expect(text).not.toContain("Bob");
      expect(text).not.toContain("garage");
      expect(text).not.toContain("shed");
      expect(text).not.toContain("billing job");
      expect(text).not.toContain(repository);
      expect(found.facts.map((fact) => fact.claim)).toContain(
        "Ann keeps the walrus invoice at the back door",
      );
    }
    const bobs = JSON.stringify(await search(shared, "walrus invoice", s.bob));
    expect(bobs).not.toContain("back door");
    // Nothing at all of a folder's in a search by someone who has nothing: not a count, not a hint.
    const cy = await search(folder(), "walrus invoice", s.cy);
    expect(cy.facts).toEqual([]);
    expect(cy.matched).toBe(0);
    expect(JSON.stringify(cy)).not.toContain(shared);
  });

  test("a fact with a label can be acted on by its project, and the session's own is told the right one", async () => {
    const [kept, here] = [folder(), folder()];
    await store(kept, "The heron feeder holds two kilos of seed");
    const [fact] = (await search(here, "heron feeder seed")).facts;
    expect(fact?.id).toBeDefined();
    const id = fact?.id ?? "";
    const refused = await s
      .calls(s.ann, here)("update_fact", {
        id,
        claim: "The heron feeder holds three kilos of seed",
      })
      .then(
        () => "",
        (error: unknown) => String(error),
      );
    expect(refused).toContain(kept);
    const done = await s.calls(s.ann, kept)("update_fact", {
      id,
      claim: "The heron feeder holds three kilos of seed",
    });
    expect(done.id).toBe(id);
    expect(await claims(here, "heron feeder seed")).toEqual([
      "The heron feeder holds three kilos of seed",
    ]);
  });

  test("file:///path is the folder of an unnamed machine, the same as under the machine's name", async () => {
    const path = `/home/ann/pool-path-${unique()}`;
    await store(`file://jason-mini${path}`, "The loom shed latchkey is under the blue pot");
    const found = await search(`file://${path}`, "loom shed latchkey");
    expect(found.facts.map((fact) => fact.claim)).toEqual([
      "The loom shed latchkey is under the blue pot",
    ]);
    expect(found.project).toBe(`file://jason-mini${path}`);
  });

  const refusedWith = (call: Promise<unknown>) =>
    call.then(
      () => "",
      (error: unknown) => String(error),
    );

  test("a wall holds for a write as for a read: every tool that takes a fact's id, between every pair of kinds", async () => {
    const slug = `wall-w-${unique()}`;
    await createNamedProject(s.ports, await s.again(s.ann), { slug });
    const kinds: Record<string, { key: string; pooled: boolean; claim: string; id: string }> = {
      repository: { key: `github.com/acme/pool-w-${unique()}`, pooled: false, claim: "", id: "" },
      named: { key: `me/${slug}`, pooled: false, claim: "", id: "" },
      folder: { key: folder(), pooled: true, claim: "", id: "" },
      otherFolder: { key: folder(), pooled: true, claim: "", id: "" },
      me: { key: "me", pooled: true, claim: "", id: "" },
    };
    const words = ["otter", "marmot", "badger", "weasel", "ferret"];
    for (const [index, kind] of Object.keys(kinds).entries()) {
      const one = kinds[kind];
      if (one === undefined) continue;
      one.claim = `The ${words[index]} gate latch is ${index} turns`;
      one.id = (await store(one.key, one.claim)).id;
    }
    for (const [fromKind, from] of Object.entries(kinds)) {
      for (const [toKind, to] of Object.entries(kinds)) {
        if (fromKind === toKind) continue;
        const named = from.pooled && to.pooled;
        const where = `${fromKind} -> ${toKind}`;
        const refusals = await Promise.all([
          refusedWith(s.calls(s.ann, from.key)("update_fact", { id: to.id, claim: "Changed" })),
          refusedWith(
            s.calls(s.ann, from.key)("publish_fact", {
              claim: "Changed",
              citations: TESTIMONY,
              supersedes: to.id,
            }),
          ),
        ]);
        for (const text of refusals) {
          expect(text, where).not.toBe("");
          expect(text.includes(`is kept under ${to.key},`), where).toBe(named);
        }
        const byId = await s.calls(s.ann, from.key)("search_facts", { id: to.id });
        expect(byId.facts, where).toEqual([]);
        expect(JSON.stringify(byId).includes(to.claim), where).toBe(false);
      }
    }
    for (const one of Object.values(kinds)) {
      const found = await s.calls(s.ann, one.key)("search_facts", { id: one.id });
      expect(found.facts.map((fact) => fact.claim)).toEqual([one.claim]);
    }
  });

  test("a fact another person shared in a repository cannot be changed from the pool or from another repository", async () => {
    const theirs = `github.com/acme/pool-theirs-${unique()}`;
    await s.choose(s.bob, theirs, "design");
    await s.choose(s.ann, theirs, "design");
    const claim = "The kestrel box lid opens with two hands";
    const { id } = await s
      .calls(s.bob, theirs)("publish_fact", { claim, citations: CHECKABLE })
      .then((made) => made);
    for (const from of [folder(), "me", `github.com/acme/pool-mine-${unique()}`]) {
      const text = await refusedWith(s.calls(s.ann, from)("update_fact", { id, claim: "Changed" }));
      expect(text, from).not.toBe("");
      expect(text, from).not.toContain(theirs);
    }
    expect(await claims(theirs, "kestrel box lid", s.bob)).toEqual([claim]);
  });

  test("at a small size the wanted fact is found from another folder and is among the first", async () => {
    const names = Array.from({ length: 10 }, (_, i) => folder(`size${i}`));
    const wanted = "Payment terms for the Orchard bakery invoices are 45 days, not 30";
    for (const [i, project] of names.entries()) {
      for (let t = 0; t < 3; t++) {
        const claim =
          i === 4 && t === 0
            ? wanted
            : `Payment terms for client${i}x${t} invoices are ${10 + i + t} days`;
        await store(project, claim);
      }
    }
    const found = await s.calls(s.ann, names[7] ?? "")("search_facts", {
      query: "payment terms for the Orchard bakery invoice",
    });
    const place = found.facts.findIndex((fact) => fact.claim === wanted);
    expect(place).toBeGreaterThanOrEqual(0);
    expect(place).toBeLessThan(3);
    expect(found.facts[place]?.project).toBe(names[4]);
    expect(found.facts.length).toBeLessThanOrEqual(12);
  });
});
