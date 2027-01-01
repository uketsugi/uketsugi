/**
 * A project that is new to the memory says where the person's facts stand under a folder named
 * like the repository (`git init` in `foo`, then an origin `x/foo`), on every road, and says it is
 * a guess by name. It names no other project, however recently written or however well it matches:
 * where the names differ nothing is said.
 */
import { NOTHING_FOUND } from "@uketsugi/contracts";
import { toolCaller } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import { sharedWorld, TESTIMONY } from "./sharing-world.ts";
import { CLIENT, describeUseCases } from "./use-case-world.ts";

describeUseCases("a project renamed under the person's feet", (w) => {
  const shared = sharedWorld(w);
  const calls = (project: string) => toolCaller(w.app, w.owner, CLIENT, project);
  const store = (project: string, claim: string) =>
    calls(project)("publish_fact", { claim, citations: TESTIMONY });
  const ask = (project: string, query: string) => calls(project)("search_facts", { query });

  test("a folder told facts and then given an origin of its name hears where they stand and to Join", async () => {
    const folder = "file://ann-mini/home/ann/allotments";
    await store(folder, "The waiting list for the plots is kept by Priya");
    w.clock.advance(1000);
    const found = await ask("github.com/plotdemo/allotments", "who keeps the waiting list");
    expect(found.facts).toEqual([]);
    expect(found.message).toContain(`1 under ${folder}`);
    expect(found.message).toContain("guess by name");
    expect(found.message).toContain("Join");
    expect(found.message).toContain("Projects page");
    // Once the new name holds a fact of the person's, the search answers as it always did.
    await store("github.com/plotdemo/allotments", "The waiting list is kept by Priya");
    const held = await ask("github.com/plotdemo/allotments", "who keeps the waiting list");
    expect(held.facts.length).toBeGreaterThan(0);
    expect(held.message ?? "").not.toContain("under");
  });

  test("where the names differ nothing is said, whatever was written last or matches best", async () => {
    await store("file://ann-mini/home/ann/rn", "The hall key is held by the caretaker, Mr Osei");
    w.clock.advance(1000);
    const renamed = await ask("github.com/plotdemo/hall-committee", "who holds the hall key");
    expect(renamed.message).toBe(NOTHING_FOUND);
    // Another repository's origin changed: the same.
    await store("github.com/acme/ledger", "Invoices are paid within thirty days of the date");
    w.clock.advance(1000);
    const moved = await ask("github.com/acme/ledger-new", "how long to pay an invoice");
    expect(moved.message).toBe(NOTHING_FOUND);
    // A project that is not a repository, or that holds facts, is answered as before.
    const folder = await ask("file://ann-mini/home/ann/blank", "how long to pay an invoice");
    expect(folder.message).toBe(NOTHING_FOUND);
    const zebra = await ask("github.com/acme/ledger", "zebra xylophone quartz");
    expect(zebra.message).toBe(NOTHING_FOUND);
  });

  test("a new project among forty gets no other project's facts in fifteen generic questions", async () => {
    const topics = ["deploy", "tests", "reviews", "errors", "backups", "alerts", "releases"];
    for (let i = 0; i < 40; i += 1) {
      const project = i % 2 === 0 ? `github.com/forty/p${i}` : `file://ann-mini/home/ann/p${i}`;
      for (const topic of topics.slice(i % 3, (i % 3) + 3)) {
        await store(project, `How we handle ${topic} in project ${i}: see the runbook`);
      }
      w.clock.advance(1000);
    }
    let hinted = 0;
    for (let q = 0; q < 15; q += 1) {
      const found = await ask(`github.com/forty/new${q}`, `how do we handle ${topics[q % 7]}`);
      if (found.message !== NOTHING_FOUND) hinted += 1;
    }
    expect(hinted).toBe(0);
  });

  test("what another person holds is never named, counted or hinted at", async () => {
    const bobs = shared.calls(shared.bob, "file://bob-mac/home/bob/garden");
    await bobs("publish_fact", {
      claim: "The gate code of the garden shed is four nine one",
      citations: TESTIMONY,
    });
    w.clock.advance(1000);
    const anns = shared.calls(shared.ann, "github.com/anncorp/garden");
    const found = await anns("search_facts", { query: "gate code of the garden shed" });
    expect(found.facts).toEqual([]);
    expect(found.message).toBe(NOTHING_FOUND);
    // Bob, in a new origin of the folder's name, does hear of his.
    const hers = await shared.calls(shared.bob, "github.com/bobco/garden")("search_facts", {
      query: "gate code of the garden shed",
    });
    expect(hers.message).toContain("1 under file://bob-mac/home/bob/garden");
  });

  test("a search that finds facts answers as it did, whatever folders hold", async () => {
    const project = "github.com/plotdemo/steady";
    await store(project, "The compost bins are emptied on the first Sunday");
    const before = await ask(project, "compost bins emptied");
    expect(before.facts.length).toBe(1);
    expect(before.message).toBeUndefined();
    await store("file://ann-mini/home/ann/steady", "The compost bins are emptied on Saturday");
    expect(await ask(project, "compost bins emptied")).toEqual(before);
  });
});
