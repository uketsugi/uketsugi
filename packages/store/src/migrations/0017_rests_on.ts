/**
 * What a fact was worked out from: the names of the files, how many, the commit in a repository
 * and a time before they were read, for the command a later session checks them with. Null for a
 * fact whose agent did not say, and for every fact written before. And whether a session has
 * said what such a command printed.
 */
import { sql } from "kysely";
import type { Migration } from "kysely/migration";

export const RESTS_ON_0017: Migration = {
  async up(db) {
    await db.schema.alterTable("facts").addColumn("rests_on", "jsonb").execute();
    await sql`ALTER TABLE sessions ADD COLUMN ran_check boolean NOT NULL DEFAULT false`.execute(db);
  },
};
