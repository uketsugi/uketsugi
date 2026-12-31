/**
 * A page says with every request whose page it is; the server refuses a request whose sign-in is
 * another person's before it does or tells anything, in a way a page tells from every other refusal.
 */
import { API_PERSON_HEADER } from "@uketsugi/contracts";
import { acceptToken, makeInvitation } from "@uketsugi/core";
import { closedAfterEach, joinedBy } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import { openLocalPorts } from "../src/index.ts";
import { signedInServer } from "./support/signed-in.ts";

const closing = closedAfterEach();

async function twoPeople() {
  const local = await openLocalPorts({ requireToken: true });
  closing.push(() => local.close());
  await acceptToken(local.ports, local.owner, "ukt_held", "test");
  const { secret } = await makeInvitation(local.ports, local.owner, { name: "ann" });
  const bob = await joinedBy(local.ports, secret, { displayName: "bob", subject: "test:bob" });
  const { server, browser } = signedInServer(
    local.ports,
    new Map([
      ["ann", local.owner],
      ["bob", bob],
    ]),
    closing,
  );
  return {
    server,
    browser,
    annId: local.owner.principalId,
    bobId: bob.principalId,
  };
}

test("every road a signed-in page reads or changes by refuses a request that is for another person, and serves the same person or none", async () => {
  const { server, browser, annId, bobId } = await twoPeople();
  /** Ann signed in afresh for each road, so that one that ends the session does not end the walk. */
  const asAnn = async (method: string, path: string, page?: string) => {
    const ann = await browser("ann");
    return server.fetch(
      new Request(`http://127.0.0.1${path}`, {
        method,
        headers: {
          host: "127.0.0.1",
          origin: "http://127.0.0.1",
          cookie: ann.cookie,
          "content-type": "application/json",
          "x-uketsugi-csrf": ann.csrf,
          ...(page === undefined ? {} : { [API_PERSON_HEADER]: page }),
        },
        ...(method === "GET" || method === "DELETE" ? {} : { body: "{}" }),
      }),
    );
  };
  const roads = server.routes
    .filter((route) => route.path.startsWith("/api/") && route.method !== "ALL")
    .map((route) => ({ method: route.method, path: route.path.replace(/:\w+/g, "x") }));

  const walked: string[] = [];
  for (const { method, path } of roads) {
    // A road the cookie signs in on answers a request with the cookie otherwise than one without.
    const plain = await asAnn(method, path);
    const nobody = await server.fetch(
      new Request(`http://127.0.0.1${path}`, {
        method,
        headers: { host: "127.0.0.1", origin: "http://127.0.0.1" },
      }),
    );
    if (plain.status === nobody.status) continue;
    walked.push(`${method} ${path}`);
    const wrong = await asAnn(method, path, bobId);
    const body = (await wrong.json()) as {
      error: { details?: { other_person?: boolean; name?: string } };
    };
    expect(wrong.status, `${method} ${path}`).toBe(409);
    expect(body.error.details, `${method} ${path}`).toEqual({ other_person: true, name: "ann" });
    // The same person, as the page says it, goes on as without the header.
    expect((await asAnn(method, path, annId)).status, `${method} ${path}`).toBe(plain.status);
  }
  expect(walked).toEqual(
    expect.arrayContaining(["GET /api/facts", "GET /api/tasks", "POST /api/name"]),
  );
  expect(bobId).not.toBe(annId);
});
