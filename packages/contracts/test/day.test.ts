import { expect, test } from "vitest";
import { dayWords } from "../src/index.ts";

test("a day is month, day, year in English, in the zone asked for", () => {
  const at = "2027-01-02T23:30:00Z";
  expect(dayWords(at, "UTC")).toBe("January 2, 2027");
  expect(dayWords(new Date(at), "Pacific/Kiritimati")).toBe("January 3, 2027");
});
