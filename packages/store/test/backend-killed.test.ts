/**
 * A database that restarts, or an administrator who ends a session, takes away a connection a
 * request is using. That request fails and says so; the server does not end.
 */
import { createTestDatabase, onTestServer, TEST_POSTGRES_URL } from "@uketsugi/testkit";
import { sql, type Kysely } from "kysely";
import { describe, expect, test } from "vitest";
import { openServerStore } from "../src/server-postgres.ts";

describe.runIf(TEST_POSTGRES_URL !== "")("on a PostgreSQL server", () => {
  test("a backend killed in the middle of a transaction fails that call and leaves the process and the store working", async () => {
    const database = await createTestDatabase();
    const held: { db?: Kysely<unknown> } = {};
    const store = await openServerStore({
      connectionString: database.url,
      extension: {
        migrationTable: "edition_migration",
        migrations: {},
        opened: (db) => void (held.db = db),
      },
    });
    const db = held.db!;
    const told = await db
      .transaction()
      .execute(async (trx) => {
        const { rows } = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(trx);
        await onTestServer(`select pg_terminate_backend(${rows[0]!.pid})`, database.name);
        // The transaction is between two statements when its backend goes.
        await new Promise((resolve) => setTimeout(resolve, 300));
        await sql`select 1`.execute(trx);
      })
      .catch((error: unknown) => error);
    expect(String((told as Error).message)).toMatch(/terminat|connection/i);
    // The pool took another connection for what comes next.
    expect((await sql`select 1 as one`.execute(db)).rows).toEqual([{ one: 1 }]);
    await store.close();
    await database.drop();
  }, 30_000);
});
