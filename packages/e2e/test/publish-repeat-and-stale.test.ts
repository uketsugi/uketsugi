/** Two writes that must not both land: a repeat in a shared project, and a correction made from a stale read. */
import { expect, test } from "vitest";
import { CHECKABLE, sharedWorld } from "./sharing-world.ts";
import { describeUseCases, PROJECT } from "./use-case-world.ts";

describeUseCases("a repeat and a late correction", (w) => {
  const s = sharedWorld(w);

  test("the same claim published twice in a shared project is one fact, not created the second time", async () => {
    await s.choose(s.ann, PROJECT, "shared");
    const ann = s.calls(s.ann, PROJECT);
    const claim = "Webhooks are retried by the queue five times";
    const first = await ann("publish_fact", { claim, citations: CHECKABLE });
    expect(first).toMatchObject({ created: true, audience: "shared" });
    w.clock.advance(1_000);
    const again = await ann("publish_fact", { claim, citations: CHECKABLE });
    expect(again).toMatchObject({ id: first.id, created: false });
  });

  test("a correction made from a read that went stale is refused, and the earlier one stands", async () => {
    const made = await w.publish("The limit is five", "src/limit.ts:3");
    let reads = 0;
    const read = w.store.facts.get.bind(w.store.facts);
    const facts = Object.create(w.store.facts) as typeof w.store.facts;
    facts.get = async (scope, id) => {
      const fact = await read(scope, id);
      reads += 1;
      // Another correction lands after this call has read the fact and before it writes.
      if (reads === 1) await w.plain("update_fact", { id: made.id, claim: "The limit is six" });
      return fact;
    };
    const store = Object.assign(Object.create(w.store) as typeof w.store, { facts });
    const late = w.callsOn({ ...w.portsWith(null), store });
    await expect(late("update_fact", { id: made.id, claim: "The limit is seven" })).rejects.toThrow(
      /changed while this call was being prepared/,
    );
    expect((await w.factOf(made.id)).claim).toBe("The limit is six");
  });
});
