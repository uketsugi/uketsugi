import { expect, test } from "vitest";
import { groupsWorld } from "./groups-world.ts";
import { describeUseCases } from "./use-case-world.ts";

const SAID = "Between us, Bob got this wrong twice.";

describeUseCases("whose words a teammate's agent is shown", (w) => {
  const g = groupsWorld(w);
  const P = "github.com/acme/words";

  async function annPublishes() {
    await g.choose(g.ann, P, "design");
    const ann = g.calls(g.ann, P);
    const mixed = await ann("publish_fact", {
      claim: "Greetings are cut at 200 characters, never truncated",
      citations: ["src/greet.ts:10", { kind: "person", who: "Ann", quote: `200 at most. ${SAID}` }],
    });
    const told = await ann("publish_fact", {
      claim: "Every time is stored in UTC",
      citations: [{ kind: "person", who: "Ann", quote: "we always use UTC" }],
    });
    return { ann, mixed, told };
  }

  test("Bob's brief marks nothing of Ann's as his person's, and leads with none of it", async () => {
    await annPublishes();
    const bob = await g.calls(g.bob, P)("search_facts", { query: "greetings characters" });
    const facts = bob.brief?.facts ?? [];
    expect(facts.length).toBeGreaterThan(0);
    expect(JSON.stringify(bob.brief)).not.toContain("cites your person");
    expect(JSON.stringify(bob)).not.toContain(SAID);
  });

  test("Ann's own brief still marks her own facts", async () => {
    await annPublishes();
    w.clock.advance(11 * 60 * 1000);
    const again = await g.calls(g.ann, P)("search_facts", { query: "time UTC" });
    expect(JSON.stringify(again.brief)).toContain("cites your person");
  });

  test("a quote reaches nobody but its author, the rest of the citation stays", async () => {
    const { ann, mixed } = await annPublishes();
    const bob = g.calls(g.bob, P);
    const found = await bob("search_facts", { query: "greetings characters" });
    expect(JSON.stringify(found)).not.toContain(SAID);
    expect(JSON.stringify(found.facts)).toContain("a person said so");
    expect(JSON.stringify(found.facts)).toContain("Ann");
    const byId = await bob("search_facts", { id: mixed.id });
    expect(JSON.stringify(byId)).not.toContain(SAID);
    const own = await ann("search_facts", { query: "greetings characters" });
    expect(JSON.stringify(own.facts)).toContain(SAID);
  });

  test("a teammate's fact that cites its author is not added below the limit as the reader's own", async () => {
    const { ann } = await annPublishes();
    await ann("publish_fact", {
      claim: "Greetings are stored in UTC",
      citations: ["src/greet.ts:20", { kind: "person", who: "Ann", quote: "greetings in UTC" }],
    });
    const found = await g.calls(g.bob, P)("search_facts", { query: "greetings", limit: 1 });
    expect(found.shown).toBe(1);
  });
});
