/** An edition's tables in the store's database: made after the store's, kept under their own record, and deleted with an account. */
import { newSession } from "@uketsugi/core";
import { sql, type Kysely } from "kysely";
import { createTestDatabase, fakeUuid, onTestServer, TEST_POSTGRES_URL } from "@uketsugi/testkit";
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
  const told: string[] = [];
  const { held, made } = extension(async (trx, _org, person, subject) => {
    told.push(subject);
    await sql`delete from edition_notes where principal_id = ${person}`.execute(trx);
  });
  const store = await openEmbeddedStore({ extension: made });
  await store.directory.ensurePrincipal(seed);
  await sql`insert into edition_notes values (${seed.principalId}, 'x')`.execute(held.db!);
  await store.directory.eraseAccount(seed.orgId, seed.principalId, new Date());
  const left = await sql`select * from edition_notes`.execute(held.db!);
  expect(left.rows).toEqual([]);
  // The edition is told the subject the row held before the deletion replaced it with a hash.
  expect(told).toEqual([seed.subject]);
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

test("a session is inserted inside the step the extension runs first: a refusal it throws leaves nothing, and what it counts is what was inserted", async () => {
  const { made } = extension();
  const seen: (string | null)[] = [];
  made.beginning = async (trx, session) => {
    const { rows } = await sql<{
      n: number;
    }>`select count(*)::int as n from sessions where principal_id = ${session.principalId}`.execute(
      trx,
    );
    seen.push(session.project);
    if ((rows[0]?.n ?? 0) >= 1) throw new Error("one is all this person may hold");
  };
  const store = await openEmbeddedStore({ extension: made });
  await store.directory.ensurePrincipal(seed);
  const begun = (id: string) =>
    store.sessions.open(
      newSession(
        {
          orgId: seed.orgId,
          principalId: seed.principalId,
          clientName: "claude-code",
          conversationId: id,
          project: null,
        },
        fakeUuid(9, Number(id)),
        null,
        new Date(),
      ),
    );
  await begun("1");
  await expect(begun("2")).rejects.toThrow("one is all");
  expect(seen).toEqual([null, null]);
  expect(
    await store.sessions.latestIn(seed.orgId, seed.principalId, "claude-code", "2"),
  ).toBeNull();
  await store.close();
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

  test("a tool opened alongside the server that holds the database takes no hold, and the same open without that is refused", async () => {
    const database = await createTestDatabase();
    const { held, made } = extension(async (trx, _org, person) => {
      await sql`delete from edition_notes where principal_id = ${person}`.execute(trx);
    });
    const server = await openServerStore({ connectionString: database.url, extension: made });
    await server.directory.ensurePrincipal(seed);
    await expect(
      openServerStore({ connectionString: database.url, extension: made }),
    ).rejects.toThrow(/in use by another uketsugi process/);
    const tool = await openServerStore({
      connectionString: database.url,
      extension: made,
      alongside: true,
    });
    expect(await tool.directory.knownSubject(seed.subject)).toMatchObject({
      orgId: seed.orgId,
      removed: false,
    });
    await sql`insert into edition_notes values (${seed.principalId}, 'x')`.execute(held.db!);
    await tool.directory.eraseAccount(seed.orgId, seed.principalId, new Date());
    expect((await sql`select * from edition_notes`.execute(held.db!)).rows).toEqual([]);
    await tool.close();
    expect(await server.directory.knownSubject(seed.subject)).toMatchObject({ removed: true });
    await server.close();
    await database.drop();
  });

  test("a tool opened alongside refuses a database that is not exactly of its release, in one sentence, and changes nothing", async () => {
    const database = await createTestDatabase();
    const { made } = extension();
    const alongside = () =>
      openServerStore({ connectionString: database.url, extension: made, alongside: true });
    // Nothing has set the database up.
    await expect(alongside()).rejects.toThrow(
      /not been brought up to this release \(0001_init\.3 is not applied\).*Nothing was changed\.$/,
    );
    const server = await openServerStore({ connectionString: database.url, extension: made });
    await server.close();
    await expect((await alongside()).close()).resolves.toBeUndefined();
    // A migration this release does not know, in the store's record and in the edition's.
    for (const table of ["kysely_migration", "edition_migration"]) {
      await onTestServer(
        `insert into ${table} (name, timestamp) values ('9999_later', 'x')`,
        database.name,
      );
      await expect(alongside()).rejects.toThrow(
        /brought forward by a newer release \(it holds 9999_later\)/,
      );
      await onTestServer(`delete from ${table} where name = '9999_later'`, database.name);
    }
    // An edition migration this release has that the database lacks.
    await onTestServer(`delete from edition_migration`, database.name);
    await expect(alongside()).rejects.toThrow(/0001_notes is not applied/);
    await database.drop();
  });
});
