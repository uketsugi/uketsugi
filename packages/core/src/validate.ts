/**
 * What crosses into core is checked here, against the contract's own schemas: a tool's arguments
 * and an `/api` request's query or body. One language states every shape, bound and default; a
 * validated value has its defaults filled in.
 */
import {
  API_REQUEST_SCHEMAS,
  LIMITS,
  RESTS_ON_IS,
  TOOLS,
  type ApiRequests,
  type ToolInputs,
  type ToolName,
} from "@uketsugi/contracts";
import { Ajv, type ErrorObject, type ValidateFunction } from "ajv";
import { invalidInput, overLong, type ToolFailure } from "./failure.ts";
import { mapStrings } from "./text/map-strings.ts";

type Checks<Shapes> = { [N in keyof Shapes]: ValidateFunction<Shapes[N]> };

function compileAll<Shapes>(
  ajv: Ajv,
  schemas: Iterable<readonly [string, object]>,
): Checks<Shapes> {
  const compiled = Array.from(schemas, ([name, schema]) => [name, ajv.compile(schema)]);
  return Object.fromEntries(compiled) as Checks<Shapes>;
}

const SETTINGS = { allErrors: true, strict: true, useDefaults: true } as const;
const requests = Object.entries(API_REQUEST_SCHEMAS);

const tools = compileAll<ToolInputs>(
  new Ajv(SETTINGS),
  TOOLS.map((tool) => [tool.name, tool.inputSchema]),
);
const bodies = compileAll<ApiRequests>(new Ajv(SETTINGS), requests);
/** A query string holds text only, so a number arrives as its digits. */
const queries = compileAll<ApiRequests>(new Ajv({ ...SETTINGS, coerceTypes: true }), requests);

/** Whether a value that arrived as JSON is an object with keys: not null, and not a list. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Every string of a value at any depth, with a lone surrogate (a cut emoji) mended to U+FFFD: it
 * is not valid text, the databases refuse it, and a call is not worth losing to it.
 */
function wellFormed(value: unknown): unknown {
  return mapStrings(value, (text) => text.toWellFormed());
}

/**
 * A search's query is the one text no scan sees, and U+0000 cannot be stored or searched for; the
 * scan removes it from what is written.
 */
function withoutNul(tool: ToolName, input: Record<string, unknown>): Record<string, unknown> {
  const { query } = input;
  return tool === "search_facts" && typeof query === "string"
    ? { ...input, query: query.replaceAll("\u0000", "") }
    : input;
}

/** An object that came as the text of it, which is how Antigravity sends one; anything else is left for the schema to refuse. */
function unquoted(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    const read: unknown = JSON.parse(value);
    return isRecord(read) ? read : value;
  } catch {
    return value;
  }
}

/** What agents send in place of the declared shape often enough to accept: one citation, a bare confirmation, an object as text. */
function lenient(args: Record<string, unknown>): Record<string, unknown> {
  const { citations, confirm } = args;
  return {
    ...args,
    ...(typeof citations === "string" || isRecord(citations) ? { citations: [citations] } : {}),
    ...(typeof args.unchanged === "string" ? { unchanged: [args.unchanged] } : {}),
    ...(typeof args.rests_on === "string" ? { rests_on: unquoted(args.rests_on) } : {}),
    ...(typeof confirm === "string" ? { confirm: { checked: confirm } } : {}),
  };
}

/**
 * A publish that says what files its claim rests on and cites nothing is taken as citing them: the
 * two are near enough that agents give the one for the other, and one refused twice gave up.
 */
function citesWhatItRestsOn(args: Record<string, unknown>): Record<string, unknown> {
  const files = isRecord(args.rests_on) ? args.rests_on.files : undefined;
  if (args.citations !== undefined || !Array.isArray(files)) return args;
  const text = `Worked out from ${files.slice(0, 10).join(", ")}`;
  return { ...args, citations: [{ kind: "observation", text }] };
}

/** A fault's place as a caller would write it: `confirm.checked`. A field the schema does not hold is named itself. */
function pathOf(error: ErrorObject): string {
  const extra =
    error.keyword === "additionalProperties" ? [String(error.params.additionalProperty)] : [];
  return [...error.instancePath.split("/").slice(1), ...extra].join(".");
}

/** What is said beside a field that is not taken, where the field is one agents try and a reason helps more than the list of fields. */
const WHY_NOT_TAKEN: Readonly<Record<string, string>> = {
  audience:
    "Where a fact is seen follows how its person treats the project, and only the person chooses that, on the dashboard's Projects page.",
};

/** The reason given for the fields of a refusal that are not taken, each once. */
function reasonsFor(errors: readonly ErrorObject[]): string {
  const reasons = errors
    .filter((error) => error.keyword === "additionalProperties")
    .map((error) => WHY_NOT_TAKEN[String(error.params.additionalProperty)]);
  return [...new Set(reasons.filter((reason) => reason !== undefined))].join(" ");
}

/** The length of the text a fault is about. */
function lengthAt(value: unknown, error: ErrorObject): number {
  const found = error.instancePath
    .split("/")
    .slice(1)
    .reduce<unknown>((node, key) => (isRecord(node) ? node[key] : undefined), value);
  return typeof found === "string" ? found.length : 0;
}

/**
 * The failure of a value its schema refused: a text over its limit is refused by name with both
 * lengths; anything else names each fault by its path. A submitted value is never echoed.
 */
function refusal(
  value: unknown,
  errors: readonly ErrorObject[],
  wording: { what: string; next: string },
): ToolFailure {
  const long = errors.find((error) => error.keyword === "maxLength");
  if (long !== undefined) {
    return overLong(pathOf(long), lengthAt(value, long), Number(long.params.limit));
  }
  const issues = errors.map((error) => ({
    path: pathOf(error) || "(arguments)",
    message:
      error.keyword === "additionalProperties"
        ? "is not a field this takes"
        : (error.message ?? "is not valid"),
  }));
  const listed = issues.map((issue) => `${issue.path} ${issue.message}`).join("; ");
  const why = reasonsFor(errors);
  return invalidInput(`${wording.what}: ${listed}.${why === "" ? "" : ` ${why}`}`, wording.next, {
    issues,
  });
}

/** `citations` is bounded as a whole, as sent: no schema keyword says that of a list of texts and objects. */
function refuseLongCitations(sent: unknown): void {
  const length = sent === undefined ? 0 : JSON.stringify(sent).length;
  if (length > LIMITS.citations_chars) throw overLong("citations", length, LIMITS.citations_chars);
}

function takes(tool: ToolName): string {
  const schema = TOOLS.find((candidate) => candidate.name === tool)?.inputSchema;
  const properties = isRecord(schema?.properties) ? Object.keys(schema.properties) : [];
  return `${tool} takes: ${properties.join(", ")}.`;
}

/**
 * A call's arguments as the tool's input contract accepts them, with its defaults filled in, or an
 * `invalid_input` failure that says what is wrong and what the tool takes.
 */
export function validateInput<N extends ToolName>(tool: N, args: unknown): ToolInputs[N] {
  const validate: ValidateFunction<ToolInputs[N]> = tools[tool];
  const input = withoutNul(
    tool,
    lenient(wellFormed(isRecord(args) ? args : {}) as Record<string, unknown>),
  );
  refuseLongCitations(input.citations);
  const whole = tool === "publish_fact" ? citesWhatItRestsOn(input) : input;
  if (validate(whole)) return whole;
  const what = `${tool} was called with arguments it does not accept`;
  // An agent that guessed the fields read of `rests_on` in the list alone, and sent the call again without it.
  const rests = tool === "publish_fact" && input.rests_on === undefined ? ` ${RESTS_ON_IS}` : "";
  throw refusal(input, validate.errors ?? [], { what, next: `${takes(tool)}${rests}` });
}

/** An `/api` request's query or JSON body as its contract accepts it, with its defaults filled in. */
export function validateRequest<N extends keyof ApiRequests>(
  name: N,
  part: "query" | "body",
  sent: unknown,
): ApiRequests[N] {
  const validate: ValidateFunction<ApiRequests[N]> = (part === "query" ? queries : bodies)[name];
  const value = wellFormed(isRecord(sent) ? sent : {}) as Record<string, unknown>;
  if (validate(value)) return value;
  const what = `The request's ${part} is not what this route takes`;
  throw refusal(value, validate.errors ?? [], {
    what,
    next: "Send the fields the route's contract lists.",
  });
}
