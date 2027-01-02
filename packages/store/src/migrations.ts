/**
 * The migrations and their runner. Kysely's migrator applies each migration once, in name order,
 * and records it in `kysely_migration`. A released migration is never edited; a change is a new
 * one. The same migrations run on embedded and on server PostgreSQL.
 */
import { sql, type Kysely } from "kysely";
import { Migrator, type Migration } from "kysely/migration";
import type { Db } from "./codec.ts";
import { INIT_0001 } from "./migrations/0001_init.ts";
import { MODEL_STEP_0002 } from "./migrations/0002_model_step.ts";
import { DIGEST_FAILURE_0003 } from "./migrations/0003_digest_failure.ts";
import { UNREAD_0004 } from "./migrations/0004_unread.ts";
import { EMBEDDING_MODEL_0005 } from "./migrations/0005_embedding_model.ts";
import { PERSON_REMOVED_0006 } from "./migrations/0006_person_removed.ts";
import { PATH_PROJECTS_0007 } from "./migrations/0007_path_projects.ts";
import { PROJECT_NAMES_0008 } from "./migrations/0008_project_names.ts";
import { GROUPS_0009 } from "./migrations/0009_groups.ts";
import { PERSON_SPEND_0010 } from "./migrations/0010_person_spend.ts";
import { DEFERRABLE_KEYS_0011 } from "./migrations/0011_deferrable_keys.ts";
import { SHOWN_0012 } from "./migrations/0012_shown.ts";
import { ADDED_0013 } from "./migrations/0013_added.ts";
import { DELETES_BY_KEY_0014 } from "./migrations/0014_deletes_by_key.ts";
import { GROUP_PROJECTS_0015 } from "./migrations/0015_group_projects.ts";
import { WISHED_0016 } from "./migrations/0016_wished.ts";
import { RESTS_ON_0017 } from "./migrations/0017_rests_on.ts";

/**
 * Every migration, by the name it is recorded under. `0001_init.3` is the schema 0.1.0 released:
 * it is never edited again, and what a later version needs is a migration after it.
 */
export const MIGRATIONS: Record<string, Migration> = {
  "0001_init.3": INIT_0001,
  "0002_model_step": MODEL_STEP_0002,
  "0003_digest_failure": DIGEST_FAILURE_0003,
  "0004_unread": UNREAD_0004,
  "0005_embedding_model": EMBEDDING_MODEL_0005,
  "0006_person_removed": PERSON_REMOVED_0006,
  "0007_path_projects": PATH_PROJECTS_0007,
  "0008_project_names": PROJECT_NAMES_0008,
  "0009_groups": GROUPS_0009,
  "0010_person_spend": PERSON_SPEND_0010,
  "0011_deferrable_keys": DEFERRABLE_KEYS_0011,
  "0012_shown": SHOWN_0012,
  "0013_added": ADDED_0013,
  "0014_deletes_by_key": DELETES_BY_KEY_0014,
  "0015_group_projects": GROUP_PROJECTS_0015,
  "0016_wished": WISHED_0016,
  "0017_rests_on": RESTS_ON_0017,
};

/** The table the store's own migrations are recorded in (Kysely's default). */
export const STORE_MIGRATION_TABLE = "kysely_migration";

/**
 * Thrown when a store has recorded a migration this build does not have: a newer release made it
 * (or a build from before the first release did). Nothing was changed. The way out is a build
 * that has the migration, or a snapshot taken before it was applied.
 */
export class StoreNewerError extends Error {
  /** The recorded migration this build lacks, when the migrator named it. */
  readonly missing: string | null;
  constructor(why: string, cause: unknown) {
    super(
      "This store was made by another build of uketsugi, with a schema this build cannot read " +
        `(${why}). Nothing was changed: the build that made it still opens it. ` +
        "Run that build, or put back a copy of the store from before the newer build opened it.",
      { cause },
    );
    this.name = "StoreNewerError";
    this.missing = /migration (\S+) is missing/.exec(why)?.[1] ?? null;
  }
}

/** The migrator over a set of migrations: this package's, unless a test of an upgrade gives fewer. */
function migratorOf(
  db: Db | Kysely<unknown>,
  migrations: Record<string, Migration>,
  table?: string,
): Migrator {
  return new Migrator({
    db,
    provider: { getMigrations: () => Promise.resolve(migrations) },
    ...(table === undefined
      ? {}
      : { migrationTableName: table, migrationLockTableName: `${table}_lock` }),
  });
}

/**
 * Brings a database to the newest schema. Applying nothing is not an error. The pending migrations
 * run in one transaction, and PostgreSQL rolls a schema change back with the rest: a migration
 * that fails leaves the store exactly as it was, at the version it had.
 */
export async function migrate(
  db: Db | Kysely<unknown>,
  migrations: Record<string, Migration> = MIGRATIONS,
  table?: string,
): Promise<void> {
  const { error } = await migratorOf(db, migrations, table).migrateToLatest();
  if (error !== undefined) {
    const why = error instanceof Error ? error.message : "the migrator gave no reason";
    // The edition's table too: a release that changed only that is as newer as one that changed the store's.
    if (why.startsWith("corrupted migrations")) throw new StoreNewerError(why, error);
    if (table !== undefined) {
      // The store's own migrations ran first and are done: only the edition's tables are as they were.
      throw new Error(
        `The edition's tables could not be brought to this version's schema (${why}). ` +
          "The store's own schema is at this version, and the edition's tables are as they were.",
        { cause: error },
      );
    }
    throw new Error(
      `The store could not be brought to this version's schema (${why}). ` +
        "Nothing was changed: the version that last opened it still can.",
      { cause: error },
    );
  }
  await analyzeUnseen(db);
}

/**
 * Tells the planner what the tables hold, for those it has been told nothing about (a store just
 * restored or loaded, before its autovacuum has run). It believes such a table empty, and plans
 * each question a deleted record asks of the keys that point at it as a scan of that table: the
 * work grows with the square of the number deleted (12,000 facts took 20 seconds, 3,000 took 1.4).
 * Done here, outside any person's transaction, it takes its locks where nothing else is held; a
 * table that has been analyzed and holds rows is left alone, so an open costs nothing on a store
 * that is running.
 */
async function analyzeUnseen(db: Db | Kysely<unknown>): Promise<void> {
  await sql`DO $$
    DECLARE t regclass;
    BEGIN
      FOR t IN
        SELECT c.oid::regclass FROM pg_class c
        WHERE c.relkind = 'r' AND c.relnamespace = current_schema()::regnamespace AND c.reltuples <= 0
      LOOP
        EXECUTE format('ANALYZE %s', t);
      END LOOP;
    END $$`.execute(db);
}

/** Which migrations a database has applied and which it has yet to: an upgrade has both. */
export async function migrationState(
  db: Db,
  migrations: Record<string, Migration> = MIGRATIONS,
): Promise<{ applied: string[]; pending: string[] }> {
  const all = await migratorOf(db, migrations).getMigrations();
  const namesOf = (done: boolean): string[] =>
    all.filter((entry) => (entry.executedAt !== undefined) === done).map((entry) => entry.name);
  return { applied: namesOf(true), pending: namesOf(false) };
}
