/**
 * What a person tells their agent stays theirs until they show it, here: from the page of a fact of
 * theirs on the dashboard, they agree to show what that page showed them to the group the project
 * is shared with, and may take it back. The agreement is to that text and no other (the token the
 * page was given names it), it is the person's alone, and it ends whenever the fact goes home.
 * Whether the fact is shown is still `heldBack` and `mayHearQuote`; this only records the
 * agreement in the unit that holds the fact, and puts the fact where it now belongs (`settle`).
 */
import type {
  FactShowing,
  FactShown,
  FactsShowing,
  FactsShown,
  FactTakenBack,
} from "@uketsugi/contracts";
import { ToolFailure, invalidInput, notFound, unsupported } from "../../failure.ts";
import type { Caller, Fact, Group } from "../../domain.ts";
import { citedBy } from "../../facts/citations.ts";
import { contentHashOf } from "../../hash.ts";
import { releaseQuotes, mergedWords, toShow, offerOf, type Offer } from "../../facts/showing.ts";
import type { UnitWrites } from "../../store-port.ts";
import type { CorePorts } from "../../ports.ts";
import { onHeldFact, type HeldFact, type Place } from "../../sharing.ts";
import { stillHere } from "../../identity.ts";
import { settle } from "./place.ts";
import { requireAuthor, visibleFact } from "./write.ts";

type Ports = Pick<CorePorts, "store" | "clock" | "ids" | "embedder">;

/**
 * Runs `answer` on the person's own fact in a project they share, with what they may do with it
 * as it stands in the unit: a fact that has nothing to be shown, or to be taken back, fails and
 * nothing is done.
 */
async function onShowable<T>(
  ports: Ports,
  caller: Caller,
  id: string,
  wanting: "show" | "take_back",
  answer: (held: HeldFact, offer: Offer, place: Place, group: Group) => Promise<T>,
): Promise<T> {
  await stillHere(ports, caller);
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
    if (offer === null || (wanting === "take_back" && offer.state !== "shown")) {
      throw nothingTo(wanting);
    }
    return answer(held, offer, place, group);
  });
}

/** The answer to a person who asks for what the fact offers none of. */
function nothingTo(wanting: "show" | "take_back"): ToolFailure {
  return new ToolFailure("conflict", {
    what:
      wanting === "show"
        ? "Nothing of this fact can be shown."
        : "Nothing of this fact is shown because you said so.",
    meaning: "Nothing was changed.",
    next:
      wanting === "show"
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

/** The answer to an act that read the fact before another act showed it: it says what that one did. */
function shownAlready(offer: Offer): ToolFailure {
  const withWords = offer.words === "shown" || offer.words === "partly";
  const more = offer.words === "withheld" || offer.words === "partly";
  return new ToolFailure("conflict", {
    what: `This fact is shown already, ${withWords ? "with" : "without"} its words.`,
    meaning: "Nothing was changed by this act.",
    next: more
      ? "Read the fact's page again: it offers the words you kept back."
      : "Take the fact back and show it again to change what the group reads of it.",
  });
}

/**
 * Releases the quotes the person chose, in the words the page showed: the fact's own (`words` 0)
 * and each duplicate shown with it, as said or shortened. A quote not chosen is not released, and
 * stays in its person's own copy. What is shortened is cut in the stored fact, so no road to the
 * fact, for the group or for its author, holds the rest. The fact's vector is made again, as for
 * any change of its citations.
 */
async function releaseBeforeShowing(
  writes: UnitWrites,
  words: readonly Fact[],
  choices: NonNullable<FactShowing["quotes"]>,
  reset: boolean,
): Promise<void> {
  for (const choice of choices) {
    if (choice.words >= words.length) {
      throw invalidInput(
        `The page showed ${words.length} lots of words, and a quote of lot ${choice.words} was named.`,
        "Read the fact again: it says which quotes there are.",
      );
    }
  }
  for (const [index, fact] of words.entries()) {
    const own = choices.filter((choice) => choice.words === index);
    if (own.length === 0 && !reset) continue;
    const citations = releaseQuotes(fact.citations, own, reset);
    await writes.facts.setCitations(fact.id, {
      citations,
      citedFacts: citedBy(citations),
      contentHash: await contentHashOf({ ...fact, claim: fact.claim ?? "", citations }),
    });
  }
}

/**
 * Shows what the person's page offered: the fact, or the words of theirs in it, with the quotes
 * they released and no others. A fact already shown offers the quotes kept back, and they are
 * released the same way. Nothing is shown when the text is not the one the token names, or when
 * there is nothing to show; an act that read the fact before another showed it is told so.
 */
export async function showFact(
  ports: Ports,
  caller: Caller,
  id: string,
  input: FactShowing,
): Promise<FactShown> {
  return onShowable(ports, caller, id, "show", async ({ writes, fact }, offer, place, group) => {
    if (offer.token !== input.token)
      throw offer.state === "shown" ? shownAlready(offer) : changed();
    const more = offer.state === "shown";
    const choices = input.quotes ?? [];
    if (more && offer.words !== "withheld" && offer.words !== "partly") throw shownAlready(offer);
    if (choices.length === 0 && (more || offer.kind === "words")) {
      throw invalidInput(
        "No quote was chosen to show.",
        "Choose at least one of your quotes to show, or leave the fact as it is.",
      );
    }
    const behind = await writes.facts.behind(fact.id);
    const at = ports.clock.now();
    await releaseBeforeShowing(writes, [fact, ...mergedWords(behind)], choices, !more);
    await writes.facts.show(toShow(fact, behind), group.id, at);
    await settle(ports, place, [fact.id]);
    return { id: fact.id, shown: more ? "words" : offer.kind };
  });
}

/** What a refusal of one fact in a list says and the rest go on after: it changed, it has nothing to show, a quote was not as said, or it is not the person's. */
const REFUSED: ReadonlySet<ToolFailure["code"]> = new Set([
  "conflict",
  "invalid_input",
  "not_found",
  "forbidden",
]);

/**
 * Shows each fact the person chose, one after another, each as `showFact` does: one that changed
 * since the person read it, or has nothing left to show, is not shown and says why, and the rest
 * are shown. Any other failure stops the call there.
 */
export async function showFacts(
  ports: Ports,
  caller: Caller,
  input: FactsShowing,
): Promise<FactsShown> {
  await stillHere(ports, caller);
  const done: FactsShown = { shown: [], not_shown: [] };
  // A fact named twice is one fact: the first naming counts and the second is left alone.
  const once = input.facts.filter(
    (one, at) => input.facts.findIndex((other) => other.id === one.id) === at,
  );
  for (const { id, ...one } of once) {
    try {
      const { shown } = await showFact(ports, caller, id, one);
      done.shown.push({ id, shown });
    } catch (error) {
      if (!(error instanceof ToolFailure) || !REFUSED.has(error.code)) throw error;
      // A fact that is not the caller's is answered as one that does not exist: nothing tells which.
      const missing = error.code === "not_found" || error.code === "forbidden";
      done.not_shown.push({
        id,
        what: missing ? notFound("listed fact", id).text.what : error.text.what,
      });
    }
  }
  return done;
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
  return onShowable(ports, caller, id, "take_back", async ({ writes, fact }, offer, place) => {
    await writes.facts.hide(fact.id);
    await settle(ports, place, [fact.id]);
    return { id: fact.id, taken_back: offer.kind };
  });
}
