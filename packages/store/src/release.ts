/**
 * Whether a database is of the release a tool belongs to, read from what the migrators recorded
 * and nothing else: a tool that runs beside a server (`alongside`) never migrates, so it must
 * know that the schema it was written against is the one that is there.
 */
import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";
import { MIGRATIONS } from "./migrations.ts";
import type { StoreExtension } from "./extension.ts";

/** A database that is not of this tool's release, said in one sentence that ends with what to do. */
export class StoreReleaseError extends Error {
  constructor(why: string) {
    super(`${why} Nothing was changed.`);
    this.name = "StoreReleaseError";
  }
}

const MISSING_TABLE = "42P01";

/** The names a migrator recorded in `table`; null where it has recorded nothing because the table is not there. */
async function recorded(db: Kysely<unknown>, table: string): Promise<Set<string> | null> {
  try {
    const { rows } = await sql<{ name: string }>`select name from ${sql.id(table)}`.execute(db);
    return new Set(rows.map((row) => row.name));
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === MISSING_TABLE
    )
      return null;
    throw error;
  }
}

async function checkOne(
  db: Kysely<unknown>,
  known: Record<string, Migration>,
  table: string,
): Promise<void> {
  const done = await recorded(db, table);
  const names = Object.keys(known);
  const unapplied = done === null ? names : names.filter((name) => !done.has(name));
  if (unapplied.length > 0) {
    throw new StoreReleaseError(
      `This database has not been brought up to this release (${unapplied[0] ?? ""} is not applied). Start the server of this release once, or use the command of the release the server runs.`,
    );
  }
  const newer = [...(done ?? [])].filter((name) => !names.includes(name));
  if (newer.length > 0) {
    throw new StoreReleaseError(
      `This database was brought forward by a newer release (it holds ${newer[0] ?? ""}). Use the command of the release the server runs.`,
    );
  }
}

/** Refuses, with `StoreReleaseError`, a database whose store or edition schema is not exactly this release's. */
export async function checkRelease(
  db: Kysely<unknown>,
  extension: StoreExtension | undefined,
): Promise<void> {
  await checkOne(db, MIGRATIONS, "kysely_migration");
  if (extension !== undefined) await checkOne(db, extension.migrations, extension.migrationTable);
}
