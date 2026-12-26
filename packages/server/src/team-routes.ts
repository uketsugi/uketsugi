/**
 * Where people sign in through a provider, the routes of a person's team: the link that brings
 * someone in, and the two ways a person changes team, each taking their memory with them. The
 * browser that presses goes on in the new organization with a session of its own: the value the
 * old one held, which any other tab of the browser still sends, opens nothing.
 */
import type { JoinLink, JoinRequest, JoinResult } from "@uketsugi/contracts";
import {
  joinTeam,
  leaveTeam,
  lookAtInvitation,
  makeInvitation,
  type AppPorts,
  type JoinTerms,
} from "@uketsugi/core";
import type { Hono, MiddlewareHandler } from "hono";
import type { AuthEnv, SignIn } from "./auth.ts";
import { holding } from "./counted.ts";
import type { Metering } from "./metering.ts";
import { body, onRequest } from "./request.ts";

export function teamRoutes(
  api: Hono<AuthEnv>,
  deps: {
    ports: AppPorts;
    signIn: SignIn;
    joinLink: (secret: string) => string;
    joining?: JoinTerms | undefined;
    /** The edition's count, asked before an invitation is made. */
    metering?: Metering | undefined;
  },
  inPerson: MiddlewareHandler<AuthEnv>,
): void {
  const { ports, signIn, joinLink, joining, metering } = deps;
  api.post(
    "/join-links",
    inPerson,
    holding(metering, "invitation"),
    body("JoinLinkRequest"),
    async (c) => {
      const { secret, ...made } = await makeInvitation(
        ports,
        c.get("caller"),
        c.req.valid("json"),
        joining,
      );
      return c.json({ link: joinLink(secret), ...made } satisfies JoinLink, 201);
    },
  );
  api.post("/team/leave", inPerson, async (c) => {
    const now = await leaveTeam(ports, c.get("caller"));
    signIn.end(c);
    signIn.open(c, now);
    return c.body(null, 204);
  });
  // The Join page shows the invitation to the person who opened it, and their press joins them to
  // the team that page showed. Both go through the session's own check, as every change does.
  api.post(
    "/team/join/look",
    inPerson,
    body("JoinRequest"),
    onRequest("json", (caller, _id, said: JoinRequest) =>
      lookAtInvitation(ports, caller, said, joining),
    ),
  );
  api.post("/team/join", inPerson, body("JoinRequest"), async (c) => {
    const { caller, already } = await joinTeam(
      ports,
      c.get("caller"),
      await c.req.json<JoinRequest>(),
      joining,
    );
    signIn.end(c);
    signIn.open(c, caller);
    const result: JoinResult = { already };
    return c.json(result);
  });
}
