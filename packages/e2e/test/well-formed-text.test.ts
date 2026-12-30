/** What an agent sends is stored whole: a cut character does not cost it the call. */
import { expect, test } from "vitest";
import { describeUseCases } from "./use-case-world.ts";

const CUT = "ok \ud83d here";
const MENDED = "ok � here";

describeUseCases("text with a lone surrogate or a NUL", (w) => {
  test("a lone surrogate in a claim is mended to U+FFFD, and the note is kept", async () => {
    const made = await w.publish(`Webhooks retry ${CUT}`, "src/queue/retry.ts:4");
    expect(made.created).toBe(true);
    expect((await w.factOf(made.id)).claim).toBe(`Webhooks retry ${MENDED}`);
  });

  test("one in a citation's quote is mended too", async () => {
    const said = { kind: "person", who: "the on-call engineer", quote: CUT };
    const made = await w.publish("Pages go to the on-call engineer", [said, "src/pager.ts:2"]);
    const quotes = (await w.factOf(made.id)).citations.flatMap(({ citation }) =>
      citation.kind === "person" ? [citation.quote] : [],
    );
    expect(quotes).toEqual([MENDED]);
  });

  test("a NUL in a search's query is taken out, and the search answers", async () => {
    await w.publish("Webhooks retry five times", "src/queue/retry.ts:4");
    const found = await w.plain("search_facts", { query: "webhooks\u0000 retry" });
    expect(found.facts.length).toBeGreaterThan(0);
  });

  test("a NUL in a claim is not stored, as before", async () => {
    const made = await w.publish("Cache\u0000 keys expire nightly", "src/cache.ts:4");
    expect((await w.factOf(made.id)).claim).toBe("Cache keys expire nightly");
  });
});
