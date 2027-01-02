import {
  CHANGED,
  factsMatchUnder,
  heldBack,
  heldElsewhere,
  type Matching,
  nearestFollow,
  NO_LINE_HERE,
  noConfidentMatch,
  openTasksExist,
  NOT_CHECKED,
  NOTHING_FOUND,
  SETTLED,
  type Fact as FactView,
  type SearchFactsInput,
  type SearchFactsResult,
} from "@uketsugi/contracts";
import {
  embedWithin,
  idOf,
  liveHeads,
  scopeOf,
  type CallContext,
  type Outcome,
} from "../../context.ts";
import type { Caller, Fact } from "../../domain.ts";
import { citesPerson } from "../../facts/citations.ts";
import { checkOf } from "../../facts/rests-on.ts";
import { factViews, readIn } from "../../facts/views.ts";
import { invalidInput } from "../../failure.ts";
import type { CorePorts, ModelVector } from "../../ports.ts";
import type { CandidateRow, PassRow, SearchQuery } from "../../search-port.ts";
import {
  passValuesOf,
  ranksByFact,
  SEARCH_PROFILE,
  type SearchProfile,
} from "../../search/fusion.ts";
import { confidenceOf, rankCandidates, type RankedCandidate } from "../../search/standing.ts";
import { extractIdentifiers, normalizeText } from "../../text/analyze.ts";
import { foldersToTry, searchedWith } from "../../project.ts";
import { SESSION_IDLE_MS } from "../../sessions.ts";
import { leaseStanding, UNFINISHED } from "../../tasks/lease.ts";

type SearchOutcome = Outcome<SearchFactsResult>;

/** Whose search it is and where: all a search reads of a call. */
type Asker = Pick<CallContext, "caller" | "project">;

/** How long a search waits for the query's vector before it runs on the lexical passes alone. */
const QUERY_EMBED_BUDGET_MS = 1500;
/** The most matched facts below the limit that cite the person, which a result shows after the others. */
const TOLD_BELOW_LIMIT = 2;
/** How many ranks below the limit are read at a time while looking for them. */
const TOLD_READ_BATCH = 20;
/** The most candidates an explanation lists. */
const EXPLAIN_LIMIT = 50;

/** Facts asked for by their ids, all shown, with what is to be said of them. */
const asked = (facts: FactView[], message: string | undefined): SearchOutcome => ({
  matched: facts.length,
  shown: facts.length,
  confidence: facts.length > 0 ? "strong" : "low",
  facts,
  ...(message === undefined ? {} : { message }),
});

/** The facts the ids name in the projects given, as the caller may see them. */
async function factsNamed(
  ports: CorePorts,
  caller: Caller,
  projects: readonly string[],
  ids: readonly string[],
): Promise<Fact[]> {
  const scope = scopeOf(caller);
  const read = [...new Set(ids)].map((id) => ports.store.facts.get(scope, idOf(id)));
  const facts = await Promise.all(read);
  return facts.filter((fact) => fact !== null).filter((fact) => projects.includes(fact.project));
}

/** What is said of the facts a result holds back: those a line can check, and those of another folder. */
function ofHeld(
  { clock }: Pick<CorePorts, "clock">,
  { caller, project }: Asker,
  facts: readonly Fact[],
  views: readonly FactView[],
): string[] {
  const held = views.filter((fact) => fact.held === true).length;
  const away = facts.filter(
    (fact) => checkOf(fact, caller.principalId, project.key, clock.now())?.away === true,
  ).length;
  return [
    ...(held > away ? [heldBack(held - away)] : []),
    ...(away > 0 ? [heldElsewhere(away)] : []),
  ];
}

/** The most of a person's open sessions looked through for one that ran a check. */
const OPEN_SESSIONS = 100;

/** Whether an open session of the caller's with this client, in any project, has said what a check printed: one run has a session in each project it names. */
async function ranCheckLately(
  ports: CorePorts,
  { caller, session }: CallContext,
): Promise<boolean> {
  const since = new Date(ports.clock.now().getTime() - SESSION_IDLE_MS);
  const open = await ports.store.sessions.recent(
    caller.orgId,
    caller.principalId,
    OPEN_SESSIONS,
    since,
  );
  return open.some((one) => one.ranCheck && one.clientName === session.clientName);
}

/**
 * One fact by id, with the live fact at the head of its chain when it is superseded. One that a
 * line can check is held back as in a search. An agent with no way to run a line says so and is
 * given it, unless its client has lately said what a line printed, and so has one.
 */
async function byId(
  ports: CorePorts,
  ctx: CallContext,
  id: string,
  unchecked: boolean,
): Promise<SearchOutcome> {
  const scope = scopeOf(ctx.caller);
  // What a search offered to who cannot run a line is given where it was offered; an id alone is of its project.
  const projects = unchecked
    ? await searchedWith(ports, ctx.caller, ctx.project)
    : [ctx.project.key];
  const [fact = null] = await factsNamed(ports, ctx.caller, projects, [id]);
  const chain = fact === null ? [] : [fact];
  const heads = await liveHeads(ports, scope, chain);
  const head = fact === null ? undefined : heads.get(fact.id);
  const live = head === undefined ? null : await ports.store.facts.get(scope, head);
  if (live !== null) chain.push(live);
  const shut = unchecked && (await ranCheckLately(ports, ctx));
  const checks = shut ? { said: "" } : unchecked ? "beside" : "first";
  const facts = await factViews(ports, ctx.caller, chain, heads, readIn(ports, ctx, checks));
  const held = ofHeld(ports, ctx, chain, facts);
  const open = facts.some(({ check }) => check?.startsWith("Run ") === true);
  const heldSays = shut ? CHANGED : held.join(" · ");
  const message = held.length > 0 ? heldSays : unchecked && open ? NOT_CHECKED : undefined;
  return asked(facts, facts.length === 0 ? NOTHING_FOUND : message);
}

/**
 * The facts held back whose checks the agent has run: whole and as settled, each whose word is
 * among what it says was printed. Any other counts as changed, which is an answer and no error,
 * since an error is tried again until it passes.
 */
async function released(
  ports: CorePorts,
  ctx: CallContext,
  ids: readonly string[],
  said: string,
): Promise<SearchOutcome> {
  const { orgId } = ctx.caller;
  // As a search in this project offered them, those of the person's other folders among them.
  const projects = await searchedWith(ports, ctx.caller, ctx.project);
  const [found] = await Promise.all([
    factsNamed(ports, ctx.caller, projects, ids),
    ports.store.sessions.setRanCheck(orgId, ctx.session.id),
  ]);
  const facts = await factViews(ports, ctx.caller, found, undefined, readIn(ports, ctx, { said }));
  // What had no check to run is given as it always was, and not as settled.
  const unchecked =
    facts.some(({ check }) => check !== undefined) ||
    found.some(({ restsOn, author }) => restsOn === null || author !== ctx.caller.principalId);
  const given = unchecked ? NO_LINE_HERE : SETTLED;
  const message = facts.some((one) => one.held === true) ? CHANGED : given;
  return asked(facts, facts.length === 0 ? NOTHING_FOUND : message);
}

/** The most other projects a search that found nothing asks the same question of: the latest written in. */
const ASKED_ELSEWHERE = 5;

/**
 * Where the caller's facts match the question when the project holds none of theirs: the other
 * projects it may be (`foldersToTry`) that hold facts, the latest first, each asked the same
 * question with the query's one vector. Only the matching ones are named, with how many matched.
 */
async function whereFactsMatch(
  ports: CorePorts,
  ctx: Asker,
  text: string,
  embedded: Embedded,
): Promise<Matching[]> {
  const { caller, project } = ctx;
  const { facts } = ports.store;
  const scope = scopeOf(caller);
  if ((await facts.count(scope, project.key)) > 0) return [];
  const held = await facts.heldIn(scope, await foldersToTry(ports, caller, project));
  const found: Matching[] = [];
  for (const key of held.slice(0, ASKED_ELSEWHERE)) {
    const there = await rankFacts(
      ports,
      { caller, project: { ...project, key } },
      text,
      1,
      embedded,
    );
    if (there.matched > 0) found.push({ project: key, matched: there.matched });
  }
  return found;
}

/** How many tasks of the caller's in the projects a search reads wait for someone to take them: not one that a lease holds now. */
async function openTasks(ports: CorePorts, ctx: Asker, pool: readonly string[]): Promise<number> {
  const now = ports.clock.now();
  const read = await ports.store.tasks.list(scopeOf(ctx.caller), {
    project: pool,
    states: UNFINISHED,
    limit: 50,
  });
  return read.filter((task) => leaseStanding(task, now) !== "claimed").length;
}

/** The lead of a search that found little with, after it, how many open tasks of the person's may be the work. */
async function withTasksPointer(
  ports: CorePorts,
  ctx: Asker,
  pool: readonly string[],
  lead: string,
  little: boolean,
): Promise<string> {
  const waiting = little ? await openTasks(ports, ctx, pool) : 0;
  return waiting === 0
    ? lead
    : [lead, openTasksExist(waiting)].filter((part) => part !== "").join(" · ");
}

/** A query's vector, or none, and what was skipped. */
interface Embedded {
  vector: ModelVector | null;
  degraded: string[];
}

/**
 * The query's vector, or why there is none. A model that does not answer within the budget is not
 * waited for: the search runs on the lexical passes and the result says so.
 */
async function embedQuery(ports: CorePorts, text: string): Promise<Embedded> {
  if (ports.embedder === null) return { vector: null, degraded: ["no_model"] };
  try {
    const vector = await embedWithin(ports, text, "query", QUERY_EMBED_BUDGET_MS);
    return { vector, degraded: [] };
  } catch {
    // The lexical passes still answer; the result says the vector pass was skipped.
    return { vector: null, degraded: ["embedder_unavailable"] };
  }
}

/** The values a search on these ports runs with: theirs when they carry some, else the fitted ones. */
export function searchProfileOf(ports: Pick<CorePorts, "searchProfile">): SearchProfile {
  return ports.searchProfile ?? SEARCH_PROFILE;
}

/** A query's facts in their final order, and everything the order came from. */
export interface Ranking {
  /** The facts shown, best first. */
  readonly facts: Fact[];
  /** How many facts matched, shown or not. */
  readonly matched: number;
  readonly verdict: ReturnType<typeof confidenceOf>;
  /** What was skipped, for example `no_model`. */
  readonly degraded: string[];
  readonly query: SearchQuery;
  readonly profile: SearchProfile;
  readonly ranked: readonly RankedCandidate[];
}

/** The facts of some candidates, in the candidates' order. */
async function factsOf(
  ports: CorePorts,
  scope: SearchQuery["scope"],
  candidates: readonly RankedCandidate[],
): Promise<Fact[]> {
  const ids = candidates.map((candidate) => candidate.factId);
  const stored = new Map((await ports.store.facts.getMany(scope, ids)).map((f) => [f.id, f]));
  return ids.flatMap((id) => stored.get(id) ?? []);
}

/**
 * Ranks the facts the asker may see in one project, or in the `projects` given, for a query (flow F3). Four passes run in the
 * store under the asker's visible set; their ranks are fused, loose matches are dropped, and each
 * fact's standing is read from its row. The agents' search and the dashboard's are both this.
 */
export async function rankFacts(
  ports: CorePorts,
  ctx: Asker,
  text: string,
  limit: number,
  embedded?: Embedded,
  projects: readonly string[] = [ctx.project.key],
): Promise<Ranking> {
  const scope = scopeOf(ctx.caller);
  const profile = searchProfileOf(ports);
  const { vector, degraded } = embedded ?? (await embedQuery(ports, text));
  const query: SearchQuery = {
    scope,
    projects,
    query: text,
    idents: extractIdentifiers(text),
    embedding: vector,
    ...passValuesOf(profile),
  };
  const { search } = ports.store;
  const kept = await search.passes(query);
  const ids = [...new Set(kept.map((row) => row.factId))];
  const [near, rows] = await Promise.all([
    search.trigram(query, ids),
    search.candidates(query, ids),
  ]);
  const ranks = ranksByFact([...kept, ...near]);
  const ranked = rankCandidates(rows, ranks, ctx.caller.principalId, ports.clock.now(), profile);
  const head = ranked.slice(0, limit);
  return {
    facts: await factsOf(ports, scope, head),
    matched: ranked.length,
    verdict: confidenceOf(head, profile),
    degraded,
    query,
    profile,
    ranked,
  };
}

/**
 * The first facts that cite the person among those the search matched below the limit, in rank
 * order: a decision the person told is not cut by the facts about the code that outrank it. They
 * are read a few ranks at a time and the reading stops at the second.
 */
async function toldBelow(ports: CorePorts, ctx: Asker, ranking: Ranking, limit: number) {
  const scope = scopeOf(ctx.caller);
  const told: Fact[] = [];
  for (let from = limit; from < ranking.ranked.length && told.length < TOLD_BELOW_LIMIT;) {
    const batch = ranking.ranked.slice(from, (from += TOLD_READ_BATCH));
    const facts = await factsOf(ports, scope, batch);
    told.push(...facts.filter((fact) => citesPerson(fact, ctx.caller.principalId)));
  }
  return told.slice(0, TOLD_BELOW_LIMIT);
}

/** The keyword pass over a handful of facts: the ones that hold a word of the query, the largest share first. */
function rankedByWords(rows: readonly CandidateRow[]): PassRow[] {
  return rows
    .filter((row) => row.lexemeCoverage > 0)
    .sort((a, b) => b.lexemeCoverage - a.lexemeCoverage || (b.cosine ?? 0) - (a.cosine ?? 0))
    .map((row, index) => ({ factId: row.factId, pass: "keyword", rank: index + 1 }));
}

/**
 * What fills the room a search left under its limit: the nearest of the facts that did not match,
 * by meaning and by the words they hold, fused and weighed as the matches are. The values that
 * admit a match decide how sure a result is of itself, and no value of them parts what an answer
 * needs from what it does not: a question about two things matches the fact about one, and the
 * other stands a few hundredths below. A search that matched nothing is not filled, so that it can
 * say it found nothing.
 */
async function nearestUnmatched(
  ports: CorePorts,
  ctx: Asker,
  { query, profile, ranked }: Ranking,
  limit: number,
): Promise<RankedCandidate[]> {
  const room = limit - ranked.length;
  if (ranked.length === 0 || room <= 0) return [];
  const { search } = ports.store;
  const matched = ranked.map((candidate) => candidate.factId);
  const nearest = await search.nearest(query, matched);
  const rows = await search.candidates(
    query,
    nearest.map((row) => row.factId),
  );
  const ranks = ranksByFact([...nearest, ...rankedByWords(rows)]);
  const { principalId } = ctx.caller;
  return rankCandidates(rows, ranks, principalId, ports.clock.now(), profile).slice(0, room);
}

/** The ranking's reasoning: how the query was read, what was skipped, and every candidate's place and why. */
function explanation(
  ranking: Ranking,
  nearest: readonly RankedCandidate[],
  shown: ReadonlySet<string>,
): Record<string, unknown> {
  const { query, ranked, verdict, degraded, profile } = ranking;
  return {
    query: {
      normalized: normalizeText(query.query),
      identifiers: query.idents,
      projects: query.projects,
      embedded: query.embedding !== null,
    },
    skipped: degraded.map((reason) => ({ pass: "vector", reason })),
    confidence: verdict,
    profile,
    candidates: [...ranked, ...nearest].slice(0, EXPLAIN_LIMIT).map((candidate, index) => ({
      id: candidate.factId,
      position: index + 1,
      matched: index < ranked.length,
      shown: shown.has(candidate.factId),
      ranks: candidate.ranks,
      relevance: candidate.relevance,
      cosine: candidate.cosine,
      lexeme_coverage: candidate.lexemeCoverage,
      standing: candidate.standing,
      score: candidate.score,
    })),
  };
}

/** What a result with facts says before them: that none is a confident match, that others follow, that some are held back. */
function leads({ verdict, facts }: Ranking, others: number, held: readonly string[]): string {
  return [
    ...(verdict.confidence === "low" ? [noConfidentMatch(facts.length)] : []),
    ...(others > 0 ? [nearestFollow(others)] : []),
    ...held,
  ].join(" · ");
}

/**
 * Searches the facts the caller may see in the call's project. The result says how many facts
 * matched and how many it shows. When nothing at the head of the order is strong evidence,
 * confidence is low and the result says so first: the weak matches it shows are there to be
 * checked. When fewer matched than were asked for, the nearest of the rest follow them, and both
 * the result and each of those facts say that they did not match. A result that shows nothing is the nothing-found reply.
 */
export async function searchFacts(
  ports: CorePorts,
  ctx: CallContext,
  input: SearchFactsInput,
): Promise<SearchOutcome> {
  if (input.unchanged !== undefined) {
    return released(ports, ctx, input.unchanged, input.word ?? "");
  }
  const text = input.query?.trim() ?? "";
  const id = input.id?.trim() ?? "";
  if (id !== "") return byId(ports, ctx, id, input.unchecked === true);
  if (text === "") {
    throw invalidInput("search_facts needs a query or an id.", "Pass your question as `query`.");
  }
  const embedded = await embedQuery(ports, text);
  const pool = await searchedWith(ports, ctx.caller, ctx.project);
  const ranking = await rankFacts(ports, ctx, text, input.limit, embedded, pool);
  const nearest = await nearestUnmatched(ports, ctx, ranking, input.limit);
  const shownFacts = [
    ...ranking.facts,
    ...(await toldBelow(ports, ctx, ranking, input.limit)),
    ...(await factsOf(ports, scopeOf(ctx.caller), nearest)),
  ];
  const here = readIn(ports, ctx, "first");
  const views = await factViews(ports, ctx.caller, shownFacts, undefined, here);
  const held = ofHeld(ports, ctx, shownFacts, views);
  const filled = new Set(nearest.map((candidate) => candidate.factId));
  const facts = views.map(({ id, ...rest }) =>
    filled.has(id) ? { id, matched: false as const, ...rest } : { id, ...rest },
  );
  const others = facts.filter((fact) => filled.has(fact.id)).length;
  const elsewhere = facts.length === 0 ? await whereFactsMatch(ports, ctx, text, embedded) : [];
  const { confidence } = ranking.verdict;
  const nothing = elsewhere.length === 0 ? NOTHING_FOUND : factsMatchUnder(elsewhere);
  const said = leads(ranking, others, held);
  const first = facts.length === 0 ? nothing : said;
  const lead = await withTasksPointer(
    ports,
    ctx,
    pool,
    first,
    facts.length === 0 || confidence === "low",
  );
  return {
    // First, as an agent reads it: what is held back below is not to be looked for in the files.
    ...(lead === "" ? {} : { message: lead }),
    matched: ranking.matched,
    shown: facts.length,
    confidence,
    facts,
    degraded: ranking.degraded,
    ...(input.explain === true
      ? { explain: explanation(ranking, nearest, new Set(facts.map((fact) => fact.id))) }
      : {}),
  };
}
