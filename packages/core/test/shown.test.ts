/**
 * When what a person told their agent may be shown to others: only while the text they agreed to
 * is the text the fact has, and never past a rule that still holds it back.
 */
import { describe, expect, test } from "vitest";
import type { ClassedCitation, Fact } from "../src/domain.ts";
import { mayHearQuote } from "../src/facts/hearing.ts";
import { sentenceOf } from "../src/facts/seen.ts";
import { renderSearch } from "../src/facts/views.ts";
import { heldBack } from "../src/sharing.ts";
import { mergedWords, offerOf, toShow } from "../src/facts/showing.ts";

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

const onlyMine: ClassedCitation = {
  citation: { kind: "file", repo: "me", path: "lease.pdf", lines: "3" },
  class: "testimony",
  reason: "a file only you have",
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
    wishedHash: null,
    restsOn: null,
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

  test("a fact on a file only its person has, or a document that needs sign-in, is shown as their word is", async () => {
    for (const citations of [[document], [onlyMine]]) {
      expect(await heldBack(fact("f", { citations }), [], none, G)).toBe("no_source");
      expect(await heldBack(agreed("f", { citations }), [], none, G)).toBeNull();
    }
  });

  test("an agreement shows only what a person has: a fact whose only citation is a hunch stays held", async () => {
    const hunch: ClassedCitation = {
      citation: { kind: "observation", text: "looked right" },
      class: "testimony",
      reason: "a local observation",
    };
    expect(await heldBack(agreed("f", { citations: [hunch] }), [], none, G)).toBe("no_source");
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

describe("what holds a fact back for the contact it holds", () => {
  const phoned = (id: string, changes: Partial<Fact> = {}) =>
    fact(id, { claim: "Call the plumber on +1 415 555 2671", citations: [file], ...changes });

  const agreedPhone = (id: string) => phoned(id, { shownHash: `hash-${id}`, shownTo: G });

  test("a fact another source backs is held while it holds a phone number or an e-mail address, and released once its person agreed", async () => {
    expect(await heldBack(phoned("f"), [], none, G)).toBe("has_contact");
    expect(await heldBack(phoned("f", { claim: "Mail joe@corp.io" }), [], none, G)).toBe(
      "has_contact",
    );
    expect(await heldBack(agreedPhone("f"), [], none, G)).toBeNull();
  });

  test("a contact in the detail or in a quote holds a fact as one in the claim does", async () => {
    expect(
      await heldBack(fact("f", { citations: [file], detail: "at 415-555-2671" }), [], none, G),
    ).toBe("has_contact");
    const quoted = fact("f", { citations: [file, word("ask joe@corp.io")] });
    expect(await heldBack(quoted, [], none, G)).toBe("has_contact");
  });

  test("an address on a documentation domain, and a fact with no contact, are not held", async () => {
    expect(
      await heldBack(fact("f", { claim: "Mail joe@example.com", citations: [file] }), [], none, G),
    ).toBeNull();
    expect(await heldBack(fact("f", { citations: [file] }), [], none, G)).toBeNull();
  });

  test("an agreement to other words, or to another group, counts for nothing", async () => {
    expect(
      await heldBack(phoned("f", { shownHash: "hash-of-old-words", shownTo: G }), [], none, G),
    ).toBe("has_contact");
    expect(
      await heldBack(phoned("f", { shownHash: "hash-f", shownTo: "other" }), [], none, G),
    ).toBe("has_contact");
  });

  test("a duplicate with a contact that is merged into a fact is held with it until it is agreed to as well", async () => {
    const head = fact("h", { citations: [file] });
    const duplicate = phoned("d");
    expect(await heldBack(head, [duplicate], none, G)).toBe("has_contact");
    expect(await heldBack(head, [agreedPhone("d")], none, G)).toBeNull();
  });

  test.each([
    ["an address in a URL", { kind: "web", url: "https://crm.corp.io/find?email=joe@corp.io" }],
    [
      "an encoded address in a URL",
      { kind: "web", url: "https://crm.corp.io/find?email=joe%40corp.io" },
    ],
    [
      "an encoded number in a URL",
      { kind: "web", url: "https://crm.corp.io/find?tel=%2B14155552671" },
    ],
    [
      "a mailto link in a path",
      { kind: "file", repo: "github.com/acme/api", path: "mailto:joe@corp.io" },
    ],
  ] as const)(
    "a contact in a citation's reference holds the fact back too: %s",
    async (_, citation) => {
      const cited = fact("f", { citations: [{ citation, class: "checkable" }] });
      expect(await heldBack(cited, [], none, G)).toBe("has_contact");
      expect(await heldBack({ ...cited, shownHash: "hash-f", shownTo: G }, [], none, G)).toBeNull();
    },
  );

  test("the duplicates shown with a fact are those that rest on a word alone or hold a contact, and showing the fact records them all", async () => {
    const head = fact("h", { citations: [file] });
    const phone = fact("d", { claim: "Call 415-555-2671", citations: [file] });
    const clean = fact("c", { citations: [file] });
    expect(mergedWords([phone, clean]).map((one) => one.id)).toEqual(["d"]);
    expect(toShow(head, [phone, clean])).toEqual(["h", "d"]);
    const offer = await offerOf(head, [phone], none, false, G);
    expect(offer).toMatchObject({ state: "offer", kind: "fact" });
    expect(offer?.merged.map((words) => words.claim)).toEqual(["Call 415-555-2671"]);
  });

  test("a model's fact waits for its check before anything else, and a fact on a person's word that holds a contact needs the one agreement", async () => {
    expect(await heldBack(phoned("f", { digestSession: "s1" }), [], none, G)).toBe(
      "model_unchecked",
    );
    const told = fact("f", { claim: "Call 415-555-2671" });
    expect(await heldBack(told, [], none, G)).toBe("no_source");
    expect(await heldBack({ ...told, shownHash: "hash-f", shownTo: G }, [], none, G)).toBeNull();
  });
});

describe("who is given a person's quote", () => {
  test("its author always, and others only while their author shows the fact, and then only the quotes released", () => {
    expect(mayHearQuote("ann", fact("f"))).toBe("own");
    expect(mayHearQuote("bob", fact("f"))).toBe("none");
    expect(mayHearQuote("bob", agreed("f"))).toBe("shown");
    expect(mayHearQuote("bob", fact("f", { shownHash: "hash-of-the-old-words" }))).toBe("none");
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
