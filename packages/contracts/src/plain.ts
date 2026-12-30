/**
 * What a person or their client wrote, made safe where a terminal or a log shows it: a name is one
 * line of printable text, and nothing a person typed can end a line or move the cursor.
 */

/** A control, format or line-separating character: what can end a line or move a terminal. */
const UNSAFE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/** The joiners that Persian, Urdu and other scripts write words with. */
export const JOINERS = /[\u200C\u200D]/gu;

/**
 * Whether a name holds a character it cannot: one that UNSAFE names, but for a zero-width joiner
 * that stands after a letter and the marks that follow it (a virama, as in Sinhala, Malayalam and
 * Devanagari) and before a letter, which words of those scripts are written with. A joiner at an
 * end, beside a space, a digit or another joiner, hides something.
 */
export const unreadable = (text: string): boolean =>
  /(?![\u200C\u200D])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]|(?<!\p{L}\p{M}*)[\u200C\u200D]|[\u200C\u200D](?!\p{L})/u.test(
    text,
  );

/** The word as it is taken in: each run of such characters is one space, and the ends are trimmed. */
export const oneLine = (text: string): string =>
  text.replace(UNSAFE, " ").replace(/ {2,}/g, " ").trim();

/** The word as a terminal shows it: each such character is written out, as `\u{1b}`, so that it is seen and does nothing. */
export const plain = (text: string): string =>
  text.replace(UNSAFE, (char) => `\\u{${(char.codePointAt(0) ?? 0).toString(16)}}`);
