/**
 * What a person told their agent is shown to others only when the person says so, on the
 * dashboard. `shown_hash` is the content hash of the text they agreed to show and `shown_to` the
 * audience they agreed to show it to: the agreement counts while the fact's own hash is the same
 * and it is read in that audience, `shown_at` says when they agreed, and a correction or a merge that changes the text clears it.
 * Null for every fact until a person shows one.
 */
import { sql } from "kysely";
import type { Migration } from "kysely/migration";

export const SHOWN_0012: Migration = {
  async up(db) {
    await sql`ALTER TABLE facts ADD COLUMN shown_hash bytea, ADD COLUMN shown_to uuid, ADD COLUMN shown_at timestamptz`.execute(
      db,
    );
  },
};
