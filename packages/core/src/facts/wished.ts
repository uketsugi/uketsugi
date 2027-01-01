/** What makes a fact a wish a person wants every session of theirs told: their word alone behind it, and their mark on its text. */
import type { Fact } from "../domain.ts";

/**
 * Whether the fact's author wants every session of theirs told its words: they said so, to the
 * text whose hash is stored, and the fact still has that text. A correction changes the hash, so
 * the wish goes with the old text. The one place this is answered.
 */
export function isWished(fact: Pick<Fact, "contentHash" | "wishedHash">): boolean {
  return fact.wishedHash !== null && fact.wishedHash === fact.contentHash;
}

/**
 * Whether the person is the only source of a fact: it has a citation and every one is their own
 * word. Only such a fact can be a wish, since nothing else makes it theirs alone to vouch for.
 */
export function toldByPerson(fact: Pick<Fact, "citations">): boolean {
  return (
    fact.citations.length > 0 && fact.citations.every((entry) => entry.citation.kind === "person")
  );
}
