/**
 * A fact held back and a shared one of the same person say much the same: the model is asked about
 * the pair, though a merge never joins it. "Same" merges nothing; "contradicts" flags each fact in
 * its own audience.
 */
import { createApp, createTokenIdentity, createWorker, scopeOf, type Caller } from "@uketsugi/core";
import { toolCaller } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import { FOUND, scripted } from "./digest-world.ts";
import { CHECKABLE, sharedWorld, TESTIMONY } from "./sharing-world.ts";
import { CLIENT, describeUseCases } from "./use-case-world.ts";

describeUseCases("a reading among a person's two audiences", (w) => {
  const s = sharedWorld(w);

  /** Ann publishes a shared fact and one held back, ends her session, and a model with this verdict reads it. */
  async function read(project: string, verdict: "same" | "contradicts", claims: [string, string]) {
    const runner = scripted({
      judge: ({ pairs }) => ({ verdicts: pairs.map(({ n }) => ({ n, verdict })) }),
    });
    const worker = createWorker({ ...w.portsWith(w.embedder), runner });
    const ports = { ...w.portsWith(w.embedder), runner, store: worker.store };
    const app = createApp({ ...ports, identity: createTokenIdentity(ports) });
    const calls = (who: Caller) => toolCaller(app, who, CLIENT, project);
    await s.choose(s.ann, project, "shared");
    const conversation = { client: CLIENT.name, id: "of-ann", project };
    const shared = await calls(s.ann)("publish_fact", { claim: claims[0], citations: CHECKABLE });
    const held = await calls(s.ann)("publish_fact", { claim: claims[1], citations: [TESTIMONY] });
    expect([shared.audience, held.audience]).toEqual(["shared", "private"]);
    await app.noteSession(s.ann, conversation, FOUND);
    await app.endSession(s.ann, conversation);
    while ((await worker.drain()) > 0);
    const flags = async (id: string) => {
      const open = await w.store.review.openFlags(scopeOf(s.ann), [id]);
      return open.map((flag) => flag.kind);
    };
    return { runner, ids: [shared.id, held.id], flags, project };
  }

  test("a pair that says the same is asked and merges nothing: both facts stay", async () => {
    const project = "github.com/acme/digest-audiences-same";
    const seen = await read(project, "same", [
      "The webhook queue retries a failed delivery five times",
      "A failed delivery is retried five times by the webhook queue",
    ]);
    expect(seen.runner.askedFor("digest.judge")).toHaveLength(1);
    const page = await w.store.facts.list(scopeOf(s.ann), { project, limit: 10 });
    const live = page.filter((fact) => fact.supersededBy === null).map((fact) => fact.id);
    expect(live).toEqual(expect.arrayContaining(seen.ids));
    expect(await seen.flags(seen.ids[0] ?? "")).toEqual([]);
  });

  test("a pair that contradicts is asked once, and each fact is flagged in its own audience", async () => {
    const seen = await read("github.com/acme/digest-audiences-contradicts", "contradicts", [
      "The webhook queue retries a failed delivery five times",
      "A failed delivery is retried three times by the webhook queue",
    ]);
    expect(seen.runner.askedFor("digest.judge")).toHaveLength(1);
    for (const id of seen.ids) expect(await seen.flags(id)).toEqual(["possible_contradiction"]);
  });
});
