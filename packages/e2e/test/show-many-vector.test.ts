/**
 * What a cut of a quote does to the fact's vector: it is made again, and a job is left on the fact
 * for a server's worker to make it, so none made from the words that were there stays.
 */
import { scopeOf, showFacts } from "@uketsugi/core";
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

  const modelPorts = () => ({ ...s.ports, embedder: w.embedder });

  /** A fact told in a shared project, with its vector made. */
  async function tell(project: string) {
    const model = modelPorts();
    await s.choose(s.ann, project, "shared");
    const made = await s.calls(s.ann, project)("publish_fact", told("Tuesdays are kept free"));
    await w.runJobs(model);
    return made;
  }

  /** The cut of its quote to the words after. */
  async function cut(project: string, id: string) {
    const model = modelPorts();
    const showing = await s.offered(project, id);
    await showFacts(model, s.ann, {
      facts: [
        {
          id,
          token: showing.token,
          quotes: [{ words: 0, citation: 0, quote: "We keep Tuesdays free" }],
        },
      ],
    });
  }

  test("a cut makes the fact's vector again, so none made from what was there stays", async () => {
    const project = "github.com/acme/many-vector";
    const made = await tell(project);
    const vectorOf = async () => (await s.ports.store.facts.get(scopeOf(s.ann), made.id))?.embedded;
    expect(await vectorOf()).toBe(true);
    await cut(project, made.id);
    expect(await vectorOf()).toBe(false);
    await w.runJobs(modelPorts());
    expect(await vectorOf()).toBe(true);
  });

  test("a cut leaves the job that makes the vector again, on the fact, for a server's worker to take", async () => {
    const project = "github.com/acme/many-vector-job";
    const made = await tell(project);
    await w.takeJobs(made.id);
    await cut(project, made.id);
    expect(await w.takeJobs(made.id)).toContain("embed");
  });
});
