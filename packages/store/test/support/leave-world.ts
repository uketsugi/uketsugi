/**
 * A store of the test's own, embedded or on a server, with a way to ask the database a question
 * the store has no verb for, and an organization of three whose people sign in through a
 * provider: Ann made it and runs it, Bob and Cy came with her invitations.
 */
import {
  createApp,
  type App,
  createTokenIdentity,
  makeInvitation,
  principalSeed,
  type Caller,
  type CorePorts,
  type Store,
} from "@uketsugi/core";
import {
  createTestDatabase,
  FakeClock,
  FakeEmbedder,
  FakeIdGen,
  joinedBy,
  onTestServer,
  TEST_POSTGRES_URL,
  toolCaller,
  type ToolCaller,
} from "@uketsugi/testkit";
import { sql } from "kysely";
import { afterAll, beforeAll, describe } from "vitest";
import { startEngine } from "../../src/embedded.ts";
import { createStore } from "../../src/store.ts";
import { migrate } from "../../src/migrations.ts";
import { openServerStore } from "../../src/server-postgres.ts";

export type Row = Record<string, unknown>;

export interface Host {
  readonly store: Store;
  /** The rows a statement answers, with the names of its columns as written (no capitals). */
  readonly rows: (statement: string) => Promise<Row[]>;
  readonly database: string | null;
  close(): Promise<void>;
}

export async function embeddedHost(): Promise<Host> {
  const engine = await startEngine();
  await migrate(engine.db);
  const store = createStore(engine.db, () => engine.close());
  return {
    store,
    database: null,
    rows: async (statement) => (await sql<Row>`${sql.raw(statement)}`.execute(engine.db)).rows,
    close: () => store.close(),
  };
}

export async function serverHost(): Promise<Host> {
  const database = await createTestDatabase();
  const store = await openServerStore({ connectionString: database.url });
  return {
    store,
    database: database.name,
    rows: (statement) => onTestServer(statement, database.name) as Promise<Row[]>,
    async close() {
      await store.close();
      await database.drop();
    },
  };
}

export const CLIENT = { name: "leave-test", version: null, conversationId: null };

export interface People {
  readonly ports: CorePorts;
  readonly clock: FakeClock;
  readonly ann: Caller;
  readonly bob: Caller;
  readonly cy: Caller;
  readonly calls: (who: Caller, project: string) => ToolCaller;
  /** The app the calls and hooks of a server go through. */
  readonly app: App;
  /** Another person who joins the organization with its administrator's invitation. */
  readonly join: (name: string) => Promise<Caller>;
  /** What the provider's token makes of a subject: the person live now. */
  readonly signIn: (name: string) => Promise<Caller>;
  /** The secret of a new link of the administrator's. */
  readonly invite: () => Promise<string>;
}

/** `tag` makes the three people's subjects this organization's own, so that a host can hold several. */
export async function organizationOfThree(store: Store, seed = 41, tag = ""): Promise<People> {
  const clock = new FakeClock();
  const ports: CorePorts = { store, clock, ids: new FakeIdGen(seed), embedder: new FakeEmbedder() };
  const signIn = (name: string) =>
    store.directory.ensurePrincipal(
      principalSeed(ports.ids, { displayName: name, subject: () => `https://idp.example#${name}` }),
    );
  const ann = await signIn(`ann${tag}`);
  const join = async (name: string): Promise<Caller> => {
    const { secret } = await makeInvitation(ports, ann, {});
    return joinedBy(ports, secret, {
      displayName: name,
      subject: `https://idp.example#${name}`,
    });
  };
  const bob = await join(`bob${tag}`);
  const cy = await join(`cy${tag}`);
  const app = createApp({ ...ports, identity: createTokenIdentity(ports) });
  return {
    ports,
    clock,
    ann: (await store.directory.callerOf(ann.orgId, ann.principalId)) ?? ann,
    bob,
    cy,
    app,
    join: (name) => join(`${name}${tag}`),
    calls: (who, project) => toolCaller(app, who, CLIENT, project),
    signIn,
    invite: async () => (await makeInvitation(ports, ann, {})).secret,
  };
}

/** Runs the cases on the embedded store and, where one is given, on a PostgreSQL server; each gets a host of its own. */
export function onEachHost(title: string, cases: (host: () => Host) => void): void {
  for (const [where, open, runs] of [
    ["the embedded store", embeddedHost, true],
    ["a PostgreSQL server", serverHost, TEST_POSTGRES_URL !== ""],
  ] as const) {
    describe.runIf(runs)(`${title} on ${where}`, () => {
      let host: Host | undefined;
      beforeAll(async () => {
        host = await open();
      });
      afterAll(() => host?.close());
      cases(() => {
        if (host === undefined) throw new Error("the host is read before it opened");
        return host;
      });
    });
  }
}

/** What the use cases say of how a person is added, where these tests do not care which edition says it. */
export const ADD_PERSON = "To add someone, ask whoever runs the server.";
