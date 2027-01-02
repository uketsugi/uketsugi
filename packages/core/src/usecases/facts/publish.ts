import {
  SAY_WHAT_IT_RESTS_ON,
  type PublishFactInput,
  type PublishFactResult,
} from "@uketsugi/contracts";
import { eventBy, personActor, scopeOf, type CallContext, type Outcome } from "../../context.ts";
import type {
  Actor,
  Caller,
  ClassedCitation,
  Fact,
  FactContent,
  ProjectRef,
  RestsOn,
} from "../../domain.ts";
import { citationView, parseCitations } from "../../facts/citations.ts";
import { OF_FILES } from "../../facts/rests-on.ts";
import { isLive, nearFacts, takeCitations } from "../../facts/duplicates.ts";
import { invalidInput, type ToolFailure } from "../../failure.ts";
import { armDigest } from "../../digest/arm.ts";
import type { CorePorts, ModelVector } from "../../ports.ts";
import { seenBy } from "../../facts/seen.ts";
import { asPerson, sharedIfSharing, type Place } from "../../sharing.ts";
import { holdCited, landingOf, onFact } from "./place.ts";
import {
  classCitations,
  contentOf,
  correctionOf,
  embedInline,
  enqueueFollowUps,
  liveFactOf,
  requireAuthor,
  resting,
  restsOnIn,
  scanCitations,
  scanWords,
} from "./write.ts";

type PublishOutcome = Outcome<PublishFactResult>;

/** The most near-identical facts a result names. */
const SIMILAR_LIMIT = 3;

/** What a new fact is written from, as a call or a model's answer gives it. */
export type FactWords = Pick<PublishFactInput, "claim" | "citations" | "detail" | "question">;

/** A write's text and citations after the scan: nothing unscanned goes further than this. */
export function scanned(project: ProjectRef, input: FactWords) {
  const parsed = scanCitations(parseCitations(input.citations, project));
  const text = scanWords(input);
  const { claim, detail, question } = text.fields;
  if (claim === null) {
    throw invalidInput("claim is empty.", "Pass one claim that stands by itself.");
  }
  return {
    text: { claim, detail, question },
    citations: parsed.citations,
    replaced: [...text.replaced, ...parsed.replaced],
  };
}

/**
 * A publish that names the caller's own fact in `supersedes` corrects that fact in place, as
 * update_fact would: it keeps its id, and the result names it.
 */
async function correctOwn(
  ports: CorePorts,
  ctx: CallContext,
  supersedes: string,
  draft: ReturnType<typeof scanned>,
  rests: PublishFactInput["rests_on"],
): Promise<PublishOutcome> {
  const old = await liveFactOf(ports, ctx, supersedes, {
    absent: () =>
      invalidInput(
        `supersedes names fact ${supersedes}, which is not visible in this project.`,
        "Pass the id of your own fact, as search_facts returned it, or leave supersedes out.",
      ),
    replaced: (fact, head) =>
      invalidInput(
        `Fact ${fact.id} was merged into ${head}.`,
        `Pass ${head} as supersedes: it is the live fact.`,
      ),
  });
  requireAuthor(
    ctx.caller,
    old,
    "Publish your fact without supersedes; a correction of another person's fact is not supported here.",
  );
  const citations = await classCitations(ports, ctx.caller, draft.citations, old.id);
  const correction = await correctionOf(ports, old, { ...draft.text, citations });
  const write = { before: old, correction, at: ports.clock.now() };
  const restsOn = restsOnIn(ctx, rests, old.project, citations);
  const changed = await onFact(ports, ctx, write, resting(restsOn));
  return {
    id: old.id,
    status: changed ? "unconfirmed" : old.status,
    created: false,
    stored: "Your fact was corrected in place: it is stored, under the same id.",
    citations: citations.map((entry) => citationView(entry, ctx.project.key, "own")),
    supersedes: old.id,
    ...restsNote(rests, { restsOn, citations }),
    ...(await resultTail(ports, ctx, draft, old.id)),
  };
}

/** What a publish answers about `rests_on` where nothing says what the fact rests on and it cites no other source than files and what the agent saw. */
function restsNote(
  rests: PublishFactInput["rests_on"],
  fact: Pick<Fact, "restsOn" | "citations">,
): Pick<PublishFactResult, "rests_on"> {
  const ofFiles = fact.citations.every(({ citation }) => OF_FILES.has(citation.kind));
  const unsaid = rests === undefined && fact.restsOn === null;
  return unsaid && ofFiles ? { rests_on: SAY_WHAT_IT_RESTS_ON } : {};
}

/** How a publish's result ends: what the scan replaced in the call's words, and who can see the fact. */
async function resultTail(
  ports: CorePorts,
  ctx: CallContext,
  draft: Pick<ReturnType<typeof scanned>, "replaced">,
  id: string,
) {
  return {
    ...(draft.replaced.length === 0 ? {} : { redacted: draft.replaced }),
    ...(await seenBy(ports, ctx.caller, id)),
  };
}

/** A new fact as its unit stores it: what was prepared before the unit opened. */
export interface Draft {
  readonly id: string;
  readonly content: FactContent;
  readonly vector: ModelVector | null;
  /** What its agent says it was worked out from; left out of what a model wrote. */
  readonly restsOn?: RestsOn | null;
}

/**
 * Whose fact a write stores, and who performs it. An agent's publish is its person's own act in
 * the call's session. A model writes for the person of the session it read: the fact is theirs,
 * the act is the job's, and the fact names that session.
 */
export interface Writer {
  readonly caller: Caller;
  readonly project: string;
  readonly actor: Actor;
  /** The session the write belongs to, as its event records it. */
  readonly session: string;
  /** Set when a model wrote the fact from that session. */
  readonly digested?: boolean;
  /** The edition's refusal to add one more fact for this person, asked before the unit (`CorePorts.room`); null where there is room. The write is refused with it only if it would add. */
  readonly full: ToolFailure | null;
}

/**
 * Tells the edition, once the unit is over (inside it a store with one connection would wait for
 * itself), that a write was refused with what `room` said, and whether it was a call the edition
 * counted; any other outcome is left as it is. What the edition does with it is a note, and
 * whatever happens to the note, the person is refused in the words `room` gave.
 */
export async function ifTurnedAway<T>(
  ports: CorePorts,
  caller: Caller,
  full: ToolFailure | null,
  write: Promise<T>,
  byCall: boolean,
): Promise<T> {
  try {
    return await write;
  } catch (error) {
    if (full !== null && error === full) {
      await Promise.resolve(ports.turnedAway?.(caller, byCall)).catch(() => undefined);
    }
    throw error;
  }
}

/** Whether the edition has room for one more fact or task of this person: its refusal, or null. */
export async function fullFor(ports: CorePorts, caller: Caller): Promise<ToolFailure | null> {
  return (await ports.room?.(caller)) ?? null;
}

/**
 * Inside the author's unit: their same claim already stored, in whichever audience holds it, or
 * the new fact, written where the person's choice and its citations say at that moment.
 */
async function store(
  ports: CorePorts,
  writer: Writer,
  place: Place,
  draft: Draft,
): Promise<{ fact: Fact; created: boolean }> {
  const { id, content, vector, restsOn = null } = draft;
  const { project, session } = writer;
  const author = writer.caller.principalId;
  await holdCited(place, content.citedFacts);
  const shared = await sharedIfSharing(place);
  const existing =
    (await place.own.facts.findByClaimHash(author, project, content.claimHash)) ??
    (await shared?.facts.findByClaimHash(author, project, content.claimHash)) ??
    null;
  if (existing !== null) return { fact: existing, created: false };
  if (writer.full !== null) throw writer.full;
  const from = writer.digested === true ? { digestSession: session } : {};
  const writes = await landingOf(place, project, { ...content, ...from, status: "unconfirmed" });
  await writes.facts.insert({ id, project, author, content, vector, restsOn, ...from });
  const hashes = { id, contentHash: content.contentHash, claimHash: content.claimHash };
  await writes.append(eventBy(writer, "FactPublished", id, hashes));
  await enqueueFollowUps(ports, writes, id, { embed: vector === null, at: place.at });
  const fact = await writes.facts.get(id);
  if (fact === null) throw new Error("a published fact was not readable inside its own unit");
  return { fact, created: true };
}

/**
 * Stores a new fact in one unit on its author's own audience, which decides where it lands and
 * writes it there with its event and its follow-up jobs. The author's same claim in the same
 * project is returned as it is already stored, wherever it is.
 */
export function writeFact(
  ports: CorePorts,
  writer: Writer,
  draft: Draft,
): Promise<{ fact: Fact; created: boolean }> {
  const who = {
    caller: writer.caller,
    project: writer.project,
    at: ports.clock.now(),
    by: writer.actor,
  };
  return ifTurnedAway(
    ports,
    writer.caller,
    writer.full,
    asPerson(ports, who, (place) => store(ports, writer, place, draft)),
    writer.digested !== true,
  );
}

/**
 * A claim published again is the fact already stored, and a citation it did not have yet is a
 * second source for it: the fact takes it, as a correction by its author, which is why the fact
 * is unconfirmed again; a fact that was confirmed says that it lost that. What the repeat rests on
 * takes the place of what the fact did: it was worked out again, from the files as they are now. A
 * repeat that brings nothing new changes nothing.
 */
async function published(
  ports: CorePorts,
  ctx: CallContext,
  fact: Fact,
  offered: readonly ClassedCitation[],
  restsOn: RestsOn | null,
): Promise<{
  status: Fact["status"];
  citations: readonly ClassedCitation[];
  lostConfirmation: boolean;
}> {
  const same = { status: fact.status, citations: fact.citations, lostConfirmation: false };
  if (!isLive(fact)) return same;
  const { citations, taken } = takeCitations(fact.citations, { citations: offered }, new Set());
  if (taken.length === 0 && restsOn === null) return same;
  const correction =
    taken.length === 0 ? null : await correctionOf(ports, fact, { ...fact, citations });
  const write = { before: fact, correction, at: ports.clock.now() };
  const changed = await onFact(ports, ctx, write, resting(restsOn));
  const status = changed ? "unconfirmed" : fact.status;
  return {
    status,
    citations,
    lostConfirmation: fact.status === "confirmed" && status !== "confirmed",
  };
}

/** Whether the fact was published in the call's own session. */
async function publishedHere(ports: CorePorts, ctx: CallContext, id: string): Promise<boolean> {
  const ids = await ports.store.review.publishedIn(scopeOf(ctx.caller), ctx.session.id);
  return ids.includes(id);
}

/**
 * Publishes one fact (flow F2). The scanner runs first; then the citations are classed, the text
 * analysed and the fact embedded. One unit, on the caller's own audience, then decides where it
 * lands and writes it there with its event and its follow-up jobs: in the shared audience when
 * the caller's person shares the project at that moment and other people can check the fact, and
 * otherwise in the person's own. A repeated publish of the caller's same claim returns the fact
 * already stored, wherever it is, with the citations of the repeat that it did not hold. Facts already visible whose text all but holds the claim are
 * named as `similar`.
 */
export async function publishFact(
  ports: CorePorts,
  ctx: CallContext,
  input: PublishFactInput,
): Promise<PublishOutcome> {
  const draft = scanned(ctx.project, input);
  if (input.supersedes !== undefined) {
    return correctOwn(ports, ctx, input.supersedes, draft, input.rests_on);
  }
  const citations = await classCitations(ports, ctx.caller, draft.citations);
  const restsOn = restsOnIn(ctx, input.rests_on, ctx.project.key, citations);
  const text = { ...draft.text, citations };
  const vector = await embedInline(ports, text);
  const content = await contentOf(text);
  const near = await nearFacts(ports.store, scopeOf(ctx.caller), ctx.project.key, content.claim);

  const writer = {
    caller: ctx.caller,
    project: ctx.project.key,
    actor: personActor(ctx.caller),
    session: ctx.session.id,
    full: await fullFor(ports, ctx.caller),
  };
  const stored = await writeFact(ports, writer, {
    id: ports.ids.uuid(),
    content,
    vector,
    restsOn,
  });
  // What a session published is judged, with a model, against what was held, once it is over. A
  // repeat in the same session arms it again: a call that failed after the fact was stored is sent
  // again, and that arming is the step it would otherwise never take.
  if (stored.created || (await publishedHere(ports, ctx, stored.fact.id))) {
    await armDigest(ports, ctx.session, "quiet");
  }

  const fact = stored.fact;
  const held = stored.created
    ? { status: fact.status, citations: fact.citations, lostConfirmation: false }
    : await published(ports, ctx, fact, citations, restsOn);
  const similar = near.filter((other) => other.id !== fact.id).slice(0, SIMILAR_LIMIT);
  return {
    id: fact.id,
    status: held.status,
    created: stored.created,
    stored: stored.created
      ? "A new fact, stored."
      : "Your same claim was already stored: this is that fact, with any new citation joined to it.",
    citations: held.citations.map((entry) => citationView(entry, ctx.project.key, "own")),
    ...(held.lostConfirmation ? { lost_confirmation: true as const } : {}),
    ...(similar.length === 0
      ? {}
      : { similar: similar.map((other) => ({ id: other.id, claim: other.claim })) }),
    ...restsNote(input.rests_on, { restsOn: fact.restsOn, citations: held.citations }),
    ...(await resultTail(ports, ctx, draft, fact.id)),
  };
}
