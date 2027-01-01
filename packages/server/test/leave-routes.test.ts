/**
 * Leaving a team over the dashboard's API: only where people sign in through a provider, the
 * browser that pressed it goes on in the organization of its own with a session of its own, the
 * session it had opens nothing, and a browser that did not press it must sign in again.
 */
import { API_CSRF_HEADER, type DashboardSession } from "@uketsugi/contracts";
import { makeInvitation, type Caller } from "@uketsugi/core";
import { closedAfterEach, cookieOf, joinedBy } from "@uketsugi/testkit";
import { describe, expect, test } from "vitest";
import { openLocalPorts } from "../src/index.ts";
import { signedInServer } from "./support/signed-in.ts";

const closing = closedAfterEach();

async function opened(hosted: boolean) {
  const local = await openLocalPorts({ requireToken: true });
  closing.push(() => local.close());
  const { secret } = await makeInvitation(local.ports, local.owner, { name: "ann" });
  const bob = await joinedBy(local.ports, secret, {
    displayName: "bob",
    subject: "https://idp.example#bob",
  });
  const people = new Map<string, Caller>([
    ["ann", local.owner],
    ["bob", bob],
  ]);
  const { ask, browser } = signedInServer(
    local.ports,
    people,
    closing,
    hosted ? { joinLink: (code: string) => `https://example.test/join/${code}` } : {},
  );
  const leave = (b: { cookie: string; csrf: string }) =>
    ask("/api/team/leave", {
      method: "POST",
      headers: { cookie: b.cookie, [API_CSRF_HEADER]: b.csrf },
    });
  return { ask, browser, leave, local, bob };
}

describe("POST /api/team/leave", () => {
  test("is a route of the server where people sign in through a provider and of no other", async () => {
    const plain = await opened(false);
    const b = await plain.browser("bob");
    expect((await plain.leave(b)).status).toBe(404);
  });

  test("moves the person, and the browser that pressed it goes on there with a new session; the old value opens nothing", async () => {
    const s = await opened(true);
    const pressed = await s.browser("bob");
    const other = await s.browser("bob");
    const response = await s.leave(pressed);
    expect(response.status).toBe(204);
    // The old value is cleared and the new one set, in that order: a browser keeps the last.
    const fresh = cookieOf(response, -1);
    expect(fresh).toMatch(/^ukt_session_/);
    expect(fresh).not.toBe(pressed.cookie);

    const now = await s.ask("/api/session", { headers: { cookie: fresh } });
    expect(now.status).toBe(200);
    const session = (await now.json()) as DashboardSession;
    expect(session.csrf).not.toBe(pressed.csrf);
    // Where it goes on is an organization of the person's own: they are its administrator.
    const groups = await s.ask("/api/groups", { headers: { cookie: fresh } });
    expect(groups.status).toBe(200);
    expect(((await groups.json()) as { people: unknown[] }).people).toHaveLength(1);

    // The value the pressed browser held, which another of its tabs still sends, opens nothing.
    const stale = await s.ask("/api/groups", { headers: { cookie: pressed.cookie } });
    expect(stale.status).toBe(401);
    // And a browser that did not press it has to sign in again.
    const elsewhere = await s.ask("/api/groups", { headers: { cookie: other.cookie } });
    expect(elsewhere.status).toBe(401);
  });

  test("a change that carries the session's value but names no page it was made from is refused", async () => {
    const s = await opened(true);
    const b = await s.browser("bob");
    const out = (origin: string) =>
      s.ask("/api/session", {
        method: "DELETE",
        headers: { cookie: b.cookie, [API_CSRF_HEADER]: b.csrf, origin },
      });
    expect((await out("")).status).toBe(403);
    expect((await out("http://127.0.0.1")).status).toBe(204);
  });

  test("is refused to the administrator, who must hand the team over first, and changes nothing", async () => {
    const s = await opened(true);
    const ann = await s.browser("ann");
    const response = await s.leave(ann);
    expect(response.status).toBe(403);
    expect((await s.ask("/api/groups", { headers: { cookie: ann.cookie } })).status).toBe(200);
  });

  test("a second press, from a browser that held the old session, changes nothing", async () => {
    const s = await opened(true);
    const first = await s.browser("bob");
    const second = await s.browser("bob");
    expect((await s.leave(first)).status).toBe(204);
    expect((await s.leave(second)).status).toBe(401);
  });
});

describe("the page of what a person wrote in a team they left", () => {
  test("is a route of the server where people sign in through a provider and of no other", async () => {
    const plain = await opened(false);
    const b = await plain.browser("bob");
    expect((await plain.ask("/api/left-teams", { headers: { cookie: b.cookie } })).status).toBe(
      404,
    );
  });

  test("is read and deleted from by the browser that signed in as the person, and by no token or stranger", async () => {
    const s = await opened(true);
    const b = await s.browser("bob");
    const fresh = cookieOf(await s.leave(b), -1);
    const csrf = (
      (await (
        await s.ask("/api/session", { headers: { cookie: fresh } })
      ).json()) as DashboardSession
    ).csrf;
    const page = await s.ask("/api/left-teams", { headers: { cookie: fresh } });
    expect(page.status).toBe(200);
    // Bob shared nothing there: the page says so, and names no team and no colleague.
    expect(await page.json()).toEqual({ teams: [] });
    expect((await s.ask("/api/left-teams", { headers: {} })).status).toBe(401);
    const forget = (headers: Record<string, string>) =>
      s.ask("/api/left-teams/forget", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ team: "nobody", project: "github.com/acme/x" }),
      });
    expect((await forget({ cookie: fresh, [API_CSRF_HEADER]: csrf })).status).toBe(404);
    expect((await forget({})).status).toBe(401);
  });
});
