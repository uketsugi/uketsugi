import { describe, expect, it } from "vitest";
import { dayAndTimeOf, dayOf, providerDayOf, timeOf, weekdayOf } from "../src/time.ts";

/** Half past midnight in UTC on the 3rd: still the 2nd, in the evening, for somebody in New York. */
const AT = "2027-01-03T00:30:00Z";

describe("the page's days and times", () => {
  it("are English words and 24 hours, in the zone asked for", () => {
    expect(dayOf(AT, "America/New_York")).toBe("January 2, 2027");
    expect(timeOf(AT, "America/New_York")).toBe("19:30");
    expect(dayAndTimeOf(AT, "Asia/Tokyo")).toBe("January 3, 2027, 09:30");
    expect(timeOf("2027-01-03T00:05:00Z", "UTC")).toBe("00:05");
  });

  it("are the provider's day in UTC, and a weekday where the day is near", () => {
    expect(providerDayOf(AT)).toBe("January 3, 2027");
    expect(weekdayOf(AT, "UTC")).toBe("Sunday, January 3");
  });

  it("are the reader's own zone where none is named", () => {
    const local = new Date(AT);
    const month = ["January", "February", "March"][local.getMonth()] ?? "";
    expect(dayOf(AT)).toBe(`${month} ${local.getDate()}, ${local.getFullYear()}`);
  });
});
