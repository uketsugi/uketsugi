/**
 * Why a fact in a shared project stays its person's alone, as the Projects page says it before
 * anything is shared: one clause for each reason the server holds a fact back (`PrivateBecause`),
 * so that a reason the server gains is a type error here until the page says it.
 */
import type { PrivateBecause } from "@uketsugi/contracts";

const CLAUSES: Record<Exclude<PrivateBecause, "project">, string> = {
  model_unchecked: "a model wrote it and nobody has checked it",
  no_source: "it has no citation that can be looked up",
  merged_word: "a duplicate merged into it has none",
  cites_private: "it cites a fact of yours that others cannot see",
  has_contact: "it holds a phone number or an e-mail address",
};

/** What the share dialog says of the facts that stay private, and how a person gets one shown. */
export const STAYS_ALONE = `A fact stays yours alone while ${Object.values(CLAUSES).slice(0, -1).join(", while ")}, or while ${Object.values(CLAUSES).at(-1) ?? ""}; open the fact and it says which. What you told your agents, a file or a document only you can open, and a fact with a phone number or an e-mail address are shown to the group only when you choose to: open the fact and show it.`;
