/**
 * What a person or their client wrote, made safe where a terminal or a log shows it: a name is one
 * line of printable text, and nothing a person typed can end a line or move the cursor.
 */

/** A control, format or line-separating character: what can end a line or move a terminal. */
const UNSAFE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/** The word as it is taken in: each run of such characters is one space, and the ends are trimmed. */
export const oneLine = (text: string): string =>
  text.replace(UNSAFE, " ").replace(/ {2,}/g, " ").trim();

/** The word as a terminal shows it: each such character is written out, as `\u{1b}`, so that it is seen and does nothing. */
export const plain = (text: string): string =>
  text.replace(UNSAFE, (char) => `\\u{${(char.codePointAt(0) ?? 0).toString(16)}}`);
