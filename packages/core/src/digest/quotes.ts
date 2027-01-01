/**
 * The words a model quotes from a session, held against what was written there: which sentences they
 * stand in, and who said them where a message passes on somebody else's.
 */

/** Words as they are compared: no emphasis or code marks, one space between them. */
const plain = (words: string): string =>
  words
    .replace(/[*_`]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Where a quotation is cut. */
const CUT = /\s*(?:\.{3}|…)\s*/;

/** What a line that is an item of a list begins with. */
const ITEM = /^\s*(?:[-*+•]|\d+[.)])\s/;

const NAME = String.raw`\p{L}[\p{L}\p{M}\d'’._-]*(?: \p{L}[\p{L}\p{M}\d'’._-]*){0,3}`;

/**
 * What a line begins with where a speaker may be named before their words: `Marta:`, `Marta wrote:`,
 * `[10:32] Marta:`, `**Marta** (10:32):`.
 */
const SPEAKER = new RegExp(
  String.raw`^[\s>*_]*(?:[[(]?\d[\d\s.:,/-]*(?:[ap]m)?[\])]?[\s–*_-]*)?(${NAME})[*_]*(?: ?\([^)]*\))?[*_]*:(?=[\s*_]|$)`,
  "iu",
);

const VERB = / (?:wrote|writes|said|says|replied)$/i;

function speakerIn(line: string): string | null {
  return SPEAKER.exec(line)?.[1]?.replace(VERB, "") ?? null;
}

/** One sentence of a session's messages. */
export interface Sentence {
  readonly words: string;
  /** Its place among all the sentences. */
  readonly at: number;
  /** Which message it is in. */
  readonly message: number;
  /** Whether it stands in a list's item. */
  readonly listed: boolean;
  /** Its line among its message's. */
  readonly line: number;
  /** The name its line begins with, which may be a speaker's or only a heading's, a log's or a setting's. */
  readonly label: string | null;
}

/**
 * A message's lines, each with the name it begins with. A line that only wraps a sentence (it goes
 * on in small letters) is joined to the one before it, which then stands under nobody's name.
 */
function linesOf(message: string): { text: string; label: string | null }[] {
  const lines: { text: string; label: string | null }[] = [];
  for (const text of message.split("\n")) {
    const label = speakerIn(text);
    const last = lines.at(-1);
    if (
      last !== undefined &&
      last.text.trim() !== "" &&
      label === null &&
      /^\s*\p{Ll}/u.test(text)
    ) {
      last.text += ` ${text}`;
      last.label = null;
    } else lines.push({ text, label });
  }
  return lines;
}

const SENTENCES = new Intl.Segmenter("en", { granularity: "sentence" });

/** What messages say, sentence by sentence, as it is compared. A line ends a sentence. */
export function sentencesOf(messages: readonly string[]): Sentence[] {
  return messages
    .flatMap((text, message) =>
      linesOf(text).flatMap(({ text, label }, line) =>
        [...SENTENCES.segment(text)].map(({ segment }) => ({
          words: plain(segment),
          message,
          listed: ITEM.test(text),
          line,
          label,
        })),
      ),
    )
    .filter(({ words }) => words !== "")
    .map((sentence, at) => ({ ...sentence, at }));
}

/** How much more is quoted of a list that a quotation leads in to or stops in. */
const LIST_CHARS = 500;

/** The sentences after `last` that go on with the list it leads in to or stands in, as far as `LIST_CHARS`. */
export function withList(quoted: readonly Sentence[], all: readonly Sentence[]): Sentence[] {
  const last = quoted.at(-1);
  if (last === undefined) return [];
  const ledIn = last.words.endsWith(":");
  const taken = [...quoted];
  let left = LIST_CHARS;
  for (const next of all.slice(all.indexOf(last) + 1)) {
    left -= next.words.length;
    const goesOn = ledIn || (taken.at(-1)?.listed === true && next.listed);
    if (left < 0 || next.message !== last.message || !goesOn) break;
    taken.push(next);
  }
  return taken;
}

const QUESTION = /[?？]["'”’)\]]*$/;

/** A question says nothing by itself, and what follows it may deny it: each goes on to the first sentence after it in its message that is no question. */
function withAnswers(quoted: ReadonlySet<Sentence>, all: readonly Sentence[]): Sentence[] {
  const taken = new Set(quoted);
  for (const [n, sentence] of all.entries()) {
    const next = all[n + 1];
    if (taken.has(sentence) && QUESTION.test(sentence.words) && next?.message === sentence.message)
      taken.add(next);
  }
  return all.filter((sentence) => taken.has(sentence));
}

/**
 * The sentences a model's quotation points at: the whole ones its pieces stand in, in order. A
 * quotation may be cut, but a piece of a sentence can say the reverse of it ("I … want the red
 * one"), so none is kept; what else the sentence says is kept with it. Null for words nobody wrote
 * there: a model that quotes a person with them makes the person say it.
 */
export function quotedFrom(all: readonly Sentence[], quotation: string): Sentence[] | null {
  const starts: number[] = [];
  let written = "";
  for (const { words } of all) {
    starts.push(written.length);
    written += `${words} `;
  }
  const holding = (at: number): number => starts.findLastIndex((start) => start <= at);
  const taken = new Set<Sentence>();
  let from = 0;
  for (const piece of plain(quotation).split(CUT)) {
    if (piece === "") continue;
    const at = written.indexOf(piece, from);
    if (at === -1) return null;
    from = at + piece.length;
    for (const sentence of all.slice(holding(at), holding(from - 1) + 1)) taken.add(sentence);
  }
  return taken.size === 0 ? null : withAnswers(taken, all);
}

/** Sentences as one text, as the session writes them, with `…` where some were left out between them. */
export function textOfQuote(quoted: readonly Sentence[]): string {
  return quoted
    .map(({ words, at }, n) => (n === 0 || quoted[n - 1]?.at === at - 1 ? "" : "… ") + words)
    .join(" ");
}

const sameName = (a: string | null, b: string | null): boolean =>
  a?.toLowerCase() === b?.toLowerCase();

/**
 * Whether a sentence's label and another one each stand before two or more lines of its message: a
 * talk, as far as that can be told. One heading may well come twice beside others (`Goal:`, `Rule:`, `Rule:`).
 */
function inTalk({ message, label }: Sentence, all: readonly Sentence[]): boolean {
  const labelled = all.filter((one) => one.message === message && one.label !== null);
  const twice = labelled.filter((one) =>
    labelled.some((other) => other.line !== one.line && sameName(other.label, one.label)),
  );
  const same = twice.filter((one) => sameName(one.label, label));
  return same.length > 0 && same.length < twice.length;
}

/**
 * Whose words a request passes on in these sentences: nobody's where they are the person's own, and
 * more than one name where it cannot be told. Each has to stand on a line that begins with a name,
 * in a talk or where it is the speaker the model names (`named`). A line without one is the
 * person's: a rule of theirs often follows a log or a setting, whose lines begin as a speaker's do.
 */
export function speakersOf(
  quoted: readonly Sentence[],
  all: readonly Sentence[],
  named: string,
): string[] {
  const labels = quoted
    .filter((sentence) => sameName(sentence.label, named) || inTalk(sentence, all))
    .flatMap(({ label }) => label ?? []);
  if (labels.length < quoted.length) return [];
  return labels.filter((name, n) => labels.findIndex((other) => sameName(other, name)) === n);
}
