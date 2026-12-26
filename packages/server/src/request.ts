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

/**
 * One use case for the person the request is signed in as, given the id its path names and what
 * the request sent (its JSON body or its query, already checked against its schema).
 */
export const onRequest =
  <S, R>(
    from: "json" | "query" | null,
    use: (caller: Caller, id: string, sent: S) => Promise<R>,
    status: 200 | 201 = 200,
  ) =>
  async (c: Context<AuthEnv>): Promise<Response> => {
    const sent: unknown =
      from === null ? undefined : from === "json" ? await c.req.json() : c.req.query();
    return c.json(await use(c.get("caller"), c.req.param("id") ?? "", sent as S), status);
  };

/** The same for a use case that needs nothing but the record the path names. */
export const onRecord = <R>(use: (caller: Caller, id: string) => Promise<R>) =>
  onRequest(null, (caller, id) => use(caller, id));
