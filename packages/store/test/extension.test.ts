/** An edition's tables in the store's database: made after the store's, kept under their own record, and deleted with an account. */
import { sql, type Kysely } from "kysely";
import { createTestDatabase, fakeUuid, TEST_POSTGRES_URL } from "@uketsugi/testkit";
import { describe, expect, test } from "vitest";
import { openEmbeddedStore } from "../src/embedded.ts";
import { openServerStore } from "../src/server-postgres.ts";
import type { StoreExtension } from "../src/extension.ts";

const seed = {
  subject: "https://issuer.example#extended",
  displayName: "extended",
  orgId: fakeUuid(0, 1),
  principalId: fakeUuid(0, 2),
  audienceId: fakeUuid(0, 3),
};

function extension(erasing?: StoreExtension["erasing"]) {
  const held: { db?: Kysely<unknown> } = {};
  const made: StoreExtension = {
    migrationTable: "edition_migration",
    migrations: {
      "0001_notes": {
        up: async (db) => {
          await sql`create table edition_notes (principal_id uuid not null, note text not null)`.execute(
            db,
          );
        },
      },
    },
    opened: (db) => void (held.db = db),
    erasing,
  };
  return { held, made };
}

test("its tables are made on open, recorded apart from the store's, and its db is handed over", async () => {
  const { held, made } = extension();
  const store = await openEmbeddedStore({ extension: made });
  const recorded = await sql<{ name: string }>`select name from edition_migration`.execute(
    held.db!,
  );
  expect(recorded.rows).toEqual([{ name: "0001_notes" }]);
  await sql`insert into edition_notes values (${seed.principalId}, 'x')`.execute(held.db!);
  await store.close();
});

test("an account's deletion runs the extension in its own transaction: all of it, or none", async () => {
  const { held, made } = extension(async (trx, _org, person) => {
    await sql`delete from edition_notes where principal_id = ${person}`.execute(trx);
  });
  const store = await openEmbeddedStore({ extension: made });
  await store.directory.ensurePrincipal(seed);
  await sql`insert into edition_notes values (${seed.principalId}, 'x')`.execute(held.db!);
  await store.directory.eraseAccount(seed.orgId, seed.principalId, new Date());
  const left = await sql`select * from edition_notes`.execute(held.db!);
  expect(left.rows).toEqual([]);
  await store.close();

  const failing = extension(() => Promise.reject(new Error("the edition's tables are away")));
  const other = await openEmbeddedStore({ extension: failing.made });
  await other.directory.ensurePrincipal(seed);
  await expect(
    other.directory.eraseAccount(seed.orgId, seed.principalId, new Date()),
  ).rejects.toThrow("away");
  expect(await other.directory.knownSubject(seed.subject)).toEqual({
    orgId: seed.orgId,
    removed: false,
    deleted: false,
  });
  await other.close();
});

test("an edition's migration that fails is said to leave the store's schema done and the edition's as it was", async () => {
  const failing: StoreExtension = {
    migrationTable: "edition_migration",
    migrations: { "0001_broken": { up: () => Promise.reject(new Error("no room")) } },
    opened: () => undefined,
  };
  const refused = await openEmbeddedStore({ extension: failing }).catch((error: unknown) => error);
  expect(String(refused)).toContain("The edition's tables could not be brought");
  expect(String(refused)).toContain("the edition's tables are as they were");
  expect(String(refused)).not.toContain("Nothing was changed");
});

describe.runIf(TEST_POSTGRES_URL !== "")("on a PostgreSQL server", () => {
  test("the opener makes the edition's tables once, hands over its db and runs its step in an account's deletion", async () => {
    const database = await createTestDatabase();
    const { held, made } = extension(async (trx, _org, person) => {
      await sql`delete from edition_notes where principal_id = ${person}`.execute(trx);
    });
    const open = () => openServerStore({ connectionString: database.url, extension: made });
    const store = await open();
    await store.directory.ensurePrincipal(seed);
    await sql`insert into edition_notes values (${seed.principalId}, 'x')`.execute(held.db!);
    await store.directory.eraseAccount(seed.orgId, seed.principalId, new Date());
    expect((await sql`select * from edition_notes`.execute(held.db!)).rows).toEqual([]);
    await store.close();
    const again = await open();
    const recorded = await sql`select name from edition_migration`.execute(held.db!);
    expect(recorded.rows).toEqual([{ name: "0001_notes" }]);
    await again.close();
    await database.drop();
  });
});
