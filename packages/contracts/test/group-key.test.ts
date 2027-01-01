import { describe, expect, test } from "vitest";
import { groupKey, ownerForm } from "../src/group-key.ts";

describe("the key of a group's project", () => {
  test.each([
    ["My Crew", "my-crew"],
    ["  Smith household! ", "smith-household"],
    ["Café Münster", "cafe-munster"],
    ["日本の家", null],
    ["x".repeat(60), "x".repeat(40)],
  ])("the owner part of %j is %j", (text, form) => {
    expect(ownerForm(text)).toBe(form);
  });

  test("the key is the owner part and the slug, as the form shows it and the server makes it", () => {
    expect(groupKey("My Crew", " plans ")).toBe("my-crew/plans");
    expect(groupKey("日本の家", "plans")).toBeNull();
    expect(groupKey(null, "plans")).toBeNull();
  });
});
