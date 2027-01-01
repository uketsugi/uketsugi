/**
 * What a cut of a quote does to the fact's vector: it is made again, and a job is left on the fact
 * for a server's worker to make it, so none made from the words that were there stays.
 */
import { listShowable, scopeOf, showFacts } from "@uketsugi/core";
import { expect, test } from "vitest";
import { sharedWorld } from "./sharing-world.ts";
import { describeUseCases } from "./use-case-world.ts";

const QUOTE = "We keep Tuesdays free, my mother is in chemotherapy, and the rest is flexible";
const told = (claim: string) => ({
  claim,
  citations: [{ kind: "person", who: "Ann", quote: QUOTE }],
});

describeUseCases("a cut and the fact's vector", (w) => {
  const s = sharedWorld(w);

  async function offeredOf(project: string, id: string) {
    const { facts } = await listShowable(s.ports, s.ann, { project });
    const offered = facts.find((fact) => fact.id === id);
    if (offered === undefined) throw new Error("the fact is not offered");
    return offered.showing;
  }

  test("a cut makes the fact's vector again, so none made from what was there stays", async () => {
    const project = "github.com/acme/many-vector";
    const model = { ...s.ports, embedder: w.embedder };
    await s.choose(s.ann, project, "shared");
    const made = await s.calls(s.ann, project)("publish_fact", told("Tuesdays are kept free"));
    const vectorOf = async () => (await s.ports.store.facts.get(scopeOf(s.ann), made.id))?.embedded;
    await w.runJobs(model);
    expect(await vectorOf()).toBe(true);
    const showing = await offeredOf(project, made.id);

    await showFacts(model, s.ann, {
      facts: [
        {
          id: made.id,
          token: showing.token,
          quotes: [{ words: 0, citation: 0, quote: "We keep Tuesdays free" }],
        },
      ],
    });

    expect(await vectorOf()).toBe(false);
    await w.runJobs(model);
    expect(await vectorOf()).toBe(true);
  });

  test("a cut leaves the job that makes the vector again, on the fact, for a server's worker to take", async () => {
    const project = "github.com/acme/many-vector-job";
    const model = { ...s.ports, embedder: w.embedder };
    await s.choose(s.ann, project, "shared");
    const made = await s.calls(s.ann, project)("publish_fact", told("Tuesdays are kept free"));
    await w.runJobs(model);
    await w.takeJobs(made.id);
    const showing = await offeredOf(project, made.id);

    await showFacts(model, s.ann, {
      facts: [
        {
          id: made.id,
          token: showing.token,
          quotes: [{ words: 0, citation: 0, quote: "We keep Tuesdays free" }],
        },
      ],
    });

    expect(await w.takeJobs(made.id)).toContain("embed");
  });
});
