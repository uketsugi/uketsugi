import { describe, expect, test } from "vitest";
import { groupOwnerKey } from "../src/group-owner.ts";

describe("the owner part of a group's project keys", () => {
  test.each([
    ["Design team", [], "design-team"],
    ["  Research & Reading!! ", [], "research-reading"],
    ["Café Münster", [], "cafe-munster"],
    ["日本語", [], null],
    ["設計 team", [], "team"],
    ["me", [], "me-2"],
    ["Design team", ["design-team"], "design-team-2"],
    ["design-team", ["design-team", "design-team-2"], "design-team-3"],
    ["x".repeat(80), [], "x".repeat(40)],
  ])("%j with %j taken is %j", (name, taken, key) => {
    expect(groupOwnerKey(name, new Set(taken))).toBe(key);
  });
});
