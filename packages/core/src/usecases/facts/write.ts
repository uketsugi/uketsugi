/**
 * What every write of a fact shares: the citations' classes, the fact's hashes and identifiers,
 * its vector, the fact a correction names and what a correction is made of. Reads of the store
 * happen here before a unit opens; what happens inside one is in `place.ts`.
 */
import type { PublishFactInput } from "@uketsugi/contracts";
import {
  embedWithin,
  eventBy,
  idOf,
  leaveEmbedJob,
  liveHeads,
  scopeOf,
  type CallContext,
} from "../../context.ts";
import type {
  Actor,
  Caller,
  Citation,
  ClassedCitation,
  Fact,
  FactContent,
  RestsOn,
} from "../../domain.ts";
import {
  citationText,
  citedBy,
  citedFacts,
  classify,
  hasSource,
  mapCitationText,
} from "../../facts/citations.ts";
import { isAuthor } from "../../facts/may.ts";
import { restsOnOf } from "../../facts/rests-on.ts";
import type { LiveFact } from "../../facts/duplicates.ts";
import { forbidden, invalidInput, notFound, ToolFailure } from "../../failure.ts";
import { claimHashOf, contentHashOf } from "../../hash.ts";
import type { CorePorts, ModelVector } from "../../ports.ts";
import { parseProject, searchedWith } from "../../project.ts";
import { scanFields, scanText, type Replacement } from "../../scan/scanner.ts";
import type { UnitWrites, VectorChange } from "../../store-port.ts";
import { extractIdentifiers } from "../../text/analyze.ts";

/** How long a write waits for its fact's vector before it leaves the fact to the embed job. */
const EMBED_BUDGET_MS = 1500;

/**
 * Who raises "source changed" on the facts that cite a fact: the source check's rule, applied in
 * the unit that changed the source.
 */
export const SOURCE_CHECK: Actor = { kind: "job", job: "check_sources", runner: "rules" };

/**
 * Scans the texts of a call's citations. A path or a URL is a reference: only secrets leave it. A
 * quote is a person's or a page's words, which keep their contacts like a fact's own.
 */
export function scanCitations(citations: readonly Citation[]): {
  citations: Citation[];
  replaced: Replacement[];
} {
  const replaced: Replacement[] = [];
  const scanned = citations.map((citation, index) =>
    mapCitationText(citation, (field, value, isReference) => {
      const result = scanText(value, { keepContacts: isReference || field === "quote" });
      const where = `citations[${index}].${field}`;
      replaced.push(...result.rules.map((rule) => ({ field: where, rule })));
      return result.text;
    }),
  );
  return { citations: scanned, replaced };
}

/**
 * Classes a call's citations. A cited fact must be one the caller can see and that still has its
 * text; a superseded one is cited as the live fact at the head of its chain. `self` is the fact
 * being written, which may not cite itself.
 */
export async function classCitations(
  ports: Pick<CorePorts, "store">,
  caller: Caller,
  citations: readonly Citation[],
  self?: string,
): Promise<ClassedCitation[]> {
  const scope = scopeOf(caller);
  const ids = citedFacts(citations);
  const cited = ids.length === 0 ? [] : await ports.store.facts.getMany(scope, ids);
  const heads = await liveHeads(ports, scope, cited);
  const live = heads.size === 0 ? [] : await ports.store.facts.getMany(scope, [...heads.values()]);
  const resolve = (id: string): Fact | undefined => {
    const head = heads.get(id);
    const from = head === undefined ? cited : live;
    return from.find((fact) => fact.id === (head ?? id));
  };
  return citations.map((citation) => {
    if (citation.kind !== "fact") return classify(citation, () => false);
    const fact = resolve(citation.fact);
    if (fact !== undefined && fact.id === self) {
      throw invalidInput("A fact cannot cite itself.", "Cite the source the fact rests on.");
    }
    if (fact === undefined || fact.claim === null) {
      throw invalidInput(
        `A citation names fact ${citation.fact}, which is not visible here.`,
        "Cite an existing fact by the id search_facts returned, or cite the source itself.",
      );
    }
    return classify({ kind: "fact", fact: fact.id }, () => hasSource(fact));
  });
}

/** What a fact says: what is hashed, analysed, embedded and stored. */
export type FactText = Pick<LiveFact, "claim" | "detail" | "question" | "citations">;

/**
 * A fact's text with its derived keys: both hashes, the identifiers its own text holds (a question
 * is someone's wording of what it answers, and never makes a fact findable by an identifier) and
 * the facts its citations name.
 */
export async function contentOf(text: FactText): Promise<FactContent> {
  const { claim, detail, question, citations } = text;
  const [contentHash, claimHash] = await Promise.all([contentHashOf(text), claimHashOf(claim)]);
  const own = [claim, detail].filter((part) => part !== null);
  const idents = extractIdentifiers(own.join("\n"));
  const cited = citedBy(citations);
  return { claim, detail, question, citations, contentHash, claimHash, idents, citedFacts: cited };
}

/**
 * What a fact's vector is made from: the question it answers, its claim and each citation as a
 * result shows it, one to a line. A search is a question, and where an answer lives says what it
 * is about, so the three together bring a fact nearer the questions it answers than its claim
 * alone does (held-out hit@5 on the team set: 67 of 70 against 57).
 */
export function embedTextOf(fact: Pick<FactText, "claim" | "question" | "citations">): string {
  const cited = fact.citations.map((entry) => citationText(entry.citation));
  return [fact.question, fact.claim, ...cited].filter((part) => part !== null).join("\n");
}

/**
 * A fact's vector: the one way a fact is embedded, inside a write and by the embed job alike.
 * Rejects when no model is installed, the model fails or it does not answer within `budgetMs`.
 */
export function embedFact(
  ports: Pick<CorePorts, "embedder" | "clock">,
  fact: Pick<FactText, "claim" | "question" | "citations">,
  budgetMs: number,
): Promise<ModelVector> {
  return embedWithin(ports, embedTextOf(fact), "document", budgetMs);
}

/** The fact's vector for a write, or null: the write goes ahead and the embed job takes the fact. */
export function embedInline(
  ports: Pick<CorePorts, "embedder" | "clock">,
  fact: Pick<FactText, "claim" | "question" | "citations">,
): Promise<ModelVector | null> {
  return embedFact(ports, fact, EMBED_BUDGET_MS).catch(() => null);
}

/** The jobs a changed fact leaves: its vector when the call did not make one, and a look for duplicates. */
export async function enqueueFollowUps(
  ports: Pick<CorePorts, "ids" | "embedder">,
  unit: UnitWrites,
  factId: string,
  options: { embed: boolean; at: Date },
): Promise<void> {
  if (options.embed) await leaveEmbedJob(ports, unit, factId, options.at);
  const job = { id: ports.ids.uuid(), subject: factId, runAfter: options.at };
  await unit.enqueue({ ...job, kind: "consolidate" });
}

/**
 * Flags the live facts that cite `sourceId` "source changed": doubt travels one step, to the
 * facts that rest on what changed. A fact already flagged for this source is left as it is.
 */
export async function flagCiting(
  ports: Pick<CorePorts, "ids">,
  unit: UnitWrites,
  session: string | null,
  sourceId: string,
): Promise<void> {
  for (const factId of await unit.facts.citing(sourceId)) {
    const flag = { id: ports.ids.uuid(), factId, kind: "source_changed" as const };
    if (!(await unit.review.raiseFlag({ ...flag, raisedBy: SOURCE_CHECK }))) continue;
    const by = { actor: SOURCE_CHECK, session };
    await unit.append(eventBy(by, "FlagRaised", factId, { ...flag, otherFact: sourceId }));
  }
}

/** How a tool words the two refusals of a write's fact. */
interface Refusals {
  absent(): ToolFailure;
  replaced(fact: Fact, head: string): ToolFailure;
}

/**
 * A fact as a write takes it: one with its text, that nothing has replaced. Each tool words the
 * two refusals its own way: `absent` for a fact the caller cannot see (or has no text), `replaced`
 * for one whose chain has a live fact at its head.
 */
export async function liveOf(
  ports: Pick<CorePorts, "store">,
  caller: Caller,
  fact: Fact | null,
  refusals: Refusals,
): Promise<LiveFact> {
  if (fact === null || fact.claim === null) throw refusals.absent();
  const head = (await liveHeads(ports, scopeOf(caller), [fact])).get(fact.id);
  if (head !== undefined) throw refusals.replaced(fact, head);
  return { ...fact, claim: fact.claim };
}

/** The fact a write names, in the call's project, as `liveOf` takes it. */
export async function liveFactOf(
  ports: Pick<CorePorts, "store">,
  ctx: CallContext,
  id: string,
  refusals: Refusals,
): Promise<LiveFact> {
  const named = await ports.store.facts.get(scopeOf(ctx.caller), idOf(id));
  if (named === null || named.project === ctx.project.key)
    return liveOf(ports, ctx.caller, named, refusals);
  await refuseIfKeptElsewhere(ports, ctx, named);
  // Outside the session's pool the fact is absent, as it was before folders were read together.
  return liveOf(ports, ctx.caller, null, refusals);
}

/**
 * A search from a folder shows facts kept in the person's other folders and `me`, each with its
 * project. A write on one that names the session's own project is refused here with the project
 * to name. Only a project of the caller's pool is named: a wall holds for a write as for a read, and any other fact reads as absent.
 */
async function refuseIfKeptElsewhere(
  ports: Pick<CorePorts, "store">,
  ctx: Pick<CallContext, "caller" | "project">,
  fact: Fact,
): Promise<void> {
  if (!(await searchedWith(ports, ctx.caller, ctx.project)).includes(fact.project)) return;
  throw new ToolFailure("not_found", {
    what: `Fact ${fact.id} is kept under ${fact.project}, not under ${ctx.project.key}.`,
    meaning: "Nothing was changed: a fact is changed from the project it is kept in.",
    next: `Send the call again with \`project\` set to ${fact.project}.`,
  });
}

/** The fact a person names on the dashboard, wherever it is, as their scope shows it; they are told if it is not there. */
export async function visibleFact(
  ports: Pick<CorePorts, "store">,
  caller: Caller,
  id: string,
): Promise<Fact> {
  const fact = await ports.store.facts.get(scopeOf(caller), idOf(id));
  if (fact === null) throw notFound("listed fact", id);
  return fact;
}

/** Refuses a person who did not write the fact: its words are its author's to change. */
export function requireAuthor(
  caller: Caller,
  fact: Pick<Fact, "id" | "author">,
  next: string,
): void {
  if (!isAuthor(caller, fact)) {
    throw forbidden(`Fact ${fact.id} is another person's.`, next);
  }
}

/**
 * A fact's own words, scanned: secrets, card numbers and social security numbers are replaced and
 * contacts are kept, for their person to show (`heldBack`). A question is a wording of what the
 * fact answers, and is scanned in full.
 */
export function scanWords(fields: {
  readonly claim?: string | null;
  readonly detail?: string | null;
  readonly question?: string | null;
}) {
  const { claim, detail, question } = fields;
  const kept = scanFields({ claim, detail }, { keepContacts: true });
  const asked = scanFields({ question });
  return {
    fields: { ...kept.fields, ...asked.fields },
    replaced: [...kept.replaced, ...asked.replaced],
  };
}

/**
 * A fact's claim and detail as a call words them, scanned like any write: what the call names
 * replaces the fact's, what it leaves out stays. `replaced` is what the scan took out.
 */
export function reworded(
  fact: Pick<LiveFact, "claim" | "detail">,
  input: { readonly claim?: string; readonly detail?: string | null },
) {
  const text = scanWords({ claim: input.claim, detail: input.detail });
  return {
    claim: text.fields.claim ?? fact.claim,
    detail: input.detail === undefined ? fact.detail : text.fields.detail,
    replaced: text.replaced,
  };
}

/** A correction as it is prepared before its unit opens: the fact's new content, and what becomes of its vector. */
export interface Correction {
  readonly content: FactContent;
  readonly vector: VectorChange;
}

/**
 * Prepares the author's correction of `fact` to `text`. The fact is embedded again only when what
 * a vector is made from changed; a model that does not answer in time leaves it to the embed job.
 */
export async function correctionOf(
  ports: Pick<CorePorts, "embedder" | "clock">,
  fact: LiveFact,
  text: FactText,
): Promise<Correction> {
  const kept = embedTextOf(text) === embedTextOf(fact);
  return { content: await contentOf(text), vector: kept ? "kept" : await embedInline(ports, text) };
}

/** What a call says its claim rests on, as a fact of the project keeps it: names are read from that project's folder, wherever the call comes from. */
export function restsOnIn(
  ctx: CallContext,
  given: PublishFactInput["rests_on"],
  project: string,
  citations: readonly ClassedCitation[],
): RestsOn | null {
  const cited = citations.map(({ citation }) => citation);
  const ref = parseProject(project) ?? ctx.project;
  return restsOnOf(given, ref, ctx.session.firstCallAt, cited, ctx.endsAtCommand);
}

/** What a write on a stored fact does besides: keep what the call says its claim rests on, when it says it. */
export function resting(restsOn: RestsOn | null) {
  return async (unit: UnitWrites, fact: Pick<Fact, "id">): Promise<void> => {
    if (restsOn !== null) await unit.facts.rest(fact.id, restsOn);
  };
}
