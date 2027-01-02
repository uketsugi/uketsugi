/**
 * Deleting much takes time in step with how much goes. Each record that goes asks every key that
 * points at it whether a row is tied to it, and on tables the planner has been told nothing about
 * (a store just restored or loaded, before its autovacuum has run) it believes them empty and
 * plans each question as a scan: 12,000 facts took 20 seconds where 3,000 took 1.4. Opening a
 * store tells the planner about every table. The catalog is asked, which a busy machine does not
 * move. It is asked of the tables this test loads (facts, their identifiers, log entries and
 * rulings, a tenth of the facts having one, the case that a key change on one table did not mend):
 * a table it leaves empty is not looked at, and the mend itself names its tables from the catalog.
 */
import { PostgresDialect, sql } from "kysely";
import pg from "pg";
import { describe, expect, test } from "vitest";
import { connect, type Db } from "../src/codec.ts";
import { startEngine } from "../src/embedded.ts";
import { migrate } from "../src/migrations.ts";
import { createTestDatabase, fakeUuid, onTestServer, TEST_POSTGRES_URL } from "@uketsugi/testkit";

const FACTS = 600;
const [org, person, audience] = [1, 2, 3].map((n) => fakeUuid(12, n));

async function load(db: Db): Promise<void> {
  await sql`insert into principals (org_id, id, display_name, subject, administrator)
    values (${org}, ${person}, 'Pat', 'local:pat', true)`.execute(db);
  await sql`insert into audiences (org_id, id, kind, owner_id) values (${org}, ${audience}, 'private', ${person})`.execute(
    db,
  );
  await sql`insert into audience_head (org_id, audience_id, last_seq) values (${org}, ${audience}, 0)`.execute(
    db,
  );
  await sql`insert into projects (org_id, key, kind) values (${org}, 'github.com/a/b', 'repository')`.execute(
    db,
  );
  await sql`insert into facts (org_id, id, audience_id, project, claim, status, author, content_hash, claim_hash, created_at, updated_at)
    select ${org}, gen_random_uuid(), ${audience}, 'github.com/a/b', 'Note ' || n, 'unconfirmed', ${person}, '\\x01', '\\x02', now(), now()
    from generate_series(1, ${FACTS}::int) n`.execute(db);
  await sql`insert into fact_idents select org_id, id, 'id' || g
    from facts, generate_series(1, 10) g where org_id = ${org}`.execute(db);
  await sql`insert into events (org_id, audience_id, seq, at, actor_person, kind, subject, payload)
    select org_id, audience_id, row_number() over (), now(), ${person}, 'FactPublished', id, '{}'
    from facts where org_id = ${org}`.execute(db);
  await sql`insert into rulings (org_id, id, audience_id, decision, fact_id, decided_by_person, reasons, at)
    select org_id, gen_random_uuid(), audience_id, 'merge_duplicate', id, ${person}, '[]', now()
    from (select *, row_number() over () as r from facts where org_id = ${org}) f where r % 10 = 0`.execute(
    db,
  );
}

async function opensAnalyzed(db: Db): Promise<void> {
  await migrate(db);
  await load(db);
  const unseen = async () => {
    const { rows: tables } = await sql<{ name: string }>`select c.relname as name from pg_class c
      where c.relkind = 'r' and c.relnamespace = current_schema()::regnamespace
        and c.reltuples <= 0 order by 1`.execute(db);
    const held: string[] = [];
    for (const { name } of tables) {
      const { rows } = await sql`select 1 from ${sql.table(name)} limit 1`.execute(db);
      if (rows.length > 0) held.push(name);
    }
    return held;
  };
  // Loaded and not yet analyzed, as a restored store is.
  expect(await unseen()).toContain("facts");
  // Opened again: every table that holds rows here has been told to the planner.
  await migrate(db);
  expect(await unseen()).toEqual([]);
  expect(await sql`select 1 from facts`.execute(db)).toHaveProperty("rows.length", FACTS);
}

describe("a deletion of many facts on tables with no statistics", () => {
  test("in memory", async () => {
    const engine = await startEngine();
    try {
      await opensAnalyzed(engine.db);
    } finally {
      await engine.close();
    }
  });

  test.runIf(TEST_POSTGRES_URL !== "")("on a server", async () => {
    const database = await createTestDatabase();
    await onTestServer("create extension vector; create extension pg_trgm", database.name);
    const db = connect(
      new PostgresDialect({ pool: new pg.Pool({ connectionString: database.url }) }),
    );
    try {
      await opensAnalyzed(db);
    } finally {
      await db.destroy();
      await database.drop();
    }
  });
});
