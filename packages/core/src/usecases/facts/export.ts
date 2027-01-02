/**
 * The Markdown export: every fact the person may see, one document per project, written so that a
 * person can read it and another tool can take it in. A fact's text, its citations, its standing
 * and its id are all there; a redacted fact has no text and is left out.
 */
import { stillHere } from "../../identity.ts";
import { CITATION_WORD, type ApiFact } from "@uketsugi/contracts";
import { scopeOf } from "../../context.ts";
import type { Caller } from "../../domain.ts";
import { flaggedSuffix } from "../../facts/views.ts";
import type { CorePorts } from "../../ports.ts";
import { parseProject } from "../../project.ts";
import { allFacts, exportable } from "./all-facts.ts";
import { leftExport, leftProjects } from "../../left-group-records.ts";

type ReadPorts = Pick<CorePorts, "store" | "clock">;

/** One document of an export: a project's facts as Markdown. Where it is filed is the caller's to decide. */
export interface ExportFile {
  readonly project: string;
  readonly content: string;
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
    ...(fact.rests_on === undefined ? [] : [`- Worked out from: ${fact.rests_on}`]),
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
  const facts = await exportable(ports, caller, stored);
  // A project the person was taken out of is exported as the page lists it: what they wrote there.
  const left = await leftProjects(ports, caller, only);
  const theirs = (await Promise.all(left.map((one) => leftExport(ports, caller, one)))).flat();
  // What the list shows of a left project is what it exports, so the left reading replaces any other of the same fact.
  const kept = [...new Map([...facts, ...theirs].map((fact) => [fact.id, fact])).values()];
  const at = ports.clock.now();
  const keys = [...new Set(kept.map((fact) => fact.project))].sort();
  return keys.map((key) => {
    const own = kept.filter((fact) => fact.project === key);
    return { project: key, content: document(key, own, at) };
  });
}
