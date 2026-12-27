/**
 * A store made before groups recorded who put a person in them, with groups in it, opens under the
 * migration that adds the record: nobody in it is said to have been added by anybody, the groups
 * read as they did, and a person put in a group afterwards is recorded.
 */
import { PostgresDialect, sql } from "kysely";
import pg from "pg";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { connect, type Db } from "../src/codec.ts";
import { startEngine, type Engine } from "../src/embedded.ts";
import { migrate, MIGRATIONS } from "../src/migrations.ts";
import { SqlDirectory } from "../src/directory.ts";
import { createTestDatabase, fakeUuid, onTestServer, TEST_POSTGRES_URL } from "@uketsugi/testkit";

async function upgradeKeepsGroups(db: Db): Promise<void> {
  const before = Object.entries(MIGRATIONS).filter(([name]) => name < "0013");
  await migrate(db, Object.fromEntries(before));
  const [org, ann, bo, group, annOwn, boOwn] = [1, 2, 3, 4, 5, 6].map((n) => fakeUuid(0, n)) as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  await sql`insert into principals (org_id, id, display_name, subject, administrator)
    values (${org}, ${ann}, 'Ann', 'local:ann', true), (${org}, ${bo}, 'Bo', 'local:bo', false)`.execute(
    db,
  );
  await sql`insert into audiences (org_id, id, kind, owner_id, name) values
    (${org}, ${annOwn}, 'private', ${ann}, null), (${org}, ${boOwn}, 'private', ${bo}, null),
    (${org}, ${group}, 'group', null, 'design')`.execute(db);
  await sql`insert into audience_members (org_id, audience_id, principal_id) values
    (${org}, ${group}, ${ann}), (${org}, ${group}, ${bo})`.execute(db);

  await migrate(db);

  const directory = new SqlDirectory(db);
  const [design] = await directory.groups(org);
  expect(design?.name).toBe("design");
  expect([...(design?.members ?? [])].sort()).toEqual([ann, bo].sort());
  expect(design?.additions).toEqual([]);
  const stored = await sql<{ n: number }>`select count(*)::int as n from audience_members
    where added_by is not null or added_at is not null`.execute(db);
  expect(stored.rows[0]?.n).toBe(0);

  const carol = fakeUuid(0, 7);
  await sql`insert into principals (org_id, id, display_name, subject)
    values (${org}, ${carol}, 'Carol', 'local:carol')`.execute(db);
  const at = new Date("2027-03-03T12:00:00.000Z");
  await directory.addMember(org, group, carol, { by: ann, at });
  const [after] = await directory.groups(org);
  expect(after?.additions).toEqual([{ person: carol, by: ann, at }]);
}

describe("on an engine of its own, in memory", () => {
  let engine: Engine;
  beforeEach(async () => {
    engine = await startEngine();
  });
  afterEach(() => engine.close());

  test("groups made before the migration read as they did, with nobody recorded as added, and a later addition is recorded", async () => {
    await upgradeKeepsGroups(engine.db);
  });
});

describe.runIf(TEST_POSTGRES_URL !== "")("on a database of its own, on a server", () => {
  test("the same, on a server", async () => {
    const database = await createTestDatabase();
    await onTestServer("create extension vector; create extension pg_trgm", database.name);
    const db = connect(
      new PostgresDialect({ pool: new pg.Pool({ connectionString: database.url }) }),
    );
    try {
      await upgradeKeepsGroups(db);
    } finally {
      await db.destroy();
      await database.drop();
    }
  });
});
