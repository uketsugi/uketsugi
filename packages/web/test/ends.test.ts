import { describe, expect, it } from "vitest";
import { endsWords, freesWords } from "../src/ends.ts";

/** A moment as this machine's clock reads it, so that the test holds in any time zone. */
const at = (...parts: [number, number, number, number?, number?, number?]) => new Date(...parts);

describe("when something ends", () => {
  const ends = at(2027, 0, 2, 14, 30);

  it("is a date and time as people write them, with the whole days left", () => {
    expect(endsWords(ends.toISOString(), at(2026, 11, 26, 14, 30, 1))).toBe(
      "January 2, 2027, 14:30 (6 days left)",
    );
    expect(endsWords(ends.toISOString(), at(2027, 0, 1, 14, 30, 1))).toBe(
      "January 2, 2027, 14:30 (less than a day left)",
    );
    expect(endsWords(ends.toISOString(), at(2027, 0, 1, 14, 30))).toBe(
      "January 2, 2027, 14:30 (1 day left)",
    );
  });

  it("says so once it has ended, and never shows the machine's own form of the time", () => {
    expect(endsWords(ends.toISOString(), at(2027, 0, 3, 9, 0))).toBe(
      "January 2, 2027, 14:30 (ended)",
    );
    expect(endsWords(ends.toISOString(), at(2026, 11, 26))).not.toMatch(/T\d\d:|Z\b/);
  });
});

describe("when a limit frees", () => {
  it("says the day and the hour in the reader's own time, and how long it is", () => {
    const frees = at(2026, 11, 26, 16, 0).toISOString();
    expect(freesWords(frees, at(2026, 11, 26, 13, 0))).toBe("today at 16:00 (in 3 hours)");
    expect(freesWords(frees, at(2026, 11, 26, 15, 30))).toBe(
      "today at 16:00 (in less than an hour)",
    );
    expect(freesWords(frees, at(2026, 11, 25, 20, 0))).toBe("tomorrow at 16:00 (in 20 hours)");
    expect(freesWords(frees, at(2026, 11, 26, 15, 0))).toBe("today at 16:00 (in an hour)");
  });
});
