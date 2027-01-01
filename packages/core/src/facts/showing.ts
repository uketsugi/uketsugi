/**
 * What a person may show of what they told their agent: the one place that decides whether a fact
 * of theirs, or words of theirs in it, can be shown to the group the project is shared with, and
 * names the exact text they are shown. Whether anything is shown is `heldBack` and `mayHearQuote`;
 * this only asks them what showing would change.
 */
import type { FactShowing, Showing, ShownWords } from "@uketsugi/contracts";

/** What the person does with one quote before it is shown. */
export type QuoteChoice = NonNullable<FactShowing["quotes"]>[number];
import type { ClassedCitation, Fact } from "../domain.ts";
import { invalidInput } from "../failure.ts";
import { canonicalJson, sha256Hex, unreleased } from "../hash.ts";
import { heldBack, type OwnAlone } from "../sharing.ts";
import { hasPersonQuote, hasSource, holdsContact, isShown } from "./citations.ts";
import { isReleased } from "./hearing.ts";
import { isLive } from "./duplicates.ts";
import { wordsOf } from "./views.ts";

/** What a person may do with a fact: answer a question (`offer`) or take back what they showed (`shown`). */
export interface Offer {
  readonly state: "offer" | "shown";
  /** `fact`: the whole fact; `words`: the quote of theirs in a fact that is shared by another source. */
  readonly kind: "fact" | "words";
  /** Names the words below and the group they are shown to: showing needs the same one back. */
  readonly token: string;
  /** The fact as its readers would read it once shown, and the question asks about this alone. */
  readonly said: ShownWords;
  /** The duplicates merged into the fact that rest on a person's word, as they would read them. */
  readonly merged: ShownWords[];
  /** Whether the fact, or one it replaced, holds a phone number or an e-mail address: showing is also the agreement to that. */
  readonly contact: boolean;
  /** Where the quotes of theirs the group reads are: the fact (0) or a duplicate shown with it (1 and on), and the place among its citations. */
  readonly released: { readonly words: number; readonly citation: number }[];
  /** Which of their quotes in the fact and in the duplicates shown with it the group reads: none because there are no quotes, none released, some, or all. */
  readonly words: Showing["words"];
}

/** The fact as if its author had agreed to every word it has now, to the group. */
function agreed(group: string): (fact: Fact) => Fact {
  return (fact) => ({ ...fact, shownHash: fact.contentHash, shownTo: group });
}

function unagreed(fact: Fact): Fact {
  return { ...fact, shownHash: null, shownTo: null };
}

/** The duplicates merged into a fact whose words nothing else backs, or that hold a contact: shown with it, so read with it. */
export function mergedWords(behind: readonly Fact[]): Fact[] {
  return behind.filter(
    (member) => member.claim !== null && (!hasSource(member) || holdsContact(member)),
  );
}

/** The facts whose agreement showing the fact records: the fact and the merged words shown with it. */
export function toShow(fact: Fact, behind: readonly Fact[]): string[] {
  return [fact.id, ...mergedWords(behind).map((member) => member.id)];
}

/** The places of the person's quotes in these facts, and whether the group reads each. */
function quotesAmong(facts: readonly Fact[], group: string) {
  return facts.flatMap((fact, words) =>
    fact.citations.flatMap(({ citation }, at) =>
      citation.kind === "person" && citation.quote !== undefined
        ? [{ words, citation: at, read: isReleased(fact, group, citation) }]
        : [],
    ),
  );
}

/** The words the person is asked about, as the group would read them, and which of their quotes it reads. */
function askedOf(fact: Fact, behind: readonly Fact[], group: string) {
  const merged = mergedWords(behind);
  const read = (member: Fact) => wordsOf({ ...member, claim: member.claim ?? "" }, "own");
  const quotes = quotesAmong([fact, ...merged], group);
  const released = quotes
    .filter((quote) => quote.read)
    .map(({ words, citation }) => ({ words, citation }));
  const words: Offer["words"] =
    quotes.length === 0
      ? "none"
      : released.length === 0
        ? "withheld"
        : released.length === quotes.length
          ? "shown"
          : "partly";
  return {
    said: read(fact),
    merged: merged.map(read),
    contact: [fact, ...behind].some(holdsContact),
    released,
    words,
  };
}

/** The offer in a state: its token names the words, the group they go to and the state, so that an answer to an older page is told so. */
async function offerIn(
  state: Offer["state"],
  kind: Offer["kind"],
  asked: ReturnType<typeof askedOf>,
  group: string,
): Promise<Offer> {
  const { said, merged } = asked;
  return {
    state,
    kind,
    ...asked,
    token: await sha256Hex(canonicalJson([group, state, said, merged, asked.released])),
  };
}

/**
 * What the author of a live fact may do with it in a project they share. `inGroup` is whether the
 * fact is where the group reads it. `behind` is every fact it replaced and `ownAlone` finds which
 * of the given facts are in its author's own audience.
 *
 * Out of the group, the whole fact is offered only when the author's agreement is the one thing
 * that holds it back: every other rule would still leave it theirs alone, and so nothing is
 * offered. In it, a fact there only because of the agreement can be taken back, and a fact there
 * by another source, with a quote of theirs, offers the quote. Either way the person's quotes are
 * released one by one: a shown fact whose quotes are not all released offers the rest again.
 * `group` is the audience the project is shared with: the agreement is to it, and to no other.
 */
export async function offerOf(
  fact: Fact,
  behind: readonly Fact[],
  ownAlone: OwnAlone,
  inGroup: boolean,
  group: string,
): Promise<Offer | null> {
  if (!isLive(fact)) return null;
  const asked = askedOf(fact, behind, group);
  if (!inGroup) {
    const held = await heldBack(fact, behind, ownAlone, group);
    if (held !== "no_source" && held !== "merged_word" && held !== "has_contact") return null;
    const then = await heldBack(agreed(group)(fact), behind.map(agreed(group)), ownAlone, group);
    return then === null ? offerIn("offer", "fact", asked, group) : null;
  }
  const without = await heldBack(unagreed(fact), behind.map(unagreed), ownAlone, group);
  if (without !== null) {
    return isShown(fact, group) ? offerIn("shown", "fact", asked, group) : null;
  }
  if (!hasPersonQuote(fact)) return null;
  const read = asked.words === "shown" || asked.words === "partly";
  return offerIn(read ? "shown" : "offer", "words", asked, group);
}

/** The stretches of `typed`, which `…` divides, as stretches of `original` that follow one another; null where they are not. */
function stretchesOf(typed: string, original: string): string[] | null {
  const stretches = typed
    .split("…")
    .map((stretch) => stretch.trim())
    .filter((stretch) => stretch !== "");
  let from = 0;
  for (const stretch of stretches) {
    const at = original.indexOf(stretch, from);
    if (at < 0) return null;
    from = at + stretch.length;
  }
  return stretches.length === 0 ? null : stretches;
}

/**
 * A person's citations as they release their quotes to the group: the quotes the choices name are
 * released, as said or shortened to stretches of what they said (nothing is added that they did not
 * say, and a shortened quote says so: `cut`), and, when `reset` is set, every other quote is not
 * released. A choice that points at no quote of a person's, at one already released, or a text that
 * is not stretches of the words, fails and nothing is changed.
 */
export function releaseQuotes(
  citations: readonly ClassedCitation[],
  choices: readonly Pick<QuoteChoice, "citation" | "quote">[],
  reset: boolean,
): ClassedCitation[] {
  const next: ClassedCitation[] = citations.map((entry) => {
    return reset ? { ...entry, citation: unreleased(entry.citation) } : entry;
  });
  for (const { citation: at, quote } of choices) {
    const entry = next[at];
    const said = entry?.citation;
    if (entry === undefined || said?.kind !== "person" || said.quote === undefined) {
      throw invalidInput(
        `Citation ${at} holds no words of a person to show.`,
        "Read the fact again: it says which quotes there are.",
      );
    }
    if (said.released === true) {
      throw invalidInput(
        `The quote in citation ${at} is shown already.`,
        "Take the fact back and show it again to change what the group reads of it.",
      );
    }
    const { quote: original, ...rest } = said;
    const stretches = quote === undefined ? null : stretchesOf(quote, original);
    if (quote !== undefined && stretches === null) {
      throw invalidInput(
        "What was typed is not stretches of the words the person said.",
        "Keep only parts of the quote, as it is written, or do not show it.",
      );
    }
    const shortened = stretches?.join(" … ");
    next[at] = {
      ...entry,
      citation:
        shortened === undefined || shortened === original
          ? { ...said, released: true }
          : { ...rest, quote: shortened, cut: "shortened", released: true },
    };
  }
  return next;
}
