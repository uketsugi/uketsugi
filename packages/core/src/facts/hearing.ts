/**
 * Who reads what a person said in a fact's citations: the one place it is answered, with
 * `beyondRef` in `citations.ts`, which draws the quote or the note that it was left out.
 */
import type { Fact } from "../domain.ts";
import { isShown, type Agreeable } from "./citations.ts";
import type { Citation } from "../domain.ts";

/**
 * What a reader may be shown of what a person said in a fact's citations: all of it for the fact's
 * author (`own`); for anyone else only the quotes the author released, and only while the fact is
 * shown (`shown`); nothing otherwise. A person's quote is said to one person's agent; it is not
 * shared with the fact. The one place this is answered, with `beyondRef`.
 */
export type Hearing = "own" | "shown" | "none";

export function mayHearQuote(
  reader: string,
  fact: Agreeable & Pick<Fact, "author" | "audienceId">,
): Hearing {
  if (fact.author === reader) return "own";
  return isShown(fact, fact.audienceId) ? "shown" : "none";
}

/** Whether a person's quote is read by the group: the fact is shown and the person released the quote. */
export function isReleased(fact: Agreeable, group: string, citation: Citation): boolean {
  return citation.kind === "person" && citation.released === true && isShown(fact, group);
}
