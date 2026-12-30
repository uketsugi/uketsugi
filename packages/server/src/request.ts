import type { Caller } from "@uketsugi/core";
import { validateRequest } from "@uketsugi/core";
import type { ApiRequests } from "@uketsugi/contracts";
import type { Context } from "hono";
import { validator } from "hono/validator";
import type { AuthEnv } from "./auth.ts";

/** Checks a request's query against its schema in the contract; a mismatch is a failure in the one shape. */
export function query<N extends keyof ApiRequests>(name: N) {
  return validator("query", (sent) => validateRequest(name, "query", sent));
}

/** The same for a JSON body. */
export function body<N extends keyof ApiRequests>(name: N) {
  return validator("json", (sent) => validateRequest(name, "body", sent));
}

/** The first thing the path names, whatever the route calls it (`:id`, `:name`): the record a use case is about. */
const named = (c: Context): string => Object.values(c.req.param())[0] ?? "";

/**
 * One use case for the person the request is signed in as, given the id its path names and what
 * the request sent: its JSON body (`onBody`) or its query (`onQuery`), checked against the schema
 * `name` in the contract, with the checked value handed over, so the use case's own type is the
 * schema's. Mounted as the check and the handler together (`...onBody(...)`).
 */
const checked =
  (from: "json" | "query") =>
  <N extends keyof ApiRequests, R>(
    name: N,
    use: (caller: Caller, id: string, sent: ApiRequests[N]) => Promise<R>,
    status: 200 | 201 = 200,
  ) =>
    [
      from === "json" ? body(name) : query(name),
      async (c: Context<AuthEnv>): Promise<Response> => {
        const sent = (c.req.valid as (part: string) => unknown)(from) as ApiRequests[N];
        return c.json(await use(c.get("caller"), named(c), sent), status);
      },
    ] as const;

export const onBody = checked("json");
export const onQuery = checked("query");

/** The same for a use case that needs nothing but the record the path names. */
export const onRecord =
  <R>(use: (caller: Caller, id: string) => Promise<R>) =>
  async (c: Context<AuthEnv>): Promise<Response> =>
    c.json(await use(c.get("caller"), named(c)));
