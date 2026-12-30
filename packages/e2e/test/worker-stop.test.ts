/** A stop is not a failure: a job a stopping worker cut short keeps all its attempts. */
import { createWorker, type Embedder } from "@uketsugi/core";
import { expect, test } from "vitest";
import { describeUseCases } from "./use-case-world.ts";

describeUseCases("a worker that is stopped", (w) => {
  /** An embedder that waits to be told how its one call ends. */
  function held() {
    let settle: (error: Error) => void = () => undefined;
    let begun: () => void = () => undefined;
    const started = new Promise<void>((resolve) => (begun = resolve));
    const model: Embedder = {
      model: w.embedder.model,
      dims: w.embedder.dims,
      embed: () =>
        new Promise((_, reject) => {
          settle = reject;
          begun();
        }),
    };
    return { model, started, end: (error: Error) => settle(error) };
  }

  test("five stops and one failure leave the job alive, and a stopped worker does not start", async () => {
    await w.publish("The gateway times out after three seconds", "src/gateway.ts:9");
    for (let stop = 0; stop < 5; stop++) {
      w.clock.advance(1_000);
      const embedding = held();
      const worker = createWorker(w.portsWith(embedding.model));
      const pass = worker.drain();
      await embedding.started;
      const stopping = worker.stop();
      embedding.end(new Error("cut short"));
      await Promise.all([pass, stopping]);
      expect(await w.store.jobs.counts(w.clock.now())).toMatchObject({ dead: 0 });
    }
    w.clock.advance(1_000);
    const failing = held();
    const worker = createWorker(w.portsWith(failing.model));
    const pass = worker.drain();
    await failing.started;
    failing.end(new Error("a real failure"));
    await pass;
    expect(await w.store.jobs.counts(w.clock.now())).toMatchObject({ dead: 0 });
    expect((await w.store.jobs.counts(w.clock.now())).waiting).toBeGreaterThan(0);

    await worker.stop();
    expect(() => worker.start()).toThrow(/stopped/);
  });
});
