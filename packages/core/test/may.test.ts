/** What the dashboard offers for a fact the end-to-end proof does not reach: one a model wrote, one replaced. */
import { describe, expect, test } from "vitest";
import type { Caller, Fact } from "../src/domain.ts";
import { mayConfirm, mayCorrect } from "../src/facts/may.ts";

const reader = {
  principalId: "ann",
  privateAudienceId: "ann-own",
  groups: [],
} as unknown as Caller;
const fact = (over: Partial<Fact>): Fact =>
  ({
    author: "ann",
    audienceId: "ann-own",
    claim: "A claim",
    status: "unconfirmed",
    digestSession: null,
    ...over,
  }) as Fact;
const live = { superseded: false, group: null };

describe("a fact's buttons", () => {
  test("its author is offered a check of a fact a model wrote, and not of one their agent published", () => {
    expect(mayConfirm(reader, fact({ digestSession: "s-1" }), live)).toBe(true);
    expect(mayConfirm(reader, fact({}), live)).toBe(false);
    expect(mayConfirm(reader, fact({ author: "bob", audienceId: "ann-own" }), live)).toBe(true);
  });

  test("a confirmed, replaced or redacted fact has nothing to check or correct", () => {
    expect(mayConfirm(reader, fact({ author: "bob", status: "confirmed" }), live)).toBe(false);
    const replaced = { superseded: true, group: null };
    expect(mayConfirm(reader, fact({ author: "bob" }), replaced)).toBe(false);
    expect(mayCorrect(reader, fact({}), replaced)).toBe(false);
    expect(mayCorrect(reader, fact({ claim: null }), live)).toBe(false);
    // Replaced by the fact's own status, though no head is named in the reader's scope.
    expect(mayCorrect(reader, fact({ status: "superseded" }), live)).toBe(false);
    expect(mayConfirm(reader, fact({ author: "bob", status: "superseded" }), live)).toBe(false);
    expect(mayCorrect(reader, fact({ author: "bob" }), live)).toBe(false);
    expect(mayCorrect(reader, fact({}), live)).toBe(true);
  });

  test("says why a check is not the reader's only where it is true", async () => {
    const { cannotConfirm } = await import("../src/facts/may.ts");
    const theirs = fact({ author: "bob", audienceId: "design" });
    expect(cannotConfirm(reader, theirs, live)).toBe("private_project");
    // The reader shares the project with another group than the one the fact is shared with: not private, and not said.
    const other = { superseded: false, group: { id: "ops" } as never };
    expect(mayConfirm(reader, theirs, other)).toBe(false);
    expect(cannotConfirm(reader, theirs, other)).toBeNull();
    expect(cannotConfirm(reader, fact({}), live)).toBe("own");
    expect(cannotConfirm(reader, fact({ status: "confirmed" }), live)).toBeNull();
  });
});
