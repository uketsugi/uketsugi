/**
 * A change made from a page whose session has ended (a server that was restarted forgets every
 * browser's sign-in) is answered as a signed-out request is, so that the page says what ended and
 * what to do; only a request that carries a token is told that a token is not enough.
 */
import { API_CSRF_HEADER, API_ERROR_STATUS } from "@uketsugi/contracts";
import { closedAfterEach } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import { ownerServer } from "./support/signed-in.ts";

const closing = closedAfterEach();

test("a change from a browser whose session ended is a signed-out answer, not the word that a token is not enough", async () => {
  const { ask } = await ownerServer(closing, "ukt_held");
  const change = (headers: Record<string, string>) =>
    ask("/api/name", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ name: "ann" }),
    });

  const stale = await change({ cookie: "ukt_session_gone=nothing", [API_CSRF_HEADER]: "old" });
  const bare = await change({});
  const byToken = await change({ authorization: "Bearer ukt_held" });

  expect(stale.status).toBe(API_ERROR_STATUS.unauthorized);
  expect(await stale.text()).toContain("Nobody is signed in");
  expect(bare.status).toBe(API_ERROR_STATUS.unauthorized);
  expect(byToken.status).toBe(API_ERROR_STATUS.forbidden);
  expect(await byToken.text()).toContain("a token is not enough");
});

test("the session says who is signed in by the principal's own id, which a page tells one person from another by", async () => {
  const { ask, cookie, owner } = await ownerServer(closing, "ukt_held");

  const session = (await (await ask("/api/session", { headers: { cookie } })).json()) as {
    id: string;
  };

  expect(session.id).toBe(owner.principalId);
});
