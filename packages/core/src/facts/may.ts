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
  return isLive(fact) && !where.superseded && mayWriteIn(reader, where.group, fact.audienceId);
}

/** Whether the reader may correct the fact's words. */
export function mayCorrect(reader: Caller, fact: Fact, where: Where): boolean {
  return isAuthor(reader, fact) && mayChange(reader, fact, where);
}

/**
 * Whether the reader's check is accepted and would confirm the fact: another person's makes it
 * confirmed, and so does its author's of a fact a model wrote. The author's of their agent's
 * only refreshes it, and a fact already confirmed has nothing to confirm.
 */
export function mayConfirm(reader: Caller, fact: Fact, where: Where): boolean {
  return (
    fact.status === "unconfirmed" &&
    (fact.digestSession !== null || !isAuthor(reader, fact)) &&
    mayChange(reader, fact, where)
  );
}
