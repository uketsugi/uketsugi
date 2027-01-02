import { describe, expect, test } from "vitest";
import type { ClassedCitation, Fact } from "../src/domain.ts";
import { pickSurvivor, sameClaim, takeCitations } from "../src/facts/duplicates.ts";
import { backoffMs } from "../src/jobs/worker.ts";

const file = (path: string): ClassedCitation => ({
  citation: { kind: "file", repo: "github.com/acme/api", path },
  class: "checkable",
});
const said: ClassedCitation = {
  citation: { kind: "person", who: "the on-call engineer" },
  class: "testimony",
  reason: "a person said so",
};

function fact(id: string, changes: Partial<Fact> = {}): Fact {
  const at = new Date("2026-03-01T00:00:00.000Z");
  const who = { author: "p1", supersededBy: null, digestSession: null };
  const hashes = {
    contentHash: id,
    claimHash: id,
    shownHash: null,
    shownTo: null,
    shownAt: null,
    wishedHash: null,
    restsOn: null,
    embedded: false,
    redactedAt: null,
  };
  const text = { claim: "Webhooks retry five times", detail: null, question: null };
  const where = { orgId: "o1", audienceId: "a1", project: "github.com/acme/api" };
  const when = { createdAt: at, updatedAt: at };
  const status = "unconfirmed" as const;
  return {
    id,
    ...where,
    ...text,
    citations: [file("a.ts")],
    status,
    ...who,
    ...hashes,
    ...when,
    ...changes,
  };
}

// The table of pairs of the merge rule: every pair is tried both ways. A symbol that carries
// meaning (`<` against `>`, `!ready` against `ready`) makes two claims, and two notes are never
// merged because their words match.
// Merged today, says another thing: must part.
const PART: [string, string][] = [
  ["The request timeout < 30s triggers a retry", "The request timeout > 30s triggers a retry"],
  ["Retries >= 3 are allowed", "Retries <= 3 are allowed"],
  ["Retries > 3 are allowed", "Retries >= 3 are allowed"],
  ["Only when a<b", "Only when a>b"],
  ["Runs when `size` < `limit`", "Runs when `size` > `limit`"],
  ["The flag !ready is set during warmup", "The flag ready is set during warmup"],
  ["It returns !(a) here", "It returns (a) here"],
  ["Skips when !`done`", "Skips when `done`"],
  ["The guard tests x == y", "The guard tests x != y"],
  ["The guard tests x === y", "The guard tests x == y"],
  ["The guard tests x = y", "The guard tests x == y"],
  ["The guard tests x ≠ y", "The guard tests x = y"],
  ["The map goes a -> b", "The map goes a <- b"],
  ["The map goes a → b", "The map goes a ← b"],
  ["Holds when a < b and c > d", "Holds when a > b and c < d"],
  ["Needs a && b", "Needs a || b"],
  ["The mask is a & b", "The mask is a | b"],
  ["The mask is a ^ b", "The mask is a | b"],
  ["The total is a + b", "The total is a - b"],
  ["The total is a * b", "The total is a / b"],
  ["The total is a*b", "The total is a + b"],
  ["The total is a * b", "The total is a - b"],
  ["The total is a / b", "The total is a - b"],
  ["The total is a * b", "The total is a ** b"],
  ["The slot is x % y", "The slot is x ^ y"],
  ["The slot is x % y", "The slot is x / y"],
  ["The step is x += y", "The step is x -= y"],
  ["The step is x -= y", "The step is x = y"],
  ["The worker is written in C++", "The worker is written in C"],
  ["The worker is written in C++", "The worker is written in C#"],
  ["The worker is written in C#", "The worker is written in C"],
  ["Holds when x ∈ s", "Holds when x ∉ s"],
  ["Needs 5+ years", "Needs 5 years"],
  ["It reads x?.y there", "It reads x.y there"],
  ["It is in ~/bin there", "It is in /bin there"],
];
// Merged today, says the same: must stay merged.
const ENDS = [".", ",", ";", ":", "!", "?"];
const AROUND: [string, string][] = [
  ["`", "`"],
  ['"', '"'],
  ["'", "'"],
  ["“", "”"],
  ["(", ")"],
  ["[", "]"],
  ["**", "**"],
  ["*", "*"],
  ["_", "_"],
  ["{", "}"],
];
// Each of these, bare, against itself with every ending and inside every wrapper.
const CORES = [
  "Promise<void>",
  "List<String>",
  "Map<K, V>",
  "C++",
  "C#",
  "a < b",
  "a >= b",
  "a -> b",
  "a && b",
  "a | b",
  "a * b",
  "a / b",
  "x % y",
  "!ready",
  "x = y",
  "x++",
  "a <-> b",
  "a == b",
  "a != b",
  "a || b",
  "a & b",
  "a ^ b",
  "a + b",
  "a += b",
  "a <- b",
  "a => b",
  "x?.y",
  "~/bin",
];
const STAY = CORES.flatMap((core): [string, string][] => [
  ...ENDS.map((end): [string, string] => [`It uses ${core}${end}`, `It uses ${core}`]),
  ...ENDS.map((end): [string, string] => [
    `It uses ${core}${end} then stops`,
    `It uses ${core} then stops`,
  ]),
  ...AROUND.map(([l, r]): [string, string] => [
    `It uses ${l}${core}${r} there`,
    `It uses ${core} there`,
  ]),
  ...AROUND.map(([l, r]): [string, string] => [`It uses ${l}${core}${r}.`, `It uses ${core}`]),
]).concat([
  ["Invoice webhooks retry five times.", "invoice webhooks retry five times"],
  ["The handler is idempotent on `event.id`", "Handler is idempotent on event.id"],
  ["Retries use a 30s back-off (see retry.ts)", "retries use a 30s back-off, see retry.ts"],
  ["It returns Map<K,V>", "It returns Map<K, V>"],
  ["Holds when a<b", "Holds when a < b"],
  ["Holds when `a` < `b`", "Holds when `a < b`"],
  ["The total is a+b", "The total is a + b"],
  ["The total is a*b", "The total is a * b"],
  ["The total is `a` * `b`", "The total is `a * b`"],
  ["The mask is a|b", "The mask is a | b"],
  ["The slot is x%y", "The slot is x % y"],
  ["The R&D budget is fixed", "The R & D budget is fixed"],
  ["The map goes a → b", "The map goes a -> b"],
  ["Holds when a ≤ b", "Holds when a <= b"],
  ["Holds when a ≠ b", "Holds when a != b"],
  ["Works! Nothing else is needed", "Works, nothing else is needed"],
  ["It works!", "It works"],
  ["**Bold** claim about *x* here", "Bold claim about x here"],
  ["__Bold__ claim", "Bold claim"],
  ["Use the queue - not the cron", "Use the queue, not the cron"],
  ["Use the queue — not the cron", "Use the queue, not the cron"],
  ["The limit = five", "The limit: five"],
  ["* Retries stop", "Retries stop"],
  ["Uses:\n* one\n* two", "Uses: one, two"],
  ["See [the guide](docs)", "See the guide (docs)"],
  ["The `src/*` files", "The src/ files"],
  ["Coverage is 50%.", "Coverage is 50%"],
] as [string, string][]);
// Merged today, says another thing, and stays merged: what the plan names as left, and why.
const LEFT: [string, string][] = [
  ["Calls user.save! first", "Calls user.save first"],
  ["The total is a - b", "The total is a, b"],
  ["The char *p is freed", "The char p is freed"],
  ["Run it with --force", "Run it with force"],
  ["Pinned to ~1.2", "Pinned to 1.2"],
  ["Matches ^a$ there", "Matches ^a there"],
  // `~1` is "about 1" in prose, as `~1.2` is; `#1` is a number in a ticket's name, as in "issue 1".
  ["Retries about ~1 time", "Retries about 1 time"],
  ["See issue #1 for it", "See issue 1 for it"],
];
// Merged today, says the same, and parts from now on: two similar notes, neither hidden.
const APART: [string, string][] = [
  ["Press Ctrl+C", "Press Ctrl-C"],
  ["See <https://example.com>", "See https://example.com"],
  ["Run it with <name>", "Run it with name"],
  ["The read / write split", "The read, write split"],
  ["> Retries stop", "Retries stop"],
];

describe("the merge rule", () => {
  test.each([
    ["Invoice webhooks retry five times.", "invoice webhooks retry five times"],
    ["The handler is idempotent on `event.id`", "Handler is idempotent on event.id"],
    ["Retries use a 30s back-off (see retry.ts)", "retries use a 30s back-off, see retry.ts"],
  ])("%j and %j say the same thing", (a, b) => {
    expect(sameClaim(a, b)).toBe(true);
  });

  test.each([
    ["Webhooks retry five times", "Webhooks retry seven times"],
    ["The cache is invalidated on write", "The cache is not invalidated on write"],
    ["The offset is -5 minutes", "The offset is 5 minutes"],
    ["PAY-4021 means the card was declined", "PAY-4012 means the card was declined"],
    ["The limit is 1.5 MB", "The limit is 15 MB"],
    ["Run v1.2 of the migration", "Run v12 of the migration"],
    ["The gateway calls the ledger", "The ledger calls the gateway"],
    ["The key is user_id", "The key is user id"],
  ])("%j and %j are not merged by rule", (a, b) => {
    expect(sameClaim(a, b)).toBe(false);
  });

  const both = (pairs: [string, string][]) =>
    pairs.flatMap(
      ([a, b]) =>
        [
          [a, b],
          [b, a],
        ] as const,
    );
  test.each(both(PART))("%j and %j are two claims: a symbol differs", (a, b) => {
    expect(sameClaim(a, b)).toBe(false);
  });
  test.each(both(APART))("%j and %j are parted, and named to the agent as similar", (a, b) => {
    expect(sameClaim(a, b)).toBe(false);
  });
  test("every pair that says the same, or that a symbol does not tell apart, stays merged", () => {
    const parted = both([...STAY, ...LEFT]).filter(([a, b]) => !sameClaim(a, b));
    expect(parted).toEqual([]);
  });

  test("the best member is confirmed, then has a source anyone can open, then is newest", () => {
    const old = fact("f1");
    const newer = fact("f2", { updatedAt: new Date("2026-03-02T00:00:00.000Z") });
    const confirmed = fact("f3", { status: "confirmed", citations: [said] });
    const hearsay = fact("f4", {
      citations: [said],
      updatedAt: new Date("2026-03-09T00:00:00.000Z"),
    });
    expect(pickSurvivor([old, newer]).id).toBe("f2");
    expect(pickSurvivor([newer, old, hearsay]).id).toBe("f2");
    expect(pickSurvivor([old, newer, confirmed, hearsay]).id).toBe("f3");
    expect(pickSurvivor([old, fact("f0")]).id).toBe("f1");
  });

  test("the survivor takes each citation it lacks once, and none that names the group", () => {
    const toSurvivor: ClassedCitation = {
      citation: { kind: "fact", fact: "f1" },
      class: "checkable",
    };
    const member = fact("f2", { citations: [file("a.ts"), file("b.ts"), said, toSurvivor] });
    const took = takeCitations([file("a.ts")], member, new Set(["f1", "f2"]));
    expect(took.taken).toEqual([file("b.ts"), said]);
    expect(took.citations).toEqual([file("a.ts"), file("b.ts"), said]);
    expect(takeCitations(took.citations, member, new Set(["f1", "f2"])).taken).toEqual([]);
  });

  test("a failed job waits twice as long each time", () => {
    expect([1, 2, 3, 4].map(backoffMs)).toEqual([10_000, 20_000, 40_000, 80_000]);
  });
});
