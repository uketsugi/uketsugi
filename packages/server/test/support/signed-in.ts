/** Test support: a server of the hosted kind with people who can be signed in to its dashboard, one line to start. */
import { acceptToken, type AppPorts, type Caller } from "@uketsugi/core";
import { browserOn } from "@uketsugi/testkit";
import { Hono } from "hono";
import { HARNESS_REFUSALS } from "../../src/errors.ts";
import { composeServer, openLocalPorts, type Edition } from "../../src/index.ts";

/**
 * A server on `ports` whose edition signs a browser in as any of `people` (at `/auth/in/<name>`),
 * with what else the test's edition has. `closing` is the test's list of what to close after it.
 */
export function signedInServer(
  ports: AppPorts,
  people: ReadonlyMap<string, Caller>,
  closing: (() => Promise<void>)[],
  edition: Omit<Edition, "name" | "refusals" | "routes"> = {},
) {
  const composed: Edition = {
    name: "hosted",
    refusals: HARNESS_REFUSALS,
    ...edition,
    routes: (host) =>
      new Hono().get("/auth/in/:who", (c) => {
        host.openSession(c, people.get(c.req.param("who")) as Caller);
        return c.text("in");
      }),
  };
  const server = composeServer({ ports, edition: composed });
  closing.push(() => server.close());
  const ask = (path: string, init: RequestInit = {}) =>
    server.fetch(
      new Request(`http://127.0.0.1${path}`, {
        ...init,
        headers: { host: "127.0.0.1", origin: "http://127.0.0.1", ...init.headers },
      }),
    );
  /** A browser that signed in as `who`. */
  const browser = async (who: string) => browserOn(ask, await ask(`/auth/in/${who}`));
  return { server, edition: composed, ask, browser };
}

/**
 * The usual start of a route test: local ports that want a token (`token` is accepted for the
 * owner), a server on them with `edition`, and the owner's browser signed in to it.
 */
export async function ownerServer(
  closing: (() => Promise<void>)[],
  token: string,
  edition: Omit<Edition, "name" | "refusals" | "routes"> = {},
) {
  const local = await openLocalPorts({ requireToken: true });
  closing.push(() => local.close());
  await acceptToken(local.ports, local.owner, token, "test");
  const { ask, browser } = signedInServer(
    local.ports,
    new Map([["owner", local.owner]]),
    closing,
    edition,
  );
  const { cookie, csrf } = await browser("owner");
  return { ask, cookie, csrf, local, owner: local.owner };
}
