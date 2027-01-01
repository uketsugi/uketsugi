import type { ClassedCitation } from "../domain.ts";
import { contentHashOf } from "../hash.ts";
import type { CitationsChange } from "../store-port.ts";
import { citedBy } from "./citations.ts";

/** What a fact's store takes to give it these citations: the cited facts and the hash of what it then says. */
export async function citationsChange(
  fact: { claim: string | null; detail: string | null; question: string | null },
  citations: readonly ClassedCitation[],
): Promise<CitationsChange> {
  return {
    citations,
    citedFacts: citedBy(citations),
    contentHash: await contentHashOf({ ...fact, claim: fact.claim ?? "", citations }),
  };
}
