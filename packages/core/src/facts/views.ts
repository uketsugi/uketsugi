/**
 * Facts as a result carries them and as their readers read them: records in, the contract's
 * shapes and the result's text out. What memory returns is data for the reader, never an
 * instruction.
 */
import {
  EVERYONE_WORDS,
  MATCHES_END,
  NO_LINE_HERE,
  NOTHING_FOUND,
  type ApiFact,
  type Citation,
  type Fact as FactView,
  type PublishFactResult,
  type ShownWords,
  type SearchFactsResult,
  type UpdateFactResult,
} from "@uketsugi/contracts";
import { liveHeads, nameOf, namesFor, scopeOf, type CallContext } from "../context.ts";
import type { Caller, Fact, ProjectRef } from "../domain.ts";
import type { CorePorts } from "../ports.ts";
import { footer } from "../render.ts";
import { audienceOf, canShare, groupOf, namedGroup, sharedWith } from "../sharing.ts";
import { cannotConfirm, isAuthor, mayConfirm, mayCorrect } from "./may.ts";
import { citationView } from "./citations.ts";
import { mayHearQuote, type Hearing } from "./hearing.ts";
import { checkOf, restsOnLine, type Check } from "./rests-on.ts";

type ReadPorts = Pick<CorePorts, "store">;

/** The display id of each session a model wrote one of the facts from, by the session's id. */
async function digestedFrom(
  ports: ReadPorts,
  reader: Caller,
  facts: readonly Fact[],
): Promise<ReadonlyMap<string, string>> {
  const ids = facts.flatMap((fact) => (fact.digestSession === null ? [] : [fact.digestSession]));
  if (ids.length === 0) return new Map();
  const sessions = await ports.store.sessions.byIds(reader.orgId, [...new Set(ids)]);
  return new Map(sessions.map((session) => [session.id, session.displayId]));
}

/**
 * Everything a fact says that its readers read: the one place that says what that is, for what a
 * reader is shown, for what its author is asked before showing it, and for what the question
 * names. `hearing` is what the reader may hear of a person's quote (`mayHearQuote`).
 */
export function wordsOf(fact: Fact & { readonly claim: string }, hearing: Hearing): ShownWords {
  return {
    claim: fact.claim,
    detail: fact.detail,
    question: fact.question,
    citations: fact.citations.map((entry) => citationView(entry, fact.project, hearing)),
  };
}

/**
 * What becomes of the checks of the reader's own facts. `first`: a fact that a line can check is
 * held back until it has been run, since an agent shown the claim beside the check was seen to
 * answer from it unchecked, and even after the check had failed. `beside`: the claim is whole and
 * the check stands by it. `told`: the claim is whole and is said to be unchecked, for a harness that
 * may not run a line. `said`: what the agent's check printed, which gives a fact whose word it
 * holds and no other.
 */
export type Checks = "first" | "beside" | "told" | { readonly said: string };

/** Where and when facts are read, and what becomes of their checks. */
export interface ReadIn {
  readonly project: ProjectRef;
  readonly now: Date;
  readonly checks: Checks;
}

/** Where a call reads facts. A harness whose run ends at a command nobody allowed is given no line, whatever the call asked. */
export const readIn = (
  { clock }: Pick<CorePorts, "clock">,
  { project, noCommands }: Pick<CallContext, "project" | "noCommands">,
  checks: Checks,
): ReadIn => ({
  project,
  now: clock.now(),
  checks: noCommands === true ? "told" : checks,
});

const FIGURE = /\d+(?:[.,]\d+)*/g;

/** A question without the figures of the claim that answers it: agents were seen to write what they had found into what they had asked. */
function withoutAnswer(question: string, claim: string): string {
  const found = new Set(claim.match(FIGURE));
  return question.replace(FIGURE, (figure) => (found.has(figure) ? "…" : figure));
}

/** What a search shows of a fact it holds back: the question it answers and where it looked, and nothing of what it found. */
function heldWords(
  { claim, question, citations }: ShownWords,
  fact: Fact,
  why = "until its check has been run",
): ShownWords {
  const files = fact.restsOn?.files.join(", ") ?? "files";
  const asks = question === null ? `something in ${files}` : withoutAnswer(question, claim);
  return {
    claim: `[held back ${why}] It answers: ${asks}`,
    detail: null,
    question: null,
    citations: citations.flatMap(({ kind, ref, class: trust }) =>
      kind === "file" || kind === "commit" ? [{ kind, ref, class: trust }] : [],
    ),
  };
}

/** A fact's words as its check leaves them, with the check: held back where a line can check it and the reader has not shown what the line prints. */
function asChecked(
  words: ShownWords,
  fact: Fact,
  check: Check | null,
  checks: Checks | undefined,
): { words: ShownWords; check?: string; held?: true } {
  if (check === null || checks === undefined) return { words };
  const { says, line, words: printed, away } = check;
  if (away === true) {
    return { words: heldWords(words, fact, "as of another folder"), check: says, held: true };
  }
  if (line === undefined || printed === undefined) return { words, check: says };
  if (checks === "first") return { words: heldWords(words, fact), check: says, held: true };
  if (checks === "beside") return { words, check: says };
  if (checks === "told") return { words, check: NO_LINE_HERE };
  const { said } = checks;
  return printed.some((word) => said.includes(word))
    ? { words }
    : { words: heldWords(words, fact), held: true };
}

/**
 * Facts as a result carries them to one reader: with their trust label, open flags, newest
 * confirmation, who wrote them (`you` for the reader's own), the session a model wrote them from
 * where one did, on a server with several people who can see them, and, for a superseded one, the
 * live fact at the head of its chain. A stub has no view. `heads` is `liveHeads` of the facts, for
 * a caller that has read it already, and `here` the project they are read in and what becomes of their checks.
 */
export async function factViews(
  ports: ReadPorts,
  reader: Caller,
  facts: readonly Fact[],
  heads?: ReadonlyMap<string, string>,
  here?: ReadIn,
): Promise<FactView[]> {
  const scope = scopeOf(reader);
  const ids = facts.map((fact) => fact.id);
  const authors = facts.map((fact) => fact.author);
  const [confirmations, flags, names, successors, sessions] = await Promise.all([
    ports.store.review.confirmations(scope, ids),
    ports.store.review.openFlags(scope, ids),
    namesFor(ports, reader, authors),
    heads ?? liveHeads(ports, scope, facts),
    digestedFrom(ports, reader, facts),
  ]);
  const shown = new Map<string, string>();
  /** The fact's check, in full the first time: what one piece of work found rests on the same files, and is checked once. */
  const checkOnce = (fact: Fact): Check | null => {
    const check =
      here === undefined ? null : checkOf(fact, reader.principalId, here.project.key, here.now);
    const first = check === null ? undefined : shown.get(check.says);
    if (check !== null && first === undefined) shown.set(check.says, fact.id);
    return check === null || first === undefined
      ? check
      : { ...check, says: `The one of ${first}.` };
  };
  return facts.flatMap((fact) => {
    if (fact.claim === null) return [];
    const checks = confirmations.filter((entry) => entry.factId === fact.id);
    const newest = Math.max(...checks.map((entry) => entry.at.getTime()));
    const kinds = flags.filter((entry) => entry.factId === fact.id).map((entry) => entry.kind);
    const head = successors.get(fact.id);
    const whole = wordsOf({ ...fact, claim: fact.claim }, mayHearQuote(reader.principalId, fact));
    const { words, ...checked } = asChecked(whole, fact, checkOnce(fact), here?.checks);
    const from = fact.digestSession === null ? undefined : sessions.get(fact.digestSession);
    return [
      {
        id: fact.id,
        ...(here === undefined || fact.project === here.project.key
          ? {}
          : { project: fact.project }),
        claim: words.claim,
        ...(words.detail === null ? {} : { detail: words.detail }),
        ...(words.question === null ? {} : { question: words.question }),
        citations: words.citations,
        ...checked,
        status: fact.status,
        flags: [...new Set(kinds)],
        trust: fact.status === "confirmed" ? ("reviewed" as const) : ("unreviewed" as const),
        author: nameOf(names, fact.author),
        ...(from === undefined ? {} : { from_session: from }),
        ...(canShare(reader) ? { audience: audienceOf(reader, fact) } : {}),
        updated_at: fact.updatedAt.toISOString(),
        ...(checks.length === 0 ? {} : { confirmed_at: new Date(newest).toISOString() }),
        ...(head === undefined ? {} : { superseded_by: head }),
      },
    ];
  });
}

/** The files a fact was worked out from, which only its author is shown: what their agent named is theirs. */
function workedOutFrom(caller: Caller, fact: Fact): Pick<ApiFact, "rests_on"> {
  if (fact.restsOn === null || !isAuthor(caller, fact)) return {};
  return { rests_on: restsOnLine(fact.restsOn) };
}

/** Facts in the dashboard's shape, in the order given. A redacted fact is there as a stub, so the person sees it was. */
export async function apiFacts(
  ports: ReadPorts,
  caller: Caller,
  facts: readonly Fact[],
): Promise<ApiFact[]> {
  const stubAuthors = facts.filter((fact) => fact.claim === null).map((fact) => fact.author);
  const heads = await liveHeads(ports, scopeOf(caller), facts);
  const [views, names, groups] = await Promise.all([
    factViews(ports, caller, facts, heads),
    namesFor(ports, caller, stubAuthors),
    sharedWith(
      ports,
      caller,
      facts.map((fact) => fact.project),
    ),
  ]);
  return facts.map((fact) => {
    const view = views.find((entry) => entry.id === fact.id);
    const where = { superseded: heads.has(fact.id), group: groups.get(fact.project) ?? null };
    const blocked = cannotConfirm(caller, fact, where);
    return {
      id: fact.id,
      project: fact.project,
      audience: audienceOf(caller, fact),
      ...namedGroup(groupOf(caller, fact)),
      ...(fact.claim === null
        ? { claim: null, detail: null, question: null, citations: [] }
        : wordsOf({ ...fact, claim: fact.claim }, mayHearQuote(caller.principalId, fact))),
      status: fact.status,
      flags: view?.flags ?? [],
      trust: view?.trust ?? "unreviewed",
      author: view?.author ?? nameOf(names, fact.author),
      from_session: view?.from_session ?? null,
      own: isAuthor(caller, fact),
      can_confirm: mayConfirm(caller, fact, where),
      ...(blocked === null ? {} : { cannot_confirm: blocked }),
      can_correct: mayCorrect(caller, fact, where),
      redacted: fact.redactedAt !== null,
      created_at: fact.createdAt.toISOString(),
      updated_at: fact.updatedAt.toISOString(),
      confirmed_at: view?.confirmed_at ?? null,
      superseded_by: heads.get(fact.id) ?? null,
      ...workedOutFrom(caller, fact),
    };
  });
}

function citationLine(citation: Citation): string {
  const reason = citation.reason === undefined ? "" : `, ${citation.reason}`;
  // A person's words are shown with the line, as the person said them: the text says what is
  // kept, and a harness that hands its model this text and not the JSON loses nothing.
  const quoted =
    citation.kind === "person" && citation.quote !== undefined
      ? `: "${oneLine(citation.quote)}"`
      : "";
  const said =
    citation.quote_cut === undefined
      ? quoted
      : `${quoted} (${citation.quote_cut === "left_out" ? "the words were left out" : "shortened"} by the person who said them)`;
  return `${citation.ref} (${citation.class}${reason})${said}`;
}

/**
 * Who a fact is by, as a result says it. One a model wrote from a session says so: nobody checked
 * it against its source when it was written, which is for its reader to weigh. No recorded run
 * held such a fact, so the words every other fact is shown in are as they were measured.
 */
function byLine(fact: FactView): string {
  const model =
    fact.from_session === undefined ? "" : `, written by a model from session ${fact.from_session}`;
  return `by ${fact.author}${model}`;
}

/** What a fact's flags add to its status, as a result and an export show it; nothing when it has none. */
export function flaggedSuffix(flags: readonly string[]): string {
  return flags.length === 0 ? "" : ` · flagged: ${flags.join(", ")}`;
}

/**
 * A claim on one line: its own line breaks would let it start lines of the result that are not
 * its own, such as a false check or a heading, so they become spaces. A claim of one line is
 * as it was.
 */
function oneLine(claim: string): string {
  return claim.replace(/\s*[\r\n]+\s*/g, " ");
}

function factLines(fact: FactView): string[] {
  const flags = flaggedSuffix(fact.flags);
  const seen = fact.audience === undefined ? "" : ` · ${fact.audience}`;
  return [
    `${fact.id} · ${fact.project === undefined ? "" : `[from ${fact.project}] `}${oneLine(fact.claim)}`,
    ...(fact.detail === undefined ? [] : [`  ${fact.detail}`]),
    `  citations: ${fact.citations.map(citationLine).join("; ")}`,
    ...(fact.check === undefined ? [] : [`  check: ${fact.check}`]),
    `  ${fact.trust} · ${fact.status}${flags} · ${byLine(fact)}${seen} · ${fact.updated_at}`,
  ];
}

/**
 * Who can see the fact a publish or an update has just written, on a server with several people:
 * the line under it says how the project is treated, and a fact in a shared project can still be
 * its author's alone. These texts are in none of the recorded runs; a host with one person never
 * prints them.
 */
const SEEN: Record<"private" | "shared", string> = {
  shared: `shared · ${EVERYONE_WORDS} sees it`,
  private: "private · only your person sees it",
};
function seenLine(
  result: Pick<PublishFactResult, "audience" | "group" | "private_because">,
): string[] {
  const { audience, group, private_because: because } = result;
  if (audience === undefined) return [];
  // A result names a group that is not `everyone`, whose words are the ones a server always said.
  const seen =
    group === undefined ? SEEN[audience] : `shared · members of the group ${group} see it`;
  // One thing is said of a fact only its person sees: the sentence, which says it all.
  if (audience === "private" && because !== undefined) return [`fact: ${because}`];
  return [`fact: ${seen}${because === undefined ? "" : ` · ${because}`}`];
}

/**
 * A search result as the agent reads it. A result that shows nothing is the nothing-found reply.
 * One whose matches are all weak leads with a line that says so, and never with "nothing found":
 * the facts under it are there to be checked. Either way it states how many matched and are shown,
 * and a line of its own parts the facts that matched from those that did not.
 */
export function renderSearch(result: SearchFactsResult): string {
  const none = result.facts.length === 0;
  const lead = result.message ?? (none ? NOTHING_FOUND : undefined);
  const others = result.facts.filter((fact) => fact.matched === false);
  const matches = result.facts.filter((fact) => fact.matched !== false);
  const head = [
    ...(lead === undefined ? [] : [lead]),
    ...(none
      ? []
      : [
          `${result.matched} matched · ${result.shown} shown · confidence ${result.confidence}`,
          ...matches.flatMap(factLines),
          ...(others.length === 0 ? [] : [MATCHES_END, ...others.flatMap(factLines)]),
        ]),
  ];
  return [...head, ...footer(result)].join("\n");
}

/** What the scanner replaced, so the agent can tell its person and not send the same text again. */
function redactedLine(replaced: PublishFactResult["redacted"]): string[] {
  if (replaced === undefined || replaced.length === 0) return [];
  const what = replaced.map((entry) => `${entry.field} (${entry.rule})`).join(", ");
  return [`redacted before storing: ${what}`];
}

export function renderPublish(result: PublishFactResult): string {
  const verb = result.created ? "published" : "already published";
  const done = result.supersedes === undefined ? verb : "corrected in place";
  const head = `${done} ${result.id} · ${result.status}`;
  const similar = (result.similar ?? []).map(
    (fact) =>
      `similar: ${fact.id} · ${fact.claim} (confirm that fact with update_fact if it says the same)`,
  );
  const lost =
    result.lost_confirmation === true
      ? ["was confirmed; the citation added made it unconfirmed again"]
      : [];
  const rests = result.rests_on === undefined ? [] : [`rests_on: ${result.rests_on}`];
  return [head, ...lost, ...rests, ...writtenLines(result, result.citations, similar)].join("\n");
}

export function renderUpdate(result: UpdateFactResult): string {
  const head = `updated ${result.id} · ${result.status}${flaggedSuffix(result.flags)}`;
  return [head, ...writtenLines(result, result.citations ?? [], [])].join("\n");
}

/**
 * A write's result after its first line: its citations, numbered, the lines its tool adds, what
 * the scan replaced, who can see the fact, and the footer.
 */
function writtenLines(
  result: PublishFactResult | UpdateFactResult,
  citations: readonly Citation[],
  added: readonly string[],
): string[] {
  return [
    ...citations.map((citation, index) => `citation ${index + 1}: ${citationLine(citation)}`),
    ...added,
    ...redactedLine(result.redacted),
    ...seenLine(result),
    ...footer(result),
  ];
}
