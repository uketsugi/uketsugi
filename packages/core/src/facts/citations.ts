/**
 * Citations: from what an agent sends to the typed record, its class and its lookup keys.
 * The class is the agent's word in every tier: the server opens no source and fetches no URL. It
 * only refuses to call checkable what cannot be open to an audience: a path on one machine, an
 * address that is not public.
 */
import { UUID_SHAPE } from "../text/uuid-shape.ts";
import type { Citation as CitationView } from "@uketsugi/contracts";
import type { Citation, ClassedCitation, Fact, ProjectRef } from "../domain.ts";
import { invalidInput } from "../failure.ts";
import { remoteKey } from "../remote.ts";
import { contactsIn, hasContact } from "../scan/scanner.ts";
import { isRecord } from "../validate.ts";

const COMMIT = /^(?:commit\s+)?([0-9a-f]{7,40})$/i;
/** The shape of an id, in a syntax every regular-expression engine here reads; match it ignoring case. */
const UUID = new RegExp(`^${UUID_SHAPE}$`, "i");

/** Whether a text has the shape of an id. One that has not is never sent to a store as one. */
export function isUuid(value: string): boolean {
  return UUID.test(value);
}
/** `path`, then lines as `:12`, `:12-40`, `#L12` or `#L12-L40`, then `@commit`; lines and commit are optional. */
const FILE = /^([^\s:#]+?)(?:(?::|#L)(\d+)(?:-L?(\d+))?)?(?:@([0-9a-f]{7,40}))?$/i;
const WEB = /^https?:\/\//i;
/** A path that names a place on one machine: absolute, under a home directory, on a drive, or climbing out. */
const MACHINE_PATH = /^(?:\/|~|[A-Za-z]:[\\/])|(?:^|\/)\.\.(?:\/|$)/;

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/** Files that have no extension and are named all the same. */
const NAMED_FILES = new Set(["makefile", "dockerfile", "license"]);

/** Whether a word names a file: it holds a slash, ends in an extension that is not all digits (`v1.2.3` is a version), or is a well-known name. */
function namesFile(path: string): boolean {
  if (path.includes("/") || NAMED_FILES.has(path.toLowerCase())) return true;
  const extension = path.slice(path.lastIndexOf(".") + 1);
  return path.includes(".") && extension !== "" && !/^\d+$/.test(extension);
}

/** Whether lines are a place in a file: from line 1 on, and a range that does not end before it starts. */
function linesExist(from: string, to?: string): boolean {
  return Number(from) >= 1 && (to === undefined || Number(to) >= Number(from));
}

/** The file a string names, if it has the shape of a path inside a repository. */
function fileOf(value: string, repo: string): Citation | null {
  const file = FILE.exec(value);
  const path = file?.[1] ?? "";
  if (file === null || !namesFile(path) || MACHINE_PATH.test(path)) return null;
  const [, , from, to, commit] = file;
  if (from !== undefined && !linesExist(from, to)) return null;
  return {
    kind: "file",
    repo,
    path,
    ...(from === undefined ? {} : { lines: to === undefined ? from : `${from}-${to}` }),
    ...(commit === undefined ? {} : { commit: commit.toLowerCase() }),
  };
}

/**
 * Whether a fact cites the reader's own person: the reader wrote it and one of its citations is a
 * person's word. A teammate's fact that cites its author is not the reader's person's word.
 */
export function citesPerson(fact: Pick<Fact, "citations" | "author">, reader: string): boolean {
  return fact.author === reader && fact.citations.some((entry) => entry.citation.kind === "person");
}

/** A string that names a source by itself: a URL, a fact, a commit or a file. Anything else is prose. */
function referenceOf(value: string, project: ProjectRef): Citation | null {
  if (WEB.test(value)) return { kind: "web", url: value };
  if (isUuid(value)) return { kind: "fact", fact: value.toLowerCase() };
  // Only a repository has commits anyone else can open. A file is a file wherever it is: outside
  // a repository it is a citation too, and `classify` says that only its person has it.
  if (project.kind === "repository") {
    const commit = COMMIT.exec(value)?.[1];
    if (commit !== undefined)
      return { kind: "commit", repo: project.key, commit: commit.toLowerCase() };
  }
  return fileOf(value, project.key);
}

/** The kind an object without one most plainly is, by the field only that kind has. */
function kindOf(raw: Record<string, unknown>): unknown {
  if (raw.kind !== undefined) return raw.kind;
  const fields: [string, Citation["kind"]][] = [
    ["url", "web"],
    ["path", "file"],
    ["commit", "commit"],
    ["fact", "fact"],
    ["who", "person"],
    ["title", "document"],
  ];
  return fields.find(([field]) => text(raw[field]) !== undefined)?.[1];
}

/** What to send for a kind: the field that is missing from it, as an agent can copy it. */
const WHAT_TO_SEND: Record<string, string> = {
  file: 'a string such as `src/app.ts:10-20@<commit>`, or `{"kind":"file","path":"src/app.ts","lines":"10-20"}`',
  commit: 'a string such as `commit a41d07c`, or `{"kind":"commit","commit":"a41d07c"}`',
  pull_request: '`{"kind":"pull_request","number":42}`',
  issue: '`{"kind":"issue","number":42}`',
  web: 'a URL, or `{"kind":"web","url":"https://example.com/page"}`',
  fact: 'a fact id, or `{"kind":"fact","fact":"<fact id>"}`',
  document: '`{"kind":"document","title":"Design review notes","url":"https://example.com/doc"}`',
  person:
    '`{"kind":"person","who":"Priya, on call","at":"2026-11-19","quote":"all they said about it, limits included"}`',
};

/** The failure for an object citation that lacks a field its kind needs. */
function missing(at: string, kind: unknown, field: string) {
  const send = WHAT_TO_SEND[String(kind)];
  return invalidInput(
    `${at} is a ${String(kind)} citation without \`${field}\`.`,
    send === undefined
      ? `Add \`${field}\` to that citation.`
      : `Send that citation as ${send}; the \`ref\` a result shows is accepted in its place.`,
  );
}

/** The fields each kind's `citationText` writes into the one text of a `ref`, taken back out of it. */
const OF_REF: Record<
  string,
  (ref: string, repo: string, given: Record<string, unknown>) => Record<string, unknown>
> = {
  file: (ref, repo) => fileOf(ref, repo) ?? { path: ref },
  commit: (ref) => ({ commit: COMMIT.exec(ref)?.[1] }),
  pull_request: (ref) => itemOfRef(ref),
  issue: (ref) => itemOfRef(ref),
  web: (ref) => ({ url: ref }),
  fact: (ref) => ({ fact: ref.replace(/^fact\s+/i, "") }),
  document: (ref) => {
    const [, title = ref, url] = /^(.*?)(?: \((https?:\/\/[^)]+)\))?$/.exec(ref) ?? [];
    return { title, url };
  },
  person: (ref, _repo, given) => {
    // The time is in the line after a comma; when the citation names it, it is cut off.
    const at = text(given.at);
    if (at !== undefined && ref.endsWith(`, ${at}`)) return { who: ref.slice(0, -at.length - 2) };
    const [, who = ref, dated] = /^(.*?)(?:, (\d{4}-\d{2}-\d{2}.*))?$/.exec(ref) ?? [];
    return { who, at: dated };
  },
};

/** A pull request or an issue from its line, `<repository> pull request 42`: the repository is in it. */
function itemOfRef(ref: string): Record<string, unknown> {
  const [, repo, number] = /^(.+?) (?:pull request|issue) (\d+)$/.exec(ref) ?? [];
  return { repo, number };
}

/**
 * An object with a `ref`, the shape a result shows (`{"ref": …, "kind": …}`), as an object with
 * the fields its kind needs: `ref` is what `citationText` wrote for that kind. Fields the object
 * names itself are not taken from it.
 */
function withRef(given: Record<string, unknown>, repo: string): Record<string, unknown> {
  const ref = text(given.ref);
  if (ref === undefined) return given;
  const fields = OF_REF[String(given.kind)]?.(ref, repo, given) ?? { text: ref };
  return { ...fields, ...given };
}

/** A file citation from its object form: lines as `12`, `12-40` or `L12-L40`. */
function fileFrom(raw: Record<string, unknown>, repo: string, path: string): Citation {
  const lines = text(raw.lines)?.replace(/^#?L/i, "").replace(/-L/i, "-");
  const commit = text(raw.commit)?.toLowerCase();
  const [from = "", to] = lines?.split("-") ?? [];
  // A place that is not in any file is no source: what was sent is kept as what the agent said.
  if (lines !== undefined && /^\d+(-\d+)?$/.test(lines) && !linesExist(from, to)) {
    return { kind: "observation", text: `${path}:${lines}` };
  }
  return {
    kind: "file",
    repo,
    path,
    ...(lines !== undefined && /^\d+(-\d+)?$/.test(lines) ? { lines } : {}),
    ...(commit === undefined ? {} : { commit }),
  };
}

function fromObject(given: Record<string, unknown>, project: ProjectRef, at: string): Citation {
  const raw = withRef(given, project.key);
  const kind = kindOf(raw);
  const repo = text(raw.repo) ?? project.key;
  const need = (field: string): string => {
    const value = text(raw[field]);
    if (value === undefined) throw missing(at, kind, field);
    return value;
  };
  const optional = (field: string): Record<string, string> => {
    const value = text(raw[field]);
    return value === undefined ? {} : { [field]: value };
  };
  switch (kind) {
    case "file":
      return fileFrom(raw, repo, need("path"));
    case "commit":
      return { kind, repo, commit: need("commit").toLowerCase() };
    case "pull_request":
    case "issue": {
      const number = Number(raw.number);
      if (!Number.isInteger(number) || number <= 0) throw missing(at, kind, "number");
      return { kind, repo, number };
    }
    case "web":
      return { kind, url: need("url"), ...optional("quote") };
    case "fact":
      return { kind, fact: need("fact").toLowerCase() };
    case "document":
      return { kind, title: need("title"), ...optional("url") };
    case "person":
      return { kind, who: need("who"), ...optional("at"), ...optional("quote") };
    default:
      // An unknown kind counts as testimony: what it says is kept as a local observation.
      return {
        kind: "observation",
        text: text(raw.text) ?? JSON.stringify(raw),
        ...optional("at"),
      };
  }
}

/** The typed citation for one entry of a call's `citations`: a string or an object. */
export function parseCitation(raw: unknown, project: ProjectRef, index: number): Citation {
  const at = `citations[${index}]`;
  const value = text(raw);
  if (value !== undefined) {
    return referenceOf(value, project) ?? { kind: "observation", text: value };
  }
  if (isRecord(raw)) {
    // A `ref` with no kind is a reference as a string is, and its kind is what the text names.
    const ref = text(raw.ref);
    if (ref !== undefined && raw.kind === undefined) return parseCitation(ref, project, index);
    return fromObject(raw, project, at);
  }
  throw invalidInput(
    `${at} is neither text nor an object.`,
    "Send each citation as a string: `path:lines`, `path:lines@commit`, a commit or a URL.",
  );
}

/**
 * One entry as the citations it holds. Agents send a list as one string in two ways: a JSON array
 * in text (`["a.ts:4","b.ts:9"]`), and references joined by commas or semicolons. A joined string
 * is split only when every part names a source by itself, so a sentence with commas stays whole.
 */
function entriesOf(raw: unknown, project: ProjectRef): unknown[] {
  if (typeof raw !== "string") return [raw];
  const value = raw.trim();
  if (value.startsWith("[")) {
    try {
      const listed: unknown = JSON.parse(value);
      if (Array.isArray(listed)) return listed;
    } catch {
      // Not JSON: it is read as written.
    }
  }
  const parts = value.split(/\s*[;,]\s*/).filter((part) => part !== "");
  const joined = parts.length > 1 && parts.every((part) => referenceOf(part, project) !== null);
  return joined ? parts : [raw];
}

/** The typed citations of a call, each source once, in the order sent. A call must name at least one. */
export function parseCitations(raw: readonly unknown[], project: ProjectRef): Citation[] {
  const entries = raw.flatMap((entry) => entriesOf(entry, project));
  const parsed = entries.map((entry, index) => parseCitation(entry, project, index));
  const seen = new Set<string>();
  const distinct = parsed.filter((citation) => {
    const key = JSON.stringify(citation);
    return seen.has(key) ? false : Boolean(seen.add(key));
  });
  if (distinct.length === 0) {
    throw invalidInput(
      "citations is empty.",
      "Say where the claim comes from: a file and its lines (`src/app.ts:10-20`), a commit or a URL.",
    );
  }
  return distinct;
}

/** Why a URL is not a public web page, or null when nothing says it is not. */
function notPublic(url: string): string | null {
  if (!URL.canParse(url)) return "not a URL";
  const host = new URL(url).hostname.toLowerCase();
  const isAddress = /^\[.*\]$|^\d+(\.\d+){3}$/.test(host);
  const isInternal = !host.includes(".") || /\.(?:local|localhost|internal|lan)$/.test(host);
  return isAddress || isInternal ? "not a public address" : null;
}

/** Why a file cited outside a repository is no source for anyone else. */
export const ONLY_YOU_HAVE = "a file only you have";

/** A file's class: checkable only where it is in a repository, which is where anyone it is shown to can open it. */
function classifiedFile(citation: Extract<Citation, { kind: "file" }>): ClassedCitation {
  if (MACHINE_PATH.test(citation.path)) {
    return { citation, class: "testimony", reason: "a path on one machine, not in the repository" };
  }
  // A project that is not a repository names its files by its own key, which no one else can look in.
  return remoteKey(citation.repo) === citation.repo
    ? { citation, class: "checkable" }
    : { citation, class: "testimony", reason: ONLY_YOU_HAVE };
}

/**
 * A citation's class. A repository item or a public web page is checkable: anyone in the audience
 * can open it. A cited fact passes its own class on, which `factIsCheckable` answers. Everything
 * else is testimony, with the reason.
 */
export function classify(
  citation: Citation,
  factIsCheckable: (factId: string) => boolean,
): ClassedCitation {
  const testimony = (reason: string): ClassedCitation => ({ citation, class: "testimony", reason });
  switch (citation.kind) {
    case "file":
      return classifiedFile(citation);
    case "commit":
    case "pull_request":
    case "issue":
      return { citation, class: "checkable" };
    case "web": {
      const reason = notPublic(citation.url);
      return reason === null ? { citation, class: "checkable" } : testimony(reason);
    }
    case "fact":
      return factIsCheckable(citation.fact)
        ? { citation, class: "checkable" }
        : testimony("the cited fact rests on testimony");
    case "observation":
      return testimony(
        MACHINE_PATH.test(citation.text) && !/\s/.test(citation.text)
          ? "a path on one machine, not in the repository"
          : "a local observation",
      );
    case "document":
      return testimony("needs sign-in");
    case "person":
      return testimony("a person said so");
  }
}

/** The ids of the facts a list of citations cites. */
export function citedFacts(citations: readonly Citation[]): string[] {
  return citations.flatMap((citation) => (citation.kind === "fact" ? [citation.fact] : []));
}

/** The ids of the facts a stored fact's citations cite. */
export function citedBy(citations: readonly ClassedCitation[]): string[] {
  return citedFacts(citations.map((entry) => entry.citation));
}

/** Fields that hold an id or a position, which no scan may rewrite. */
const FIXED_FIELDS = new Set(["kind", "fact", "commit", "lines"]);
/** Fields that are references, not prose: an address in one is part of where the source is. */
const REFERENCE_FIELDS = new Set(["repo", "path", "url"]);

/** The citation with each of its texts passed through `rewrite`, which is told whether the text is a reference. */
export function mapCitationText(
  citation: Citation,
  rewrite: (field: string, value: string, isReference: boolean) => string,
): Citation {
  const entries = Object.entries(citation).map(([field, value]): [string, unknown] =>
    typeof value === "string" && !FIXED_FIELDS.has(field)
      ? [field, rewrite(field, value, REFERENCE_FIELDS.has(field))]
      : [field, value],
  );
  return Object.fromEntries(entries) as Citation;
}

/** A citation in one line, as a result shows it. */
export function citationText(citation: Citation): string {
  switch (citation.kind) {
    case "file": {
      const lines = citation.lines === undefined ? "" : `:${citation.lines}`;
      return `${citation.path}${lines}${citation.commit === undefined ? "" : `@${citation.commit}`}`;
    }
    case "commit":
      return `commit ${citation.commit}`;
    case "pull_request":
      return `${citation.repo} pull request ${citation.number}`;
    case "issue":
      return `${citation.repo} issue ${citation.number}`;
    case "web":
      return citation.url;
    case "fact":
      return `fact ${citation.fact}`;
    case "observation":
      return citation.text;
    case "document":
      return citation.url === undefined ? citation.title : `${citation.title} (${citation.url})`;
    case "person":
      return citation.at === undefined ? citation.who : `${citation.who}, ${citation.at}`;
  }
}

/**
 * What a citation holds that its one line (`ref`) does not say, so that a result sent back as it
 * was shown names the same source: the repository when it is not the project's, a web or
 * person quote, the time of a person's word or an observation.
 */
function beyondRef(citation: Citation, project: string, quoted: boolean): Record<string, string> {
  const extra: Record<string, string> = {};
  if ("repo" in citation && citation.repo !== project) extra.repo = citation.repo;
  if (citation.kind === "web" && citation.quote !== undefined) extra.quote = citation.quote;
  if (citation.kind === "person" && citation.quote !== undefined && quoted)
    extra.quote = citation.quote;
  if ((citation.kind === "person" || citation.kind === "observation") && citation.at !== undefined)
    extra.at = citation.at;
  return extra;
}

/** What a fact needs to say whether its author agreed to show it as it stands. */
type Agreeable = Pick<Fact, "contentHash" | "shownHash" | "shownTo">;

/**
 * Whether the fact's author agreed, on the dashboard, to show it as it now stands to the audience
 * `to`: they agreed to the text whose hash is stored, and to that audience, and the fact still has
 * the text. A correction or a merge changes the hash, so the agreement goes with the old text, and
 * it is to one audience and no other. The one place this is answered.
 */
export function isShown(fact: Agreeable, to: string): boolean {
  return fact.shownHash !== null && fact.shownHash === fact.contentHash && fact.shownTo === to;
}

/** What a rule about a fact's citations needs of it. */
type Cited = Pick<Fact, "citations">;

/** Whether a fact has a citation anyone it is shown to can open. */
export function hasSource(fact: Cited): boolean {
  return fact.citations.some((entry) => entry.class === "checkable");
}

/**
 * What a fact with no source anyone can open rests on, which only its person can show: `word`,
 * what they told an agent, or `theirs`, a file only they have or a document that needs sign-in. Null
 * where a source stands in, or nothing of the person's does. The one place this is decided.
 */
export function restsOn(fact: Cited): "word" | "theirs" | null {
  if (hasSource(fact)) return null;
  const kinds = new Set(fact.citations.map((entry) => entry.citation.kind));
  if (kinds.has("person")) return "word";
  return kinds.has("file") || kinds.has("document") ? "theirs" : null;
}

/** Whether a fact rests on what only its person has, and so they can show it, and vouch for it, to the group. */
export function restsOnWord(fact: Cited): boolean {
  return restsOn(fact) !== null;
}

/** Whether a fact has a quote of a person's words, which another reader is not given unless the author showed it. */
export function hasPersonQuote(fact: Cited): boolean {
  return fact.citations.some(
    (entry) => entry.citation.kind === "person" && entry.citation.quote !== undefined,
  );
}

/**
 * Whether a fact's words hold a phone number or an e-mail address: in its claim, its detail, a
 * quote, a title, or where a citation points, which a group would read as it is. Read from the
 * text, so a correction that adds or removes one changes the answer, and a fact stored before
 * contacts were kept holds none.
 */
export function holdsContact(
  fact: Cited & { readonly claim?: string | null; readonly detail?: string | null },
): boolean {
  const cited = fact.citations.flatMap((entry) =>
    Object.entries(entry.citation).filter(
      (field): field is [string, string] =>
        typeof field[1] === "string" && !FIXED_FIELDS.has(field[0]),
    ),
  );
  const prose = [
    fact.claim,
    fact.detail,
    ...cited.filter(([field]) => !isReference(field)).map(([, text]) => text),
  ];
  return (
    prose.some((text) => typeof text === "string" && hasContact(text)) ||
    cited.some(([field, text]) => isReference(field) && pointsAtContact(field, text))
  );
}

const isReference = (field: string): boolean => REFERENCE_FIELDS.has(field);

/** A link that is a mail or a call: `mailto:` with an address, `tel:` with a number. */
const CONTACT_LINK = /\b(?:mailto:[^\s?#]*@|tel:\+?[\d\s().-]{6,})/i;

/**
 * Whether where a citation points is somebody's address or number. A file, a package and a
 * repository name things, and `logo@2x.png` or `?id=415-555-2671` in one is not a person, so a link's
 * `mailto:` or `tel:` is all that counts there. A URL is read as strictly as prose, except that a
 * number counts only when it is written as one with its plus, since a URL's digits are ids.
 */
function pointsAtContact(field: string, text: string): boolean {
  const reads = [text, decoded(text)];
  if (reads.some((read) => CONTACT_LINK.test(read))) return true;
  return (
    field === "url" &&
    reads.some((read) =>
      contactsIn(read).some((found) => found.rule === "email" || found.text.startsWith("+")),
    )
  );
}

/** A text with its percent-encoding undone, as an address says an `@` or a `+`; as it is when it holds none. */
function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * Whether a reader may be shown what a person said in a fact's citations: the fact's author, and
 * anyone else only when the author showed it (`isShown`). A person's quote is said to one
 * person's agent; it is not shared with the fact. The one place this is answered.
 */
export function mayHearQuote(
  reader: string,
  fact: Agreeable & Pick<Fact, "author" | "audienceId">,
): boolean {
  return fact.author === reader || isShown(fact, fact.audienceId);
}

/**
 * A classed citation as a result carries it, in the project it is shown in. `quoted` is whether
 * the reader may hear a person's quote (`mayHearQuote`); the writer of a fact always may.
 */
export function citationView(
  entry: ClassedCitation,
  project: string,
  quoted: boolean,
): CitationView {
  return {
    ref: citationText(entry.citation),
    kind: entry.citation.kind,
    ...beyondRef(entry.citation, project, quoted),
    class: entry.class,
    ...(entry.reason === undefined ? {} : { reason: entry.reason }),
  };
}
