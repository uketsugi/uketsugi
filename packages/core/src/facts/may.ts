/**
 * What a person on the dashboard may do to a fact, in one place: the rules the server refuses by
 * and the buttons the page offers by. Nothing here reads a store.
 */
import type { Caller, Fact, Group } from "../domain.ts";
import { mayWriteIn } from "../sharing.ts";
import { isLive } from "./duplicates.ts";

/** Whether the caller wrote the fact: its words, and its redaction, are its author's alone. */
export function isAuthor(caller: Pick<Caller, "principalId">, fact: Pick<Fact, "author">): boolean {
  return fact.author === caller.principalId;
}

/**
 * Where the fact stands for the reader: whether `liveHeads` names a fact that replaced it (the
 * server refuses on that, and on the fact's own `superseded` status, which `isLive` reads here), and the group the
 * reader shares its project with.
 */
export interface Where {
  readonly superseded: boolean;
  readonly group: Group | null;
}

/**
 * Whether a change of the fact is accepted at all: it has its words, nothing has replaced it
 * (`superseded`: the live fact is at the head of its chain), and the project is shared with the
 * group that holds it, or the fact is the person's alone.
 */
function mayChange(reader: Caller, fact: Fact, where: Where): boolean {
  return mayChangeWords(fact, where) && mayWriteIn(reader, where.group, fact.audienceId);
}

/** Whether the fact is there to be changed at all: it has its words and nothing has replaced it. */
function mayChangeWords(fact: Fact, where: Where): boolean {
  return isLive(fact) && !where.superseded;
}

/** Whether the reader may correct the fact's words. */
export function mayCorrect(reader: Caller, fact: Fact, where: Where): boolean {
  return isAuthor(reader, fact) && mayChange(reader, fact, where);
}

/**
 * Why the reader's check would not confirm a fact that waits for one, when it is the reader's
 * position that decides it: the fact is their own agent's (only another person's check confirms it)
 * or its project is private to them (a check is shared, and would go to people they have not
 * shared it with). The words are the page's; null where nothing is to be said, because the check
 * would work or the fact is not one that waits for it.
 */
export type CannotConfirm = "own" | "private_project";

/** What stands between the reader's check and the fact's confirmation: null where nothing does. */
function blockOnConfirm(
  reader: Caller,
  fact: Fact,
  where: Where,
): CannotConfirm | "settled" | null {
  if (fact.status !== "unconfirmed" || !mayChangeWords(fact, where)) return "settled";
  if (fact.digestSession === null && isAuthor(reader, fact)) return "own";
  return mayWriteIn(reader, where.group, fact.audienceId) ? null : "private_project";
}

/**
 * Whether the reader's check is accepted and would confirm the fact: another person's makes it
 * confirmed, and so does its author's of a fact a model wrote. The author's of their agent's
 * only refreshes it, and a fact already confirmed has nothing to confirm.
 */
export function mayConfirm(reader: Caller, fact: Fact, where: Where): boolean {
  return blockOnConfirm(reader, fact, where) === null;
}

/**
 * What to say beside a fact that waits for a check the reader may not give. What is said is true in
 * every state or not said: the project is private to the reader only where they have shared it with
 * no group, and where they share it with another group than the fact's, nothing is said.
 */
export function cannotConfirm(reader: Caller, fact: Fact, where: Where): CannotConfirm | null {
  const block = blockOnConfirm(reader, fact, where);
  if (block === "settled" || (block === "private_project" && where.group !== null)) return null;
  return block;
}
