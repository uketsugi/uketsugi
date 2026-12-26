/**
 * The seam an edition that sells plans uses: its routes under `/api/billing`, open only to a
 * person's browser session and never to an agent's token, and the capability descriptor saying
 * whether it has them. The open edition has none, and the path is not found there.
 */
import {
  API_CSRF_HEADER,
  type CapabilityDescriptor,
  type DashboardSession,
} from "@uketsugi/contracts";
import { acceptToken } from "@uketsugi/core";
import { Hono } from "hono";
import { afterEach, describe, expect, test } from "vitest";
import { composeServer, openLocalPorts, type AuthEnv, type Edition } from "../src/index.ts";
import { HARNESS_REFUSALS } from "../src/errors.ts";

const TOKEN = "ukt_test_token_for_billing";
const closing: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close();
});

async function opened(selling: boolean) {
  const local = await openLocalPorts({ requireToken: true });
  closing.push(() => local.close());
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  const edition: Edition = {
    name: "hosted",
    refusals: HARNESS_REFUSALS,
    routes: (host) =>
      new Hono().get("/auth/in", (c) => {
        host.openSession(c, local.owner);
        return c.text("in");
      }),
    ...(selling
      ? {
          billing: ({ inPerson }) =>
            new Hono<AuthEnv>().get("/", inPerson, (c) =>
              c.json({ person: c.get("caller").principalId }),
            ),
        }
      : {}),
  };
  const server = composeServer({ ports: local.ports, edition });
  closing.push(() => server.close());
  const ask = (path: string, init: RequestInit = {}) =>
    server.fetch(
      new Request(`http://127.0.0.1${path}`, {
        ...init,
        headers: { host: "127.0.0.1", origin: "http://127.0.0.1", ...init.headers },
      }),
    );
  const cookie = (await ask("/auth/in")).headers.getSetCookie()[0]?.split(";")[0] ?? "";
  const { csrf } = (await (
    await ask("/api/session", { headers: { cookie } })
  ).json()) as DashboardSession;
  return { ask, cookie, csrf, owner: local.owner };
}

describe("an edition's billing routes", () => {
  test("the descriptor says whether plans are sold, and the routes exist only where they are", async () => {
    const selling = await opened(true);
    const said = (await (await selling.ask("/api/capabilities")).json()) as CapabilityDescriptor;
    expect(said.features.billing).toBe(true);
    const none = await opened(false);
    const open = (await (await none.ask("/api/capabilities")).json()) as CapabilityDescriptor;
    expect(open.features.billing).toBe(false);
    expect((await none.ask("/api/billing", { headers: { cookie: none.cookie } })).status).toBe(404);
  });

  test("a person's session reaches them as that person; an agent's token, and nobody, do not", async () => {
    const { ask, cookie, owner } = await opened(true);
    const seen = await ask("/api/billing", { headers: { cookie } });
    expect(seen.status).toBe(200);
    expect(await seen.json()).toEqual({ person: owner.principalId });
    const byToken = await ask("/api/billing", { headers: { authorization: `Bearer ${TOKEN}` } });
    expect(byToken.status).toBe(403);
    expect((await ask("/api/billing")).status).toBeGreaterThanOrEqual(401);
  });

  test("a change must carry the session's CSRF value", async () => {
    const { ask, cookie, csrf } = await opened(true);
    const post = (headers: Record<string, string>) =>
      ask("/api/billing", { method: "POST", headers: { cookie, ...headers } });
    expect((await post({})).status).toBe(403);
    // Reaches the route table: no POST route is mounted there, so a valid change is not found.
    expect((await post({ [API_CSRF_HEADER]: csrf })).status).toBe(404);
  });
});
