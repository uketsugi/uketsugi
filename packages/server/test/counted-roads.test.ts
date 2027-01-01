/**
 * What each request costs is a statement made once, here, for every route the server has: a route
 * added without a line fails this, so that no road is priced as nothing for want of anyone saying.
 */
import { readFileSync } from "node:fs";
import type * as HonoModule from "hono";
import { expect, test, vi } from "vitest";
import { roadOf } from "../src/counted.ts";
import { composeServer, openLocalPorts } from "../src/index.ts";

const made: { routes: { method: string; path: string }[] }[] = [];
vi.mock("hono", async (importOriginal) => {
  const original = await importOriginal<typeof HonoModule>();
  const Recorded = new Proxy(original.Hono, {
    construct(target, args: ConstructorParameters<typeof original.Hono>) {
      const app = new target(...args);
      made.push(app);
      return app;
    },
  });
  return { ...original, Hono: Recorded };
});

/** The road of every route that is not one plain request: the rest are listed in `ONE_REQUEST`. */
const PRICED: Record<string, string> = {
  "GET /api/export": "export",
  "GET /api/export/mine": "export",
  "GET /api/left-teams": "export",
  "POST /api/hooks/claude-code": "hook",
  "ALL /mcp": "mcp",
};

/**
 * Every other route: one request, whatever it asks of a few rows. The operator's, which only a server run with an operator has (`backup`,
 * `model-check`, `people`, `sign-in-codes`, `token/*`) are signed by the host's own key and are no
 * person's; the open ones (`healthz`, `sign-in`, `capabilities`, `register`) have no person to count.
 */
const ONE_REQUEST: Record<string, true> = {
  "ALL /*": true,
  "ALL /api/*": true,
  "ALL /register": true,
  "DELETE /api/account": true,
  "DELETE /api/notes": true,
  "DELETE /api/projects": true,
  "DELETE /api/session": true,
  "DELETE /api/sessions/:id/note": true,
  "GET /api/account/contents": true,
  "GET /api/activity": true,
  "GET /api/backup": true,
  "GET /api/capabilities": true,
  "GET /api/connect": true,
  "GET /api/facts": true,
  "GET /api/facts/:id": true,
  "GET /api/facts/showable": true,
  "GET /api/groups": true,
  "GET /api/messages": true,
  "GET /api/host-proof": true,
  "GET /api/notes": true,
  "GET /api/people": true,
  "GET /api/projects": true,
  "GET /api/reading": true,
  "GET /api/projects/contents": true,
  "GET /api/rulings": true,
  "GET /api/session": true,
  "GET /api/tasks": true,
  "GET /api/tasks/:id": true,
  "GET /api/wishes": true,
  "GET /healthz": true,
  "GET /sign-in": true,
  "POST /api/administrator": true,
  "POST /api/facts/:id/confirm": true,
  "POST /api/facts/:id/correct": true,
  "POST /api/facts/:id/redact": true,
  "POST /api/facts/:id/show": true,
  "POST /api/facts/show": true,
  "POST /api/facts/:id/take-back": true,
  "POST /api/facts/:id/wish": true,
  "POST /api/groups": true,
  "POST /api/left-teams/forget": true,
  "POST /api/groups/:name/leave": true,
  "POST /api/groups/:name/members": true,
  "POST /api/groups/:name/members/:person/remove": true,
  "POST /api/join-links": true,
  "POST /api/model-check": true,
  "POST /api/name": true,
  "POST /api/reading": true,
  "POST /api/people": true,
  "POST /api/people/:id/remove": true,
  "POST /api/projects": true,
  "POST /api/projects/choice": true,
  "POST /api/projects/join": true,
  "POST /api/rulings/:id/revert": true,
  "POST /api/sign-in-codes": true,
  "POST /api/tasks/:id/close": true,
  "POST /api/team/join": true,
  "POST /api/team/join/look": true,
  "POST /api/team/leave": true,
  "POST /api/token/rotate": true,
  "POST /api/tokens/:id/revoke": true,
  "POST /sign-in": true,
};

test("every route of the server has its road stated", async () => {
  const local = await openLocalPorts({});
  const server = composeServer({
    ports: local.ports,
    edition: {
      name: "every-route",
      refusals: undefined as never,
      joinLink: (secret) => secret,
      personalData: { backups: "none" },
    },
  });
  try {
    const root = made.find((app) => app.routes.some((route) => route.path === "/mcp"));
    const routes = [...new Set((root?.routes ?? []).map((r) => `${r.method} ${r.path}`))].sort();
    const unstated = routes.filter((key) => !(key in PRICED) && !(key in ONE_REQUEST));
    expect(unstated, "a route to add to ONE_REQUEST, or to PRICED with its road").toEqual([]);
    for (const [key, road] of Object.entries(PRICED)) {
      expect(roadOf(key.split(" ")[1] ?? ""), key).toBe(road);
    }
    for (const key of Object.keys(ONE_REQUEST)) {
      expect(roadOf(key.split(" ")[1] ?? ""), key).toBe("api");
    }
  } finally {
    await server.close();
    await local.close();
  }
});

test("the routes stated here are the contract's table, one for one", () => {
  const table = readFileSync(new URL("../../contracts/src/api.ts", import.meta.url), "utf8");
  // The editions' own routes (`features.usage`, `features.billing`) are not the open server's.
  const editions = (path: string) => path === "/api/usage" || path.startsWith("/api/billing");
  const rows = [...table.matchAll(/^ \* \| (GET|POST|DELETE)\s+\| `([^`?]+)/gm)]
    .filter((row) => !editions(row[2] ?? ""))
    .map((row) => `${row[1]} ${row[2]}`)
    .sort();
  const stated = [...Object.keys(PRICED), ...Object.keys(ONE_REQUEST)]
    .filter((key) => !key.startsWith("ALL ") && key !== "GET /healthz")
    .sort();
  expect(stated).toEqual(rows);
});
