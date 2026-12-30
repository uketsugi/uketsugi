/**
 * What `/mcp` is sent is read here once, before the count and the SDK see it: not past the most a
 * road reads (`MAX_BODY_BYTES`), and as one message, since a list of calls would be counted as one
 * request (no harness connected to this server sends one; their handshakes are in the lane's evidence).
 * The count is told what the message is (`c.get("said")`), so nothing parses the body again.
 */
import { ToolFailure } from "@uketsugi/core";
import { MAX_BODY_BYTES, readBody, type BodyRead } from "./body-read.ts";
import { failed, tooLarge } from "./errors.ts";
import { HOOK_TOOL } from "./connect.ts";
import type { Context, MiddlewareHandler } from "hono";
import type { AuthEnv } from "./auth.ts";

/** What an `/mcp` request says, as far as a count reads it: one JSON-RPC message, by its method and the tool it names. */
export interface McpSaid {
  readonly id?: unknown;
  readonly method?: unknown;
  readonly params?: { readonly name?: unknown };
}

declare module "hono" {
  interface ContextVariableMap {
    /** The one JSON-RPC message an `/mcp` request holds; null where it holds none that can be read. */
    said: McpSaid | null;
    /** What the `/mcp` request sent, in bytes. */
    bytes: number;
  }
}

/** The most of a body too large that is read through, without being kept, to find the id of a hook. */
const DRAIN_BYTES = 4 * MAX_BODY_BYTES;

/**
 * A hook too large to be kept: a harness's person is shown no error for it, so it is answered as a
 * hook the count turned away is, with nothing, in the id of the call. The client writes the id
 * after the arguments, so it is looked for at the end of the body as well as at its start. A
 * request that is anything else, or is longer than is read through, is refused with a 413 that
 * names the limit.
 */
function refusedLarge(c: Context, read: BodyRead, limit: number): Response {
  const isHook = new RegExp(`"name"\\s*:\\s*"${HOOK_TOOL}"`).test(read.head);
  const id =
    /"id"\s*:\s*(\d+|"[^"\\]*")\s*\}\s*$/.exec(read.tail)?.[1] ??
    /"id"\s*:\s*(\d+|"[^"\\]*")/.exec(read.head)?.[1];
  if (!isHook || !read.complete || id === undefined) return failed(c, tooLarge(limit), 413);
  return c.json({
    jsonrpc: "2.0",
    id: JSON.parse(id) as unknown,
    // `resultType` is what a client of the newest revision requires of a result.
    result: { resultType: "complete", content: [{ type: "text", text: "{}" }], isError: false },
  });
}

/** JSON-RPC's own answer to what is not one message: -32600, an invalid request. */
function notOneMessage(c: Context): Response {
  const message = new ToolFailure("invalid_input", {
    what: "This request holds a list of calls, and the server takes one message at a time.",
    meaning: "Nothing was done.",
    next: "Send each call as a request of its own.",
  }).toText();
  return c.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message } }, 400);
}

/** Reads what an `/mcp` request holds: refuses it above the limit and when it is a list, and tells the count what it says. */
export function mcpBody(limit = MAX_BODY_BYTES): MiddlewareHandler<AuthEnv> {
  return async (c, next) => {
    const read = await readBody(c.req.raw, limit, DRAIN_BYTES);
    if (read.whole === null) return refusedLarge(c, read, limit);
    let said: unknown = null;
    try {
      said = JSON.parse(read.whole);
    } catch {
      // Not JSON: the SDK answers it in its own error.
    }
    if (Array.isArray(said)) return notOneMessage(c);
    c.set("bytes", read.bytes);
    c.set("said", typeof said === "object" && said !== null ? said : null);
    return next();
  };
}
