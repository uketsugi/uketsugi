/** The routes of the dashboard's session, and the capability descriptor: they sign a request in by their own means, nobody or the cookie alone. */
import type { DashboardSession } from "@uketsugi/contracts";
import { UNNAMED } from "@uketsugi/core";
import type { Hono } from "hono";
import type { ApiDeps } from "./api.ts";
import { capabilityDescriptor } from "./connect.ts";
import { failed, unauthorized } from "./errors.ts";
import type { AuthEnv } from "./auth.ts";

/** The routes that sign a request in by their own means: nobody, or the cookie alone. */
export function signInRoutes(api: Hono<AuthEnv>, deps: ApiDeps): void {
  const { app, ports, signIn, edition } = deps;
  api.get("/capabilities", async (c) => c.json(await capabilityDescriptor(edition, app, ports)));
  api.get("/session", signIn.cookieAuth, (c) => {
    const login = signIn.loginOf(c);
    if (login === null) return failed(c, unauthorized());
    const { displayName, principalId } = c.get("caller");
    const session: DashboardSession = {
      id: principalId,
      person: displayName === UNNAMED ? null : displayName,
      csrf: login.csrf,
      expires_at: login.expiresAt.toISOString(),
    };
    return c.json(session);
  });
  api.delete("/session", signIn.cookieAuth, (c) => {
    signIn.end(c);
    return c.body(null, 204);
  });
}
