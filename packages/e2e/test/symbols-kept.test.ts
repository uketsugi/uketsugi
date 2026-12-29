/** Two notes that differ in a symbol are two notes, to the merging job and to the digest alike. */
import { createWorker } from "@uketsugi/core";
import { expect, test } from "vitest";
import { candidate, FOUND, scripted, serverWith } from "./digest-world.ts";
import { describeUseCases } from "./use-case-world.ts";

describeUseCases("symbols that carry meaning", (w) => {
  test("the merging job leaves a note whose symbol differs, and merges the same note reworded", async () => {
    const worker = createWorker(w.portsWith(w.embedder));
    const less = await w.publish("The request timeout < 30s triggers a retry", "src/retry.ts:9");
    w.clock.advance(1_000);
    const more = await w.publish("the request timeout > 30s triggers a retry.", "docs/retry.md:2");
    await worker.drain();
    expect(await w.factOf(less.id)).toMatchObject({ status: "unconfirmed", supersededBy: null });
    expect(await w.factOf(more.id)).toMatchObject({ supersededBy: null });

    w.clock.advance(1_000);
    const again = await w.publish("The request timeout < 30s, triggers a retry", "docs/retry.md:4");
    await worker.drain();
    expect(await w.factOf(less.id)).toMatchObject({ status: "superseded", supersededBy: again.id });
  });

  test("the digest stores a candidate that differs from a held note in a symbol, and refuses its repeat", async () => {
    const runner = scripted({
      extract: () => ({
        facts: [
          candidate("The request timeout > 30s triggers a retry", ["src/queue/retry.ts:40-62"]),
          candidate("the request timeout < 30s triggers a retry.", ["src/queue/retry.ts:40-62"]),
        ],
      }),
    });
    const server = serverWith(w, runner);
    await server.call("publish_fact", {
      claim: "The request timeout < 30s triggers a retry",
      citations: "notes.md:1",
    });
    await server.end(FOUND);
    await server.drain();
    expect(server.reports[0]).toMatchObject({ written: 1, refused: { repeat: 1 } });
    const facts = await w.store.facts.list(w.scope, { project: server.project, limit: 50 });
    expect(facts.map((fact) => fact.claim).sort()).toEqual([
      "The request timeout < 30s triggers a retry",
      "The request timeout > 30s triggers a retry",
    ]);
  });
});
