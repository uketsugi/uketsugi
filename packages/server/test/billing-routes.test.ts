/**
 * The seam an edition that sells plans uses: its routes under `/api/billing`, open only to a
 * person's browser session and never to an agent's token, and the capability descriptor saying
 * whether it has them. The open edition has none, and the path is not found there.
 */
import { API_CSRF_HEADER, type CapabilityDescriptor } from "@uketsugi/contracts";
import { Hono } from "hono";
import { closedAfterEach } from "@uketsugi/testkit";
import { describe, expect, test } from "vitest";
import { type AuthEnv, type Edition } from "../src/index.ts";
import { ownerServer } from "./support/signed-in.ts";

const TOKEN = "ukt_test_token_for_billing";
const closing = closedAfterEach();

function opened(selling: boolean) {
  const billing: Edition["billing"] = ({ inPerson }) =>
    new Hono<AuthEnv>().get("/", inPerson, (c) => c.json({ person: c.get("caller").principalId }));
  return ownerServer(closing, TOKEN, selling ? { billing } : {});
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
