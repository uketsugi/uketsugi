/**
 * A test of a bare database, before any store is opened on it: one run on the embedded engine in
 * memory, and one on a PostgreSQL server where the test variants that need one are on.
 */
import { PostgresDialect } from "kysely";
import pg from "pg";
import { describe, test } from "vitest";
import { connect, type Db } from "../../src/codec.ts";
import { startEngine } from "../../src/embedded.ts";
import { createTestDatabase, onTestServer, TEST_POSTGRES_URL } from "@uketsugi/testkit";

export function onEachEngine(title: string, run: (db: Db) => Promise<void>): void {
  describe(title, () => {
    test("in memory", async () => {
      const engine = await startEngine();
      try {
        await run(engine.db);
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
        await run(db);
      } finally {
        await db.destroy();
        await database.drop();
      }
    });
  });
}
