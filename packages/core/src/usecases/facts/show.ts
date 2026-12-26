/**
 * What a person tells their agent stays theirs until they show it, here: from the page of a fact of
 * theirs on the dashboard, they agree to show what that page showed them to the group the project
 * is shared with, and may take it back. The agreement is to that text and no other (the token the
 * page was given names it), it is the person's alone, and it ends whenever the fact goes home.
 * Whether the fact is shown is still `heldBack` and `mayHearQuote`; this only records the
 * agreement in the unit that holds the fact, and puts the fact where it now belongs (`settle`).
 */
import type { FactShowing, FactShown, FactTakenBack } from "@uketsugi/contracts";
import { ToolFailure, unsupported } from "../../failure.ts";
import type { Caller, Group } from "../../domain.ts";
import { toShow, offerOf, type Offer } from "../../facts/showing.ts";
import type { CorePorts } from "../../ports.ts";
import { onHeldFact, type HeldFact, type Place } from "../../sharing.ts";
import { settle } from "./place.ts";
import { requireAuthor, visibleFact } from "./write.ts";

type Ports = Pick<CorePorts, "store" | "clock" | "ids" | "embedder">;

/**
 * Runs `answer` on the person's own fact in a project they share, when what they may do with it
 * as it stands in the unit is `state` (and, to show it, the text the token names): a fact that
 * changed since the page was read, or has nothing to be shown or taken back, fails and nothing is done.
 */
async function onShowable<T>(
  ports: Ports,
  caller: Caller,
  id: string,
  want: { state: Offer["state"]; token?: string },
  answer: (held: HeldFact, offer: Offer, place: Place, group: Group) => Promise<T>,
): Promise<T> {
  const fact = await visibleFact(ports, caller, id);
  requireAuthor(caller, fact, "Only its author can show or take back what they told their agent.");
  const who = { caller, project: fact.project, at: ports.clock.now() };
  return onHeldFact(ports, who, fact.id, async (held, place) => {
    const { group } = place;
    if (group === null) {
      throw unsupported(
        "This project is private, so there is nobody to show the fact to.",
        "Share the project on the Projects page first.",
      );
    }
    const behind = await held.writes.facts.behind(fact.id);
    const offer = await offerOf(
      held.fact,
      behind,
      (ids) => place.own.facts.getMany(ids),
      held.writes !== place.own,
      group.id,
    );
    if (offer?.state !== want.state) throw nothingTo(want.state);
    if (want.token !== undefined && offer.token !== want.token) throw changed();
    return answer(held, offer, place, group);
  });
}

/** The answer to a person who asks for what the fact offers none of. */
function nothingTo(state: Offer["state"]): ToolFailure {
  return new ToolFailure("conflict", {
    what:
      state === "offer"
        ? "Nothing of this fact can be shown."
        : "Nothing of this fact is shown because you said so.",
    meaning: "Nothing was changed.",
    next:
      state === "offer"
        ? "Read the fact's page again: it offers what can be shown."
        : "A fact shared by what it cites stays shared; keep the project private to take back all of yours.",
  });
}

/** The answer to a person whose page no longer says what the fact does. */
function changed(): ToolFailure {
  return new ToolFailure("conflict", {
    what: "This fact changed while you were reading it, so nothing was shown.",
    meaning: "What you agree to show is the text you read, and it is not the text now.",
    next: "Read it again, then decide.",
  });
}

/**
 * Shows what the person's page offered: the fact, or the words of theirs in it. Nothing is shown
 * when the text is not the one the token names, or when there is nothing to show.
 */
export async function showFact(
  ports: Ports,
  caller: Caller,
  id: string,
  input: FactShowing,
): Promise<FactShown> {
  return onShowable(
    ports,
    caller,
    id,
    { state: "offer", token: input.token },
    async ({ writes, fact }, offer, place, group) => {
      const behind = await writes.facts.behind(fact.id);
      await writes.facts.show(toShow(fact, behind), group.id, ports.clock.now());
      await settle(ports, place, [fact.id]);
      return { id: fact.id, shown: offer.kind };
    },
  );
}

/**
 * Takes back what the person showed: a fact they showed goes home as keeping the project private
 * takes it, and words they showed in a fact that stays shared are hidden again.
 */
export async function takeBackFact(
  ports: Ports,
  caller: Caller,
  id: string,
): Promise<FactTakenBack> {
  return onShowable(
    ports,
    caller,
    id,
    { state: "shown" },
    async ({ writes, fact }, offer, place) => {
      await writes.facts.hide(fact.id);
      await settle(ports, place, [fact.id]);
      return { id: fact.id, taken_back: offer.kind };
    },
  );
}
