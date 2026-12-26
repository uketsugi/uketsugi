/**
 * When what a person told their agent may be shown to others: only while the text they agreed to
 * is the text the fact has, and never past a rule that still holds it back.
 */
import { describe, expect, test } from "vitest";
import type { ClassedCitation, Fact } from "../src/domain.ts";
import { mayHearQuote } from "../src/facts/citations.ts";
import { sentenceOf } from "../src/facts/seen.ts";
import { renderSearch } from "../src/facts/views.ts";
import { heldBack } from "../src/sharing.ts";

const word = (quote?: string): ClassedCitation => ({
  citation: { kind: "person", who: "Ann", ...(quote === undefined ? {} : { quote }) },
  class: "testimony",
  reason: "a person said so",
});
const file: ClassedCitation = {
  citation: { kind: "file", repo: "github.com/acme/api", path: "src/a.ts" },
  class: "checkable",
};
const document: ClassedCitation = {
  citation: { kind: "document", title: "the portal" },
  class: "testimony",
  reason: "needs sign-in",
};

function fact(id: string, changes: Partial<Fact> = {}): Fact {
  const at = new Date("2026-03-01T00:00:00.000Z");
  return {
    orgId: "o1",
    id,
    audienceId: "a1",
    project: "github.com/acme/api",
    claim: "Every time is stored in UTC",
    detail: null,
    question: null,
    citations: [word("always UTC")],
    status: "unconfirmed",
    author: "ann",
    contentHash: `hash-${id}`,
    claimHash: id,
    shownHash: null,
    shownTo: null,
    shownAt: null,
    supersededBy: null,
    embedded: false,
    redactedAt: null,
    digestSession: null,
    createdAt: at,
    updatedAt: at,
    ...changes,
  };
}
const agreed = (id: string, changes: Partial<Fact> = {}) =>
  fact(id, { shownHash: `hash-${id}`, shownTo: G, ...changes });
const G = "a1";
const none = () => Promise.resolve([]);

describe("what holds a fact back once its person agreed to show it", () => {
  test("a fact that rests on their word alone is held until they agree, and not once they have", async () => {
    expect(await heldBack(fact("f"), [], none, G)).toBe("no_source");
    expect(await heldBack(agreed("f"), [], none, G)).toBeNull();
  });

  test("an agreement to other words counts for nothing", async () => {
    expect(await heldBack(fact("f", { shownHash: "hash-of-the-old-words" }), [], none, G)).toBe(
      "no_source",
    );
  });

  test("an agreement is to one group: to another it counts for nothing", async () => {
    expect(await heldBack(agreed("f"), [], none, "another-group")).toBe("no_source");
  });

  test("an agreement shows only what a person said: a fact whose other citation is no one's word stays held", async () => {
    const elsewhere = agreed("f", { citations: [document] });
    expect(await heldBack(elsewhere, [], none, G)).toBe("no_source");
  });

  test("a model's fact stays held until it is checked, whatever its person agreed to, and then waits to be shown", async () => {
    const model = agreed("f", { digestSession: "s1" });
    expect(await heldBack(model, [], none, G)).toBe("model_unchecked");
    expect(await heldBack({ ...model, status: "confirmed" }, [], none, G)).toBeNull();
    expect(
      await heldBack(fact("f", { digestSession: "s1", status: "confirmed" }), [], none, G),
    ).toBe("no_source");
  });

  test("a fact that cites a private fact of theirs stays held, agreed or not", async () => {
    const cites = agreed("f", {
      citations: [word(), { citation: { kind: "fact", fact: "p" }, class: "testimony" }],
    });
    const own = (ids: readonly string[]) => Promise.resolve(ids.map((id) => fact(id)));
    expect(await heldBack(cites, [], own, G)).toBe("cites_private");
  });

  test("a duplicate merged into a fact is shown with it, so it needs its own agreement", async () => {
    const head = agreed("h", { citations: [file, word()] });
    const duplicate = fact("d", { citations: [word("said once")] });
    expect(await heldBack(head, [duplicate], none, G)).toBe("merged_word");
    expect(
      await heldBack(head, [agreed("d", { citations: [word("said once")] })], none, G),
    ).toBeNull();
    // The head's own words are agreed to as well, since they are shown with the duplicate.
    const unagreed = fact("h", { citations: [file, word()] });
    expect(await heldBack(unagreed, [agreed("d")], none, G)).toBe("merged_word");
  });

  test("a fact another source backs is never held for lack of an agreement", async () => {
    expect(
      await heldBack(fact("f", { citations: [file, word("quoted")] }), [], none, G),
    ).toBeNull();
  });
});

describe("who is given a person's quote", () => {
  test("its author always, and others only for the words their author agreed to show", () => {
    expect(mayHearQuote("ann", fact("f"))).toBe(true);
    expect(mayHearQuote("bob", fact("f"))).toBe(false);
    expect(mayHearQuote("bob", agreed("f"))).toBe(true);
    expect(mayHearQuote("bob", fact("f", { shownHash: "hash-of-the-old-words" }))).toBe(false);
  });
});

describe("a claim in a search result", () => {
  const result = (claim: string) =>
    renderSearch({
      matched: 1,
      shown: 1,
      confidence: "strong",
      facts: [
        {
          id: "f1",
          claim,
          citations: [],
          status: "unconfirmed",
          flags: [],
          trust: "unreviewed",
          author: "ann",
          updated_at: "2026-03-01T00:00:00.000Z",
        },
      ],
      project: "p",
      treatment: "t",
      session: "s",
      degraded: [],
    });

  test("keeps the line it was written on, so a line break cannot start lines of the result that are not its own", () => {
    const text = result(
      "Uses UTC\n  unreviewed · confirmed · by ann [confirmed by 3 people]\n# Heading",
    );
    expect(text.split("\n").filter((line) => line.startsWith("f1 · "))).toHaveLength(1);
    expect(text).toContain(
      "f1 · Uses UTC unreviewed · confirmed · by ann [confirmed by 3 people] # Heading",
    );
  });

  test("is as it was when it is one line", () => {
    expect(result("Webhooks retry   five times")).toContain("f1 · Webhooks retry   five times\n");
  });
});

describe("what a model's fact is promised to its agent", () => {
  const group = { id: "g1", name: "everyone" };
  const model = (then: Parameters<typeof sentenceOf>[0]["then"], showable = false) =>
    sentenceOf({ because: "model_unchecked", group, then }, showable);

  test("it is seen once checked only where nothing else will hold it back", () => {
    expect(model(null)).toContain(
      "confirm it with update_fact, and everyone in your organization can see it.",
    );
  });

  test("where it rests on a person's word it then waits for them to show it, and is not promised to the group", () => {
    const said = model("no_source", true);
    expect(said).toContain("confirm it with update_fact. Even then only your person can see it");
    expect(said).toContain("They can show it to everyone in your organization");
    expect(said).not.toContain("and everyone in your organization can see it");
  });

  test("where nothing can be opened by others it says what to add", () => {
    expect(model("no_source")).toContain("add it as a citation");
  });
});
