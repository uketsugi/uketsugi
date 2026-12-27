/**
 * Every request of a signed-in person is counted against them, whichever road it comes by, before
 * the work it asks for is done. What counts and what it costs is the edition's (`Metering.request`);
 * this is where the server asks, once the person is known, and says what the request is: its road
 * and how much it sends, which is all a count may weigh it by.
 */
import type { ToolFailure } from "@uketsugi/core";
import type { Context, MiddlewareHandler } from "hono";
import type { AuthEnv } from "./auth.ts";
import { HOOK_TOOL } from "./connect.ts";
import { failed } from "./errors.ts";
import type { Metering, MeteredRequest, RequestRefused } from "./metering.ts";

/** The largest body any road reads: more than this is not read to be counted, and costs as this. */
export const MAX_BODY_BYTES = 256 * 1024;

declare module "hono" {
  interface ContextVariableMap {
    /** What the count said of a hook: the hook's answer is a harness's to go on with, not an error. */
    refused: ToolFailure;
  }
}

/** What an `/mcp` request says, as far as a count reads it: one JSON-RPC message, by its method and the tool it names. */
interface McpSaid {
  readonly id?: unknown;
  readonly method?: unknown;
  readonly params?: { readonly name?: unknown };
}

/** The roads that cost more than a read of a few rows are named by their paths here; every other `/api` path is one request. A hook sent as a call of `HOOK_TOOL` over `/mcp` is on the hook road, which is how it is told of a limit. */
export function roadOf(path: string, said?: McpSaid | null): MeteredRequest["road"] {
  if (path === "/mcp")
    return said?.method === "tools/call" && said.params?.name === HOOK_TOOL ? "hook" : "mcp";
  if (path === "/api/hooks/claude-code") return "hook";
  return path === "/api/export" || path.startsWith("/api/export/") ? "export" : "api";
}

/**
 * What the request sends. None where it has no body; what `Content-Length` says where it does;
 * and where a body comes with no length, what is read of a copy of it, up to the most a road reads.
 */
async function bytesOf(c: Context): Promise<number> {
  const sent = c.req.header("content-length");
  if (sent !== undefined && /^\d+$/.test(sent)) return Math.min(Number(sent), MAX_BODY_BYTES);
  const body = c.req.raw.body;
  if (body === null) return 0;
  const reader = c.req.raw.clone().body?.getReader() as
    ReadableStreamDefaultReader<Uint8Array> | undefined;
  let read = 0;
  while (reader !== undefined && read < MAX_BODY_BYTES) {
    const part = await reader.read();
    if (part.done) break;
    read += part.value.byteLength;
  }
  await reader?.cancel();
  return Math.min(read, MAX_BODY_BYTES);
}

/** What an `/mcp` request says, null where it is not one JSON-RPC message that can be read. */
async function mcpSaid(c: Context): Promise<McpSaid | null> {
  const said: unknown = await c.req.raw
    .clone()
    .json()
    .catch(() => null);
  return typeof said === "object" && said !== null && !Array.isArray(said) ? said : null;
}

/**
 * A refused tool call, in the one answer an agent reads as it does a plan's refusal: the call's
 * result is an error that says what happened, when it frees and what to do. Any other request of
 * `/mcp` (the handshake, the list of tools) has no such answer and is a 429.
 */
function mcpRefusal(c: Context, said: McpSaid | null, refused: RequestRefused): Response | null {
  if (said?.method !== "tools/call") return null;
  const { failure } = refused;
  return c.json({
    jsonrpc: "2.0",
    id: said.id ?? null,
    result: {
      isError: true,
      content: [{ type: "text", text: failure.toText() }],
      structuredContent: failure.toToolError(),
    },
  });
}

/**
 * Counts the request against the person it was signed in as. A refusal answers it with a 429 and
 * when to come again (a tool call's is the call's own error result), except a hook's, by either
 * road: that goes on to its handler, which tells the harness in the hook's own words (`c.get("refused")`), so that the
 * person's session is not shown an error.
 */
export function counted(metering: Metering | undefined): MiddlewareHandler<AuthEnv> {
  if (metering?.request === undefined) return (_c, next) => next();
  const ask = metering.request.bind(metering);
  return async (c, next) => {
    const said = c.req.path === "/mcp" ? await mcpSaid(c) : null;
    const road = roadOf(c.req.path, said);
    const refused = await ask(c.get("caller"), { road, bytes: await bytesOf(c) });
    if (refused === null) return next();
    if (road === "hook") {
      c.set("refused", refused.failure);
      return next();
    }
    if (road === "mcp") {
      const answer = mcpRefusal(c, said, refused);
      if (answer !== null) return answer;
    }
    c.header("Retry-After", String(refused.seconds));
    return failed(c, refused.failure, 429);
  };
}

/** Asks whether the person may leave one more thing behind (`Metering.held`), and refuses with a 429 where they may not. */
export function holding(metering: Metering | undefined, what: string): MiddlewareHandler<AuthEnv> {
  const ask = metering?.held?.bind(metering);
  if (ask === undefined) return (_c, next) => next();
  return async (c, next) => {
    const refusal = await ask(c.get("caller"), what);
    return refusal === null ? next() : failed(c, refusal, 429);
  };
}
