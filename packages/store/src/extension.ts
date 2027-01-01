/**
 * What an edition adds to the store it runs on: tables of its own, in the same database. Its
 * migrations run after the store's, under a migrator with its own bookkeeping tables, so that the
 * store's later migrations never meet them in its order; and an account's deletion calls it in the
 * deletion's own transaction, so that what it holds of the person is gone with the rest or not at
 * all. A store opened with none is as it always was.
 */
import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";
import { migrate } from "./migrations.ts";

export interface StoreExtension {
  /** The edition's migrations, by name, applied once each in name order. */
  readonly migrations: Record<string, Migration>;
  /** Where they are recorded; the migrator's lock table is `<name>_lock`. */
  readonly migrationTable: string;
  /** Told of the database once the extension's tables are made, to run its own statements on. */
  opened(db: Kysely<unknown>): void;
  /**
   * Told, once this process holds the database, how to ask whether it still does: the answer is
   * found on the very connection that holds the lock, so that a process that lost it to another
   * (and has yet to stop) never takes itself for the owner.
   */
  held?(holds: () => Promise<boolean>): void;
  /**
   * Runs inside the transaction that deletes a person's account, after the store has taken its own.
   * `subject` is what the person's row held before the deletion replaced it with a hash: an edition
   * that kept it somewhere else deletes it there.
   */
  erasing?(
    trx: Kysely<unknown>,
    orgId: string,
    principalId: string,
    subject: string,
  ): Promise<void>;
  /**
   * Runs inside the transaction that inserts a session, before the insert, once the person's head is held: a
   * refusal it throws rolls the insert back, so that what it counted and what it let through are one step.
   */
  beginning?(
    trx: Kysely<unknown>,
    session: {
      readonly orgId: string;
      readonly principalId: string;
      readonly project: string | null;
    },
  ): Promise<void>;
}

/** Brings the extension's tables up to date, by the store's own runner under the extension's own record. */
export async function migrateExtension(
  db: Kysely<unknown>,
  extension: StoreExtension,
): Promise<void> {
  await migrate(db, extension.migrations, extension.migrationTable);
  extension.opened(db);
}
