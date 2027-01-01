/**
 * What a wish is never: another person's, or one in a project the person shares with others. Told
 * in a project several people share, a wish is still its person's own and reaches nobody else's
 * handshake, and nobody else can mark it. Run on the embedded store and on a server's.
 */
import { factDetail, showFact, wishesOf, wishFact } from "@uketsugi/core";
import { expect, test } from "vitest";
import { sharedWorld } from "./sharing-world.ts";
import { describeUseCases } from "./use-case-world.ts";

const PROJECT = "github.com/acme/wish-rules";

describeUseCases("a wish is its person's own", (w) => {
  const s = sharedWorld(w);

  test("another person's wish is in nobody's handshake but its person's, and nobody else can mark it", async () => {
    await s.choose(s.ann, PROJECT, "shared");
    await s.choose(s.bob, PROJECT, "shared");
    const ann = s.calls(s.ann, PROJECT);
    const claim = "I want answers in plain bullets";
    const made = await ann("publish_fact", {
      claim,
      citations: [{ kind: "person", who: "Ann", quote: claim }],
    });
    // Bob cannot mark Ann's fact.
    await expect(wishFact(s.ports, s.bob, made.id, true)).rejects.toThrow();
    expect(await wishesOf(s.ports, s.ann)).toEqual([]);
    await wishFact(s.ports, s.ann, made.id, true);
    expect((await wishesOf(s.ports, s.ann)).map((fact) => fact.id)).toEqual([made.id]);
    expect(await wishesOf(s.ports, s.bob)).toEqual([]);
    // Shown to the group, the fact is Bob's to read, and still not his to be told at the start.
    const { showing } = await factDetail(s.ports, s.ann, made.id);
    await showFact(s.ports, s.ann, made.id, { token: showing?.token ?? "" });
    expect(await s.seenBy(s.bob, made.id)).not.toBeNull();
    expect(await wishesOf(s.ports, s.bob)).toEqual([]);
    expect((await wishesOf(s.ports, s.ann)).map((fact) => fact.id)).toEqual([made.id]);
  });

  test("a fact that rests on more than the person's word cannot be a wish", async () => {
    const ann = s.calls(s.ann, PROJECT);
    const made = await ann("publish_fact", {
      claim: "Retries are five",
      citations: [{ kind: "person", who: "Ann", quote: "retries are five" }, "src/retry.ts:10-20"],
    });
    await expect(wishFact(s.ports, s.ann, made.id, true)).rejects.toThrow();
  });

  test("a yes marks only the text the person was asked about, not another stored text that publishes as the same fact", async () => {
    const ann = s.calls(s.ann, PROJECT);
    const stored = "Reviews happen in the morning";
    const made = await ann("publish_fact", {
      claim: stored,
      citations: [{ kind: "person", who: "Ann", quote: stored }],
    });
    // The question showed another spelling of it; the fact a publish returns is the stored one.
    await expect(
      wishFact(s.ports, s.ann, made.id, true, "REVIEWS happen in the morning"),
    ).rejects.toThrow();
    expect(await wishesOf(s.ports, s.ann)).not.toContainEqual(
      expect.objectContaining({ id: made.id }),
    );
    await wishFact(s.ports, s.ann, made.id, true, stored);
    expect((await wishesOf(s.ports, s.ann)).map((fact) => fact.id)).toContain(made.id);
  });
});
