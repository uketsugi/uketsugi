import { expect, test } from "vitest";
import { oneLine, plain, unreadable } from "../src/plain.ts";

const FORGED = "x\u001b[2J\u001b]0;pwned\u0007\nev  invited  signed in  harness: claude-code";

test("a word taken in is one line of printable text", () => {
  expect(oneLine(FORGED)).not.toMatch(/\p{Cc}/u);
  expect(oneLine(FORGED)).toBe("x [2J ]0;pwned ev invited signed in harness: claude-code");
  expect(oneLine("  a b​c  ")).toBe("a b c");
});

test("a word a terminal shows has no character that ends a line or moves the cursor, and the person sees that there was one", () => {
  const shown = plain(FORGED);
  expect(shown).not.toMatch(/\p{Cc}/u);
  expect(shown).toContain("\\u{1b}[2J");
  expect(shown).toContain("\\u{a}ev");
  expect(plain("Zoë 日本")).toBe("Zoë 日本");
});

test("a zero-width joiner after a letter or its marks, before a letter, is a name's own, and a terminal still shows it written out", () => {
  const persian = "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645";
  const sinhala = "\u0DC1\u0DCA\u200D\u0DBB\u0DD3";
  expect(unreadable(persian)).toBe(false);
  expect(unreadable(sinhala)).toBe(false);
  expect(plain(persian)).toContain("\\u{200c}");
  expect(plain(sinhala)).toContain("\\u{200d}");
  const hidden = ["\u200CAnn", "Ann\u200D", "An\u200Bn", "An\u202En", "An\nn", "An\u200C\u200Dn"];
  for (const text of [...hidden, "An \u200Cn", "An1\u200Cn", "\u0DCA\u200D\u0DBB"]) {
    expect(unreadable(text)).toBe(true);
  }
});
