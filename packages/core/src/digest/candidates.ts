/**
 * From a model's candidate to a fact that may be stored. A candidate passes everything a publish
 * passes, in the same order and by the same code: the tool's own schema, the scanner, the parsing
 * and classing of its citations. Two rules are a model's alone, because nobody checked what it
 * wrote: it must cite what the session's record itself holds (a source others can open that it
 * names, the words its person wrote in it, or, for what the agent gave the person, the agent's own
 * words), and it must not say again what its person's memory already holds.
 */
import { scopeOf, type CallContext } from "../context.ts";
import type { Citation, ClassedCitation, FactContent } from "../domain.ts";
import { classify } from "../facts/citations.ts";
import { nearFacts, sameClaim } from "../facts/duplicates.ts";
import { ToolFailure } from "../failure.ts";
import { canonicalJson } from "../hash.ts";
import type { CorePorts } from "../ports.ts";
import { ownMemory } from "../project.ts";
import { scanned } from "../usecases/facts/publish.ts";
import { contentOf } from "../usecases/facts/write.ts";
import { validateInput } from "../validate.ts";
import type { Candidate } from "./chores.ts";
import {
  quotedFrom,
  sentencesOf,
  speakersOf,
  textOfQuote,
  withList,
  type Sentence,
} from "./quotes.ts";
import { bornOut, messagesOf, textOf, type Said } from "./record.ts";

/**
 * Why a candidate is not stored: it is not a fact a publish would take (`invalid`), the session's
 * record holds no source for it (`uncited`), its person's memory holds it
 * already (`repeat`), or their plan has no room for another (`full`).
 */
export type Refusal = "invalid" | "uncited" | "repeat" | "full";

/** Whose session was read, and where: the person a model's facts are written for. */
export type Reading = Pick<CallContext, "caller" | "project" | "session">;

/** How a fact says that what it cites is the agent's own word, and no check of it. */
const ANSWERED = "the agent's answer in the session: ";

/**
 * The words in a request that show the candidate, as a citation of whoever said them (`speakersOf`).
 * Only the person's own are cited as a person's: a fact that cites a person tells its author's
 * agents what their person said.
 */
function toldIn(reading: Reading, all: readonly Sentence[], candidate: Candidate): Citation | null {
  const quoted = quotedFrom(all, candidate.told);
  if (quoted === null) return null;
  const { displayName } = reading.caller;
  const by = candidate.said_by.trim();
  const speakers = speakersOf(quoted, all, by === displayName ? "" : by);
  const quote = textOfQuote(quoted);
  if (speakers.length === 0) return { kind: "person", who: displayName, quote };
  const whose =
    speakers.length === 1
      ? `${speakers.join()}'s words, passed on in the session: `
      : "words in the session, whose is not clear: ";
  return { kind: "observation", text: whose + quote };
}

/** The agent's own words that show the candidate, as a citation. */
function answeredIn(all: readonly Sentence[], answered: string): Citation | null {
  const quoted = quotedFrom(all, answered);
  if (quoted === null) return null;
  return { kind: "observation", text: ANSWERED + textOfQuote(withList(quoted, all)) };
}

/**
 * What the record's own words show of a candidate, as citations. The person's own always count;
 * somebody else's and the agent's only where the record names no source for the candidate.
 */
function quotedIn(reading: Reading, said: readonly Said[], candidate: Candidate): Citation[] {
  const words = [
    toldIn(reading, sentencesOf(messagesOf(said, "request")), candidate),
    answeredIn(sentencesOf(messagesOf(said, "answer")), candidate.answered),
  ];
  return words.filter(
    (citation): citation is Citation =>
      citation !== null && (citation.kind === "person" || candidate.citations.length === 0),
  );
}

/**
 * The candidate's words as a publish takes them, scanned, with the citations the record bears out
 * and others can open, and the words `quoted` from it. A model cites no fact, no person and no
 * observation of its own: what it knows is the record.
 */
function wordsOf(
  reading: Reading,
  record: string,
  quoted: readonly Citation[],
  candidate: Candidate,
) {
  const { claim, citations, detail, question } = candidate;
  const input = validateInput("publish_fact", {
    project: reading.project.key,
    claim,
    citations: [...citations, ...quoted],
    ...(detail.trim() === "" ? {} : { detail }),
    ...(question.trim() === "" ? {} : { question }),
  });
  const draft = scanned(reading.project, input);
  const own = new Set(quoted.map((citation) => canonicalJson(citation)));
  const open = draft.citations.flatMap((citation): ClassedCitation[] => {
    if (own.has(canonicalJson(citation))) return [classify(citation, () => false)];
    const borne = bornOut(record, citation);
    const entry = borne === null ? null : classify(borne, () => false);
    return entry?.class === "checkable" ? [entry] : [];
  });
  return { ...draft.text, citations: open };
}

/** A fact to be written, and where. */
export interface Drafted {
  readonly place: Reading;
  readonly content: FactContent;
}

/**
 * The fact a candidate would be and where it is kept, or why it is not stored. `said` is what the
 * session left, which every citation is held against. What is about anybody's private life, the
 * person's or that of somebody they tell of, is kept in the person's own memory whatever the
 * session's project is: a group may read a project's facts, and nobody else ever reads that memory.
 * Whose words show it has no say in where it is kept.
 */
export async function draftOf(
  ports: Pick<CorePorts, "store">,
  reading: Reading,
  said: readonly Said[],
  candidate: Candidate,
): Promise<Drafted | Refusal> {
  const quoted = quotedIn(reading, said, candidate);
  if (candidate.citations.length === 0 && quoted.length === 0) return "uncited";
  let words: ReturnType<typeof wordsOf>;
  try {
    words = wordsOf(reading, textOf(said), quoted, candidate);
  } catch (error) {
    if (error instanceof ToolFailure) return "invalid";
    throw error;
  }
  if (words.citations.length === 0) return "uncited";
  const { caller } = reading;
  const project = candidate.about === "person" ? await ownMemory(ports, caller) : reading.project;
  // The agent may have recorded in the project what belongs in the person's own memory.
  const places = [...new Set([project.key, reading.project.key])];
  const near = await Promise.all(
    places.map((key) => nearFacts(ports.store, scopeOf(caller), key, words.claim)),
  );
  const held = near
    .flat()
    .some((fact) => fact.author === caller.principalId && sameClaim(fact.claim, words.claim));
  return held ? "repeat" : { place: { ...reading, project }, content: await contentOf(words) };
}
