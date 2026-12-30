/**
 * A store of 0.4.0, with notes and flags in it, opens under the migration that indexes the key
 * from `flags` to facts: nothing in it changes, the index is there, and a fact is deleted with its
 * flags as before.
 */
import { PostgresDialect, sql } from "kysely";
import pg from "pg";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { connect, type Db } from "../src/codec.ts";
import { startEngine, type Engine } from "../src/embedded.ts";
import { migrate, MIGRATIONS } from "../src/migrations.ts";
import { createTestDatabase, fakeUuid, onTestServer, TEST_POSTGRES_URL } from "@uketsugi/testkit";

async function upgradeKeepsFlags(db: Db): Promise<void> {
  const released = Object.entries(MIGRATIONS).filter(([name]) => name < "0014");
  await migrate(db, Object.fromEntries(released));
  const [org, ann, audience, fact, other, flag, cleared] = [1, 2, 3, 4, 5, 6, 7].map((n) =>
    fakeUuid(0, n),
  ) as [string, string, string, string, string, string, string];
  await sql`insert into principals (org_id, id, display_name, subject, administrator)
    values (${org}, ${ann}, 'Ann', 'local:ann', true)`.execute(db);
  await sql`insert into audiences (org_id, id, kind, owner_id) values (${org}, ${audience}, 'private', ${ann})`.execute(
    db,
  );
  for (const id of [fact, other]) {
    await sql`insert into facts (org_id, id, audience_id, project, claim, status, author,
                                 content_hash, claim_hash, created_at, updated_at)
      values (${org}, ${id}, ${audience}, 'github.com/acme/old', 'A note', 'unconfirmed', ${ann},
              'x'::bytea, 'y'::bytea, now(), now())`.execute(db);
  }
  await sql`insert into flags (org_id, id, audience_id, fact_id, kind, raised_by_job, at, cleared_at)
    values (${org}, ${flag}, ${audience}, ${fact}, 'marked_stale', 'job:test', now(), null),
           (${org}, ${cleared}, ${audience}, ${other}, 'marked_stale', 'job:test', now(), now())`.execute(
    db,
  );

  await migrate(db);

  const kept = await sql<{ n: number }>`select count(*)::int as n from flags`.execute(db);
  expect(kept.rows[0]?.n).toBe(2);
  const index = await sql<{ n: number }>`select count(*)::int as n from pg_indexes
    where tablename = 'flags' and indexname = 'flags_by_fact'`.execute(db);
  expect(index.rows[0]?.n).toBe(1);
  const reverter = await sql<{ n: number }>`select count(*)::int as n from pg_indexes
    where tablename = 'rulings' and indexname = 'rulings_by_reverter'`.execute(db);
  expect(reverter.rows[0]?.n).toBe(1);
  await sql`delete from facts where org_id = ${org} and id = ${fact}`.execute(db);
  const left = await sql<{ id: string }>`select id from flags`.execute(db);
  expect(left.rows.map((row) => row.id)).toEqual([cleared]);
}

describe("on an engine of its own, in memory", () => {
  let engine: Engine;
  beforeEach(async () => {
    engine = await startEngine();
  });
  afterEach(() => engine.close());

  test("a store of 0.4.0 keeps its flags and gains the index", async () => {
    await upgradeKeepsFlags(engine.db);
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
      await upgradeKeepsFlags(db);
    } finally {
      await db.destroy();
      await database.drop();
    }
  });
});
