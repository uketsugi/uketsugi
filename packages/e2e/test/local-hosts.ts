/**
 * Test support: the whole server as `ukt serve` runs it, on each engine, and a browser signed in
 * to its dashboard. The embedded engine always runs; PostgreSQL runs when a server is given (see
 * testkit's `postgres.ts`), on a database of the test's own.
 */
import type { SignInCode } from "@uketsugi/contracts";
import { startLocalServer, type LocalServer } from "@uketsugi/server";
import { browserOn, createTestDatabase, TEST_POSTGRES_URL } from "@uketsugi/testkit";
import { describe } from "vitest";

export interface Host {
  readonly server: LocalServer;
  /** Whether this host's store can be copied while it serves. */
  readonly snapshots: boolean;
  close(): Promise<void>;
}

/** The secret of every host these tests start: what administering one takes. */
export const HOST_KEY = "ukh_test_secret_of_the_host";

/** Opens a host whose own person's harness sends `token`. */
type Open = (token: string) => Promise<Host>;

const embedded: Open = async (token) => {
  const server = await startLocalServer({ port: 0, token, hostKey: HOST_KEY, embedder: null });
  return { server, snapshots: true, close: () => server.close() };
};

const onPostgres: Open = async (token) => {
  const database = await createTestDatabase();
  const server = await startLocalServer({
    databaseUrl: database.url,
    port: 0,
    token,
    hostKey: HOST_KEY,
  });
  return {
    server,
    snapshots: false,
    async close() {
      await server.close();
      await database.drop();
    },
  };
};

/** Runs the cases on each engine, each on a server of its own. */
export function describeOnEachEngine(title: string, cases: (open: Open) => void): void {
  describe(`${title}, on the embedded engine`, () => cases(embedded));
  describe.runIf(TEST_POSTGRES_URL !== "")(`${title}, on PostgreSQL`, () => cases(onPostgres));
}

const JSON_BODY = { "content-type": "application/json" };

/** A request to a host as whoever runs it: with the host's own secret, as its `ukt` sends it. */
export const asHost =
  (url: string) =>
  (path: string, init: RequestInit = {}): Promise<Response> =>
    fetch(`${url}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${HOST_KEY}`, ...JSON_BODY },
    });

/** A browser that `signedIn` signed in to the dashboard at `url`, and the one thing a test of the host asks of it besides what any browser does. */
async function browserWith(url: string, signedIn: Response) {
  const browser = await browserOn((path, init) => fetch(`${url}${path}`, init), signedIn, url);
  const choose = (project: string, treatment: string) =>
    browser.post("/api/projects/choice", { project, treatment });
  return { ...browser, choose };
}

/** A browser signed in to the dashboard at `url` with a person's own dashboard key. */
export async function signIn(url: string, key: string) {
  const signedIn = await fetch(`${url}/sign-in`, {
    method: "POST",
    headers: JSON_BODY,
    body: JSON.stringify({ key }),
  });
  return browserWith(url, signedIn);
}

/** A fresh link that signs a browser in as whoever runs the host, asked for as `ukt ui` asks. */
export async function signInLinkOn(url: string): Promise<string> {
  const minted = await asHost(url)("/api/sign-in-codes", { method: "POST" });
  return ((await minted.json()) as SignInCode).url;
}

/** A browser signed in as whoever runs the host, by a one-time link. */
export async function signInOnHost(url: string) {
  const signedIn = await fetch(await signInLinkOn(url), { redirect: "manual" });
  return browserWith(url, signedIn);
}
