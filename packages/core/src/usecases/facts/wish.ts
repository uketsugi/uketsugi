/**
 * What a person wants every session of theirs to be told at its start: a fact of theirs that rests
 * on nothing but their own word, marked on the dashboard or by their answer to the server's
 * question. These words steer later sessions, so the mark is theirs alone to set, it is tied to
 * the text as `shownHash` is, and it reaches nobody else: a handshake lists only `wishesOf`.
 */
import type { FactDetail, FactWished, WishList } from "@uketsugi/contracts";
import { scopeOf } from "../../context.ts";
import type { Caller, Fact } from "../../domain.ts";
import { isWished, toldByPerson } from "../../facts/wished.ts";
import { isLive } from "../../facts/duplicates.ts";
import { ToolFailure } from "../../failure.ts";
import { scanText } from "../../scan/scanner.ts";
import type { CorePorts } from "../../ports.ts";
import { onHeldFact } from "../../sharing.ts";
import { requireAuthor, visibleFact } from "./write.ts";

type Ports = Pick<CorePorts, "store" | "clock" | "ids" | "embedder">;

/** How many wishes a handshake is made from at most: far more than its room holds. */
const WISH_LIMIT = 100;

/** The answer to a person who marks what cannot be a wish: nothing is changed. */
function notAWish(): ToolFailure {
  return new ToolFailure("conflict", {
    what: "This fact cannot be marked as a wish for all your work.",
    meaning: "Nothing was changed.",
    next: "Only a live fact that rests on what you told your agent, and nothing else, can be marked. Read its page again.",
  });
}

/**
 * Sets or clears the wish on the person's own fact. Setting it needs the fact live, its project
 * still readable by the person and the person still its only source; where `asked` is given, also
 * that the claim is the text they were asked about. Clearing needs only that the fact is theirs.
 */
export async function wishFact(
  ports: Ports,
  caller: Caller,
  id: string,
  on: boolean,
  asked?: string,
): Promise<FactWished> {
  const fact = await visibleFact(ports, caller, id);
  requireAuthor(caller, fact, "Only its author can say what their sessions are told.");
  const who = { caller, project: fact.project, at: ports.clock.now() };
  return onHeldFact(ports, who, fact.id, async ({ writes, fact: held }) => {
    const may =
      isLive(held) &&
      toldByPerson(held) &&
      (asked === undefined || held.claim === scanText(asked).text);
    if (on && !may) throw notAWish();
    await writes.facts.wish(held.id, on);
    return { id: held.id, wished: on };
  });
}

/**
 * The person's wishes, newest first: their own live facts that rest on their word alone, whose
 * text is the one they marked. Each is checked again here whatever the store returned, since the
 * handshake of every session is made from this and from nothing else.
 */
export async function wishesOf(ports: Pick<CorePorts, "store">, caller: Caller): Promise<Fact[]> {
  const found = await ports.store.facts.list(scopeOf(caller), {
    author: caller.principalId,
    citedOnlyToPerson: true,
    wished: true,
    limit: WISH_LIMIT,
  });
  return found.filter(
    (fact) =>
      fact.author === caller.principalId && isLive(fact) && toldByPerson(fact) && isWished(fact),
  );
}

/** The wishes as the dashboard lists them, with the harnesses (`toldBy`, which the server knows) that have room to tell them. */
export async function listWishes(
  ports: Pick<CorePorts, "store">,
  caller: Caller,
  toldBy: readonly string[],
): Promise<WishList> {
  const wishes = await wishesOf(ports, caller);
  return {
    told_by: [...toldBy],
    wishes: wishes.map((fact) => ({
      id: fact.id,
      claim: fact.claim ?? "",
      project: fact.project,
      at: fact.updatedAt.toISOString(),
    })),
  };
}

/** What a fact's page says of the switch: whether it is on, for the reader's own live fact that rests on their word alone; nothing otherwise. */
export function wishOf(reader: Caller, fact: Fact): FactDetail["wish"] {
  const own = fact.author === reader.principalId && isLive(fact) && toldByPerson(fact);
  return own ? { on: isWished(fact) } : undefined;
}
