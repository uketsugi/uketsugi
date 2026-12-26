/**
 * Joining a team over the dashboard's API: only where people sign in through a provider, a press
 * that goes through the session's own check, the browser that pressed it goes on in the team with
 * a session of its own and every other browser must sign in again, the link a press names is the
 * one it joins, and nothing private of the person's is found by anyone in the team, by any route
 * or any tool.
 */
import {
  API_CSRF_HEADER,
  TOOLS,
  type DashboardSession,
  type GroupList,
  type JoinLook,
  type JoinResult,
} from "@uketsugi/contracts";
import { createApp, listFacts, makeInvitation, principalSeed, type Caller } from "@uketsugi/core";
import { joinedBy } from "@uketsugi/testkit";
import { Hono } from "hono";
import { afterEach, describe, expect, test } from "vitest";
import { apiRoutes } from "../src/api.ts";
import { createSignIn } from "../src/auth.ts";
import { HARNESS_REFUSALS } from "../src/errors.ts";
import { composeServer, openLocalPorts, type Edition } from "../src/index.ts";
import { createToolUses } from "../src/tool-uses.ts";

const closing: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close();
});

const MARKER = "DANSECRETMARKER";
const REPO = "github.com/dan/private-repo";
/** What each route that reads needs to be asked, so that it answers with what it holds and does not only refuse the question. */
const QUERY: Record<string, string> = {
  "/facts": `limit=100&project=${REPO}&q=${MARKER}`,
  "/tasks": `limit=100&project=${REPO}`,
  "/activity": "days=30",
  "/projects/contents": `project=${REPO}`,
  "/export/mine": "format=json",
  "/export": `project=${REPO}`,
};
const ASK = "is Dan's own";
const CLIENT = { name: "claude-code", version: null, conversationId: "join-routes-1" };

async function opened(hosted: boolean) {
  const local = await openLocalPorts({ requireToken: true });
  closing.push(() => local.close());
  const { ports } = local;
  const first = await makeInvitation(ports, local.owner, { name: "ann" });
  const bob = await joinedBy(ports, first.secret, {
    displayName: "bob",
    subject: "https://idp.example#bob",
  });
  const ann =
    (await ports.store.directory.callerOf(local.owner.orgId, local.owner.principalId)) ??
    local.owner;
  const secret = (await makeInvitation(ports, ann, {})).secret;
  const alone = (name: string) =>
    ports.store.directory.ensurePrincipal(
      principalSeed(ports.ids, { displayName: name, subject: () => `https://idp.example#${name}` }),
    );
  const dan = await alone("dan");
  const eve = await alone("eve");
  const app = createApp(ports, { onError: () => undefined });
  await app.callTool(
    dan,
    "publish_fact",
    { project: REPO, claim: `${MARKER} is Dan's own`, citations: "a.ts:1" },
    CLIENT,
  );
  const people = new Map<string, Caller>([
    ["ann", ann],
    ["bob", bob],
    ["dan", dan],
    ["eve", eve],
  ]);
  const edition: Edition = {
    name: "hosted",
    refusals: HARNESS_REFUSALS,
    ...(hosted ? { joinLink: (code: string) => `https://example.test/join/${code}` } : {}),
    routes: (host) =>
      new Hono().get("/auth/in/:who", (c) => {
        host.openSession(c, people.get(c.req.param("who")) as Caller);
        return c.text("in");
      }),
  };
  const server = composeServer({ ports, edition });
  closing.push(() => server.close());
  const ask = (path: string, init: RequestInit = {}) =>
    server.fetch(
      new Request(`http://127.0.0.1${path}`, {
        ...init,
        headers: { host: "127.0.0.1", origin: "http://127.0.0.1", ...init.headers },
      }),
    );
  const browser = async (who: string) => {
    const cookie = (await ask(`/auth/in/${who}`)).headers.getSetCookie()[0]?.split(";")[0] ?? "";
    const { csrf } = (await (
      await ask("/api/session", { headers: { cookie } })
    ).json()) as DashboardSession;
    return { cookie, csrf };
  };
  const post = (
    path: string,
    b: { cookie: string; csrf: string },
    body: unknown,
    headers: Record<string, string> = {},
  ) =>
    ask(path, {
      method: "POST",
      headers: {
        cookie: b.cookie,
        [API_CSRF_HEADER]: b.csrf,
        "content-type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    });
  const look = (b: { cookie: string; csrf: string }, invitation: string) =>
    post("/api/team/join/look", b, { invitation });
  const press = (b: { cookie: string; csrf: string }, invitation: string, name?: string) =>
    post("/api/team/join", b, { invitation, ...(name === undefined ? {} : { name }) });
  /** Whether the person is live in the team's organization. */
  const inTeam = async (who: string) =>
    (await ports.store.directory.callerOf(ann.orgId, (people.get(who) as Caller).principalId)) !==
    null;
  return { ask, browser, look, press, inTeam, local, people, secret, edition, app, alone, dan };
}

describe("POST /api/team/join", () => {
  test("is a route of the server where people sign in through a provider and of no other", async () => {
    const plain = await opened(false);
    const b = await plain.browser("dan");
    expect((await plain.look(b, plain.secret)).status).toBe(404);
    expect((await plain.press(b, plain.secret, "dan")).status).toBe(404);
  });

  test("shows the page's words and changes nothing; a press from another origin joins nobody", async () => {
    const s = await opened(true);
    expect(await s.inTeam("dan")).toBe(false);
    const b = await s.browser("dan");
    const shown = (await (await s.look(b, s.secret)).json()) as JoinLook;
    expect(shown).toMatchObject({ team: "ann", people: 2, your_name: "dan", refusal: null });
    const noSession = await s.ask("/api/team/join", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ invitation: s.secret, name: "dan" }),
    });
    expect([401, 403]).toContain(noSession.status);
    const other = await s.ask("/api/team/join", {
      method: "POST",
      headers: {
        cookie: b.cookie,
        origin: "https://evil.example",
        "content-type": "application/json",
        [API_CSRF_HEADER]: b.csrf,
      },
      body: JSON.stringify({ invitation: s.secret, name: "dan" }),
    });
    expect(other.status).toBeGreaterThanOrEqual(400);
    expect(await s.inTeam("dan")).toBe(false);
    // The link is still good: not looking, nor a refused press, used it.
    expect(((await (await s.look(b, s.secret)).json()) as JoinLook).refusal).toBeNull();
  });

  test("moves the person, and the browser that pressed it goes on in the team with a new session; every other value opens nothing", async () => {
    const s = await opened(true);
    const pressed = await s.browser("dan");
    const elsewhere = await s.browser("dan");
    const response = await s.press(pressed, s.secret, "dan");
    expect(response.status).toBe(200);
    expect((await response.json()) as JoinResult).toEqual({ already: false });
    const fresh = response.headers.getSetCookie().at(-1)?.split(";")[0] ?? "";
    expect(fresh).toMatch(/^ukt_session_/);
    expect(fresh).not.toBe(pressed.cookie);
    expect(await s.inTeam("dan")).toBe(true);
    const now = await s.ask("/api/groups", { headers: { cookie: fresh } });
    expect(now.status).toBe(200);
    const everyone = ((await now.json()) as GroupList).groups.find((g) => g.name === "everyone");
    expect(everyone?.members).toHaveLength(3);
    expect((await s.ask("/api/groups", { headers: { cookie: pressed.cookie } })).status).toBe(401);
    expect((await s.ask("/api/groups", { headers: { cookie: elsewhere.cookie } })).status).toBe(
      401,
    );
    // A second press of the same link is told they are in, not refused.
    const { csrf } = (await (
      await s.ask("/api/session", { headers: { cookie: fresh } })
    ).json()) as DashboardSession;
    const again = await s.press({ cookie: fresh, csrf }, s.secret, "dan");
    expect(again.status).toBe(200);
    expect((await again.json()) as JoinResult).toEqual({ already: true });
  });

  test("refuses a press and a look with no session value or a wrong one, in a person's words, and changes nothing", async () => {
    const s = await opened(true);
    const b = await s.browser("dan");
    for (const path of ["/api/team/join", "/api/team/join/look"]) {
      for (const header of [{}, { [API_CSRF_HEADER]: "not-the-sessions" }]) {
        const response = await s.ask(path, {
          method: "POST",
          headers: { cookie: b.cookie, "content-type": "application/json", ...header },
          body: JSON.stringify({ invitation: s.secret, name: "dan" }),
        });
        expect(response.status, path).toBe(403);
        const { error } = (await response.json()) as { error: { what: string; next: string } };
        expect(error.what).toBe("This page was opened for a sign-in that has changed since.");
        expect(error.next).toMatch(/open the link again/);
      }
    }
    expect(await s.inTeam("dan")).toBe(false);
    expect(((await (await s.look(b, s.secret)).json()) as JoinLook).refusal).toBeNull();
  });

  test("joins the team of the link the press names, whatever other links the browser has been shown", async () => {
    const s = await opened(true);
    const eve = s.people.get("eve") as Caller;
    const evesLink = (await makeInvitation(s.local.ports, eve, { name: "eve" })).secret;
    const b = await s.browser("dan");
    expect(((await (await s.look(b, evesLink)).json()) as JoinLook).team).toBe("eve");
    expect(((await (await s.look(b, s.secret)).json()) as JoinLook).team).toBe("ann");
    const r = await s.press(b, s.secret, "dan");
    if (r.status !== 200) throw new Error(await r.text());
    expect(await s.inTeam("dan")).toBe(true);
  });
});

describe("what the person had alone, once they have joined", () => {
  test("is found by no member through any route of /api or any tool", async () => {
    const s = await opened(true);
    const b = await s.browser("dan");
    expect((await s.press(b, s.secret, "dan")).status).toBe(200);
    // The ids of what is Dan's, to hand to every route that names one.
    const dan = (await s.local.ports.store.directory.callerOf(
      s.local.owner.orgId,
      (s.people.get("dan") as Caller).principalId,
    )) as Caller;
    const mine = await s.app.callTool(dan, "search_facts", { project: REPO, query: ASK }, CLIENT);
    expect(JSON.stringify(mine)).toContain(MARKER);
    const found = await listFacts(s.local.ports, dan, { limit: 10 });
    const ids = found.facts.map((fact) => fact.id);
    expect(ids).toHaveLength(1);
    const routes = apiRoutes({
      app: s.app,
      ports: s.local.ports,
      edition: s.edition,
      signIn: createSignIn(s.local.ports, s.app),
      onError: () => undefined,
      toolUses: createToolUses(s.local.ports),
      plugins: null,
      alone: () => false,
    }).routes.filter((route) => route.method !== "ALL" && !route.path.includes("*"));
    expect(routes.length).toBeGreaterThan(30);
    // Routes about who is in the team, or about the session itself, are not about memory and would act for real.
    const ofPeople = /\/(people|administrator|groups\/:id\/members|team\/|session)/;
    for (const who of ["ann", "bob"]) {
      const member = await s.browser(who);
      for (const route of routes) {
        if (ofPeople.test(route.path)) continue;
        const named = route.path.replace(/:\w+/g, ids[0] ?? "x");
        const asked = route.method === "GET" && QUERY[route.path] ? `?${QUERY[route.path]}` : "";
        const path = `/api${named}${asked}`;
        const response = await s.ask(path, {
          method: route.method,
          headers: {
            cookie: member.cookie,
            [API_CSRF_HEADER]: member.csrf,
            "content-type": "application/json",
          },
          ...(route.method === "GET" ? {} : { body: "{}" }),
        });
        // A page that reads is asked right and answers: with nothing of Dan's, not with a refusal of the question.
        if (route.method === "GET") expect([200, 404], `${who} ${path}`).toContain(response.status);
        expect(await response.text(), `${who} ${route.method} ${path}`).not.toContain(MARKER);
      }
      for (const tool of TOOLS) {
        const args = { project: REPO, query: ASK, claim: "A probe", citations: "a.ts:1" };
        const person = s.people.get(who) as Caller;
        const result = await s.app.callTool(person, tool.name, args, CLIENT);
        expect(JSON.stringify(result), `${who} ${tool.name}`).not.toContain(MARKER);
      }
    }
  });
});
