/**
 * A store told to close lets the uses that began finish, refuses the ones that come after in words
 * that say the server is stopping, and ends within a bound whatever a use does. Each wait here is
 * for an event, never for a time, but the one bound under test.
 */
import { ServerStopping, type Store } from "@uketsugi/core";
import {
  createTestDatabase,
  FakeIdGen,
  TEST_POSTGRES_URL,
  type TestDatabase,
} from "@uketsugi/testkit";
import { describe, expect, test, vi } from "vitest";
import { openEmbeddedStore, openServerStore } from "../src/index.ts";
import { gated } from "../src/stopping.ts";
import type { DatabaseConnection, Dialect, Driver } from "kysely";

const AT = new Date("2026-01-01T00:00:00.000Z");

/** A store of the engine, with a person to write as and what drops it. */
type Open = () => Promise<{ store: Store; drop: () => Promise<void> }>;

const embedded: Open = async () => ({
  store: await openEmbeddedStore(),
  drop: () => Promise.resolve(),
});

const onServer: Open = async () => {
  const database: TestDatabase = await createTestDatabase();
  const store = await openServerStore({ connectionString: database.url });
  return { store, drop: () => database.drop() };
};

function eachEngine(cases: (open: Open) => void): void {
  describe("on the embedded engine", () => cases(embedded));
  describe.runIf(TEST_POSTGRES_URL !== "")("on PostgreSQL", () => cases(onServer));
}

/** A unit that is open until `release`, and the moment it has begun. */
async function holding(store: Store) {
  const ids = new FakeIdGen(1);
  const caller = await store.directory.ensurePrincipal({
    subject: "test:holder",
    displayName: "holder",
    orgId: ids.uuid(),
    principalId: ids.uuid(),
    audienceId: ids.uuid(),
  });
  const target = { orgId: caller.orgId, audienceId: caller.privateAudienceId, at: AT };
  let release = (): void => undefined;
  let begun = (): void => undefined;
  const hasBegun = new Promise<void>((done) => (begun = done));
  const gate = new Promise<void>((done) => (release = done));
  const unit = store.unit(target, async () => {
    begun();
    await gate;
    return "finished";
  });
  await hasBegun;
  return { unit, release, caller };
}

eachEngine((open) => {
  test("a unit that began before the close finishes with its result, the close ends after it, and a use after the close is refused as the server stopping", async () => {
    const { store, drop } = await open();
    const held = await holding(store);

    let closed = false;
    const closing = store.close().then(() => (closed = true));
    // A use that comes after the close began: on the embedded engine it queues behind the unit.
    const late = store.directory.credentials(held.caller.orgId, held.caller.principalId);
    const refused = expect(late).rejects.toBeInstanceOf(ServerStopping);
    await new Promise((done) => setTimeout(done, 50));
    expect(closed).toBe(false);

    held.release();
    expect(await held.unit).toBe("finished");
    await refused;
    await closing;
    await drop();
  });
});

/** A dialect whose driver hands out one connection and never takes it back unless told. */
function oneConnection(): Dialect {
  const connection = {} as DatabaseConnection;
  const driver: Driver = {
    init: () => Promise.resolve(),
    acquireConnection: () => Promise.resolve(connection),
    beginTransaction: () => Promise.resolve(),
    commitTransaction: () => Promise.resolve(),
    rollbackTransaction: () => Promise.resolve(),
    releaseConnection: () => Promise.resolve(),
    destroy: () => Promise.resolve(),
  };
  return { createDriver: () => driver } as unknown as Dialect;
}

test("a use that does not finish is cut at the bound, and the close says how many", async () => {
  const cut = vi.fn();
  const { dialect, gate } = gated(oneConnection(), cut, 30);
  const driver = dialect.createDriver();
  await driver.acquireConnection();
  await driver.acquireConnection();

  const began = Date.now();
  await gate.close();

  expect(cut).toHaveBeenCalledExactlyOnceWith(2);
  expect(Date.now() - began).toBeGreaterThanOrEqual(25);
  await expect(driver.acquireConnection()).rejects.toBeInstanceOf(ServerStopping);
});
