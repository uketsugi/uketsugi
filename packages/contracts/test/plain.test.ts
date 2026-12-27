import { expect, test } from "vitest";
import { oneLine, plain } from "../src/plain.ts";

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
