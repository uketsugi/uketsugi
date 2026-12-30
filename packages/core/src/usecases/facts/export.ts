/**
 * The Markdown export: every fact the person may see, one document per project, written so that a
 * person can read it and another tool can take it in. A fact's text, its citations, its standing
 * and its id are all there; a redacted fact has no text and is left out.
 */
import { stillHere } from "../../identity.ts";
import { CITATION_WORD, type ApiFact } from "@uketsugi/contracts";
import { scopeOf } from "../../context.ts";
import type { Caller, Fact, ReadScope } from "../../domain.ts";
import { apiFacts, flaggedSuffix } from "../../facts/views.ts";
import type { CorePorts } from "../../ports.ts";
import { parseProject } from "../../project.ts";
import type { FactListQuery } from "../../store-port.ts";

/** One document of an export: a project's facts as Markdown. Where it is filed is the caller's to decide. */
export interface ExportFile {
  readonly project: string;
  readonly content: string;
}

const PAGE = 200;

type ReadPorts = Pick<CorePorts, "store" | "clock">;

type Position = Pick<Fact, "updatedAt" | "id">;

function newerThan(fact: Position, than: Position): boolean {
  return (
    fact.updatedAt.getTime() > than.updatedAt.getTime() ||
    (fact.updatedAt.getTime() === than.updatedAt.getTime() && fact.id > than.id)
  );
}

/**
 * Every fact of a scope that a listing matches, newest first, read a page at a time. A page is
 * read from where the last one ended, so a fact edited meanwhile jumps to the front and would be
 * missed: after the last page the front is read again, down to what was there at the start, until
 * nothing is newer than that, and each fact is kept once, as its last reading had it.
 */
export async function allFacts(
  ports: Pick<CorePorts, "store">,
  scope: ReadScope,
  query: Pick<FactListQuery, "project" | "author">,
): Promise<Fact[]> {
  const found = new Map<string, Fact>();
  /** Reads pages from the front, or after `from`, until a page falls short or `stop` says so. */
  const read = async (from: Position | undefined, stop: (fact: Fact) => boolean) => {
    let before = from;
    for (;;) {
      const page = await ports.store.facts.list(scope, { ...query, before, limit: PAGE });
      const held = page.findIndex(stop);
      for (const fact of held < 0 ? page : page.slice(0, held)) found.set(fact.id, fact);
      const last = page.at(-1);
      if (held >= 0 || last === undefined || page.length < PAGE) return;
      before = last;
    }
  };
  const newest = () =>
    [...found.values()].reduce<Fact | undefined>(
      (best, fact) => (best === undefined || newerThan(fact, best) ? fact : best),
      undefined,
    );
  await read(undefined, () => false);
  for (let top = newest(); top !== undefined;) {
    const was = top;
    await read(undefined, (fact) => !newerThan(fact, was));
    const now = newest();
    if (now === undefined || !newerThan(now, was)) break;
    top = now;
  }
  return [...found.values()].sort((a, b) => (newerThan(a, b) ? -1 : 1));
}

/** A fact as a section of a project's document. */
export function factSection(fact: ApiFact): string {
  const flags = flaggedSuffix(fact.flags);
  return [
    `## ${(fact.claim ?? "").replace(/\s+/g, " ").trim()}`,
    "",
    ...(fact.detail === null ? [] : [fact.detail.trim(), ""]),
    ...(fact.question === null ? [] : [`- Question: ${fact.question.replace(/\s+/g, " ").trim()}`]),
    `- Status: ${fact.status} · ${fact.trust}${flags}`,
    `- Author: ${fact.author} · updated ${fact.updated_at}`,
    ...(fact.confirmed_at === null ? [] : [`- Confirmed: ${fact.confirmed_at}`]),
    ...(fact.superseded_by === null ? [] : [`- Superseded by: ${fact.superseded_by}`]),
    "- Citations:",
    ...fact.citations.map((citation) => {
      const reason = citation.reason === undefined ? "" : `, ${citation.reason}`;
      return `  - \`${citation.ref}\` (${CITATION_WORD[citation.class]}${reason})`;
    }),
    `- Id: ${fact.id}`,
    "",
  ].join("\n");
}

function document(project: string, facts: readonly ApiFact[], at: Date): string {
  const count = `${facts.length} fact${facts.length === 1 ? "" : "s"}`;
  const head = [`# ${project}`, "", `Exported from uketsugi at ${at.toISOString()} · ${count}`, ""];
  return [...head, ...facts.map(factSection)].join("\n");
}

/**
 * The export as documents, one per project that holds a fact with text. `project` narrows it to
 * one; a project that is unknown or empty gives no document.
 */
export async function exportMarkdown(
  ports: ReadPorts,
  caller: Caller,
  project?: string,
): Promise<ExportFile[]> {
  await stillHere(ports, caller);
  const files = await exportedFiles(ports, caller, project);
  // A departure in the middle of the reading leaves files without the private memory: refused.
  await stillHere(ports, caller);
  return files;
}

async function exportedFiles(
  ports: ReadPorts,
  caller: Caller,
  project: string | undefined,
): Promise<ExportFile[]> {
  const only = project === undefined ? undefined : (parseProject(project)?.key ?? project);
  const stored = await allFacts(ports, scopeOf(caller), { project: only });
  const facts = await apiFacts(
    ports,
    caller,
    stored.filter((fact) => fact.claim !== null),
  );
  const at = ports.clock.now();
  const keys = [...new Set(facts.map((fact) => fact.project))].sort();
  return keys.map((key) => {
    const own = facts.filter((fact) => fact.project === key);
    return { project: key, content: document(key, own, at) };
  });
}
