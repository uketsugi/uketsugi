/**
 * What a person may show of what they told their agent: the one place that decides whether a fact
 * of theirs, or words of theirs in it, can be shown to the group the project is shared with, and
 * names the exact text they are shown. Whether anything is shown is `heldBack` and `mayHearQuote`;
 * this only asks them what showing would change.
 */
import type { ShownWords } from "@uketsugi/contracts";
import type { Fact } from "../domain.ts";
import { canonicalJson, sha256Hex } from "../hash.ts";
import { heldBack, type OwnAlone } from "../sharing.ts";
import { hasPersonQuote, hasSource, holdsContact, isShown } from "./citations.ts";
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

/** The words the person is asked about, and the token that names them and the group they go to. */
async function askedOf(fact: Fact, behind: readonly Fact[], group: string) {
  const said = wordsOf({ ...fact, claim: fact.claim ?? "" }, true);
  const words = mergedWords(behind).map((member) =>
    wordsOf({ ...member, claim: member.claim ?? "" }, true),
  );
  return {
    said,
    merged: words,
    contact: [fact, ...behind].some(holdsContact),
    token: await sha256Hex(canonicalJson([group, said, words])),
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
 * by another source, with a quote of theirs, offers the quote. `group` is the audience the project
 * is shared with: the agreement is to it, and to no other.
 */
export async function offerOf(
  fact: Fact,
  behind: readonly Fact[],
  ownAlone: OwnAlone,
  inGroup: boolean,
  group: string,
): Promise<Offer | null> {
  if (!isLive(fact)) return null;
  const asked = await askedOf(fact, behind, group);
  if (!inGroup) {
    const held = await heldBack(fact, behind, ownAlone, group);
    if (held !== "no_source" && held !== "merged_word" && held !== "has_contact") return null;
    const then = await heldBack(agreed(group)(fact), behind.map(agreed(group)), ownAlone, group);
    return then === null ? { state: "offer", kind: "fact", ...asked } : null;
  }
  const without = await heldBack(unagreed(fact), behind.map(unagreed), ownAlone, group);
  if (without !== null) {
    return isShown(fact, group) ? { state: "shown", kind: "fact", ...asked } : null;
  }
  if (!hasPersonQuote(fact)) return null;
  return { state: isShown(fact, group) ? "shown" : "offer", kind: "words", ...asked };
}
