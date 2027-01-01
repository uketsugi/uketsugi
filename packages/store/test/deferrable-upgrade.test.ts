/**
 * A store that has data when it comes to migration 0011: every foreign key becomes deferrable and
 * stays enforced at once, outside a transaction that defers them, and what was stored is as it was.
 */
import { PostgresDialect, sql } from "kysely";
import pg from "pg";
import { describe, expect, test } from "vitest";
import { connect, type Db } from "../src/codec.ts";
import { startEngine } from "../src/embedded.ts";
import { migrate, MIGRATIONS } from "../src/migrations.ts";
import { createTestDatabase, fakeUuid, onTestServer, TEST_POSTGRES_URL } from "@uketsugi/testkit";

const [org, person, audience, fact, session, ghost] = [1, 2, 3, 4, 5, 6].map((n) =>
  fakeUuid(11, n),
);

const keys = (db: Db) =>
  sql<{ total: number; immediate: number }>`select count(*)::int as total,
      count(*) filter (where not condeferrable)::int as immediate
    from pg_constraint where contype = 'f' and connamespace = current_schema()::regnamespace`.execute(
    db,
  );

async function upgradeKeepsKeys(db: Db): Promise<void> {
  await migrate(
    db,
    Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < "0011")),
  );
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
    values (${org}, ${fact}, ${audience}, 'github.com/a/b', 'kept', 'unconfirmed', ${person}, '\\x01', '\\x02', now(), now())`.execute(
    db,
  );
  await sql`insert into fact_idents (org_id, fact_id, ident) values (${org}, ${fact}, 'x-1')`.execute(
    db,
  );
  await sql`insert into sessions (org_id, id, principal_id, display_id, client_name, first_call_at, last_call_at, refused_calls, calls)
    values (${org}, ${session}, ${person}, 's-1', 'c', now(), now(), 0, 0)`.execute(db);
  const before = (await keys(db)).rows[0];
  expect(before?.immediate).toBeGreaterThan(5);

  await migrate(db);
  const after = (await keys(db)).rows[0];
  // Every key there was stays, and a key a later migration adds is deferrable as well.
  expect(after?.total).toBeGreaterThanOrEqual(before?.total ?? Infinity);
  expect(after?.immediate).toBe(0);
  expect((await sql`select 1 from facts where id = ${fact}`.execute(db)).rows).toHaveLength(1);
  expect(
    (await sql`select 1 from fact_idents where fact_id = ${fact}`.execute(db)).rows,
  ).toHaveLength(1);

  // Still enforced at once for an ordinary write, and deferred only by a transaction that says so.
  await expect(
    sql`insert into fact_idents (org_id, fact_id, ident) values (${org}, ${ghost}, 'x')`.execute(
      db,
    ),
  ).rejects.toThrow();
  await expect(
    db.transaction().execute(async (trx) => {
      await sql`set constraints all deferred`.execute(trx);
      await sql`insert into fact_idents (org_id, fact_id, ident) values (${org}, ${ghost}, 'x')`.execute(
        trx,
      );
    }),
  ).rejects.toThrow();
}

describe("migration 0011 on a store with data", () => {
  test("in memory", async () => {
    const engine = await startEngine();
    try {
      await upgradeKeepsKeys(engine.db);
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
      await upgradeKeepsKeys(db);
    } finally {
      await db.destroy();
      await database.drop();
    }
  });
});
