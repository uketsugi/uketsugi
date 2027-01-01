/**
 * What a person wants every session of theirs to be told at its start: `wished_hash` is the
 * content hash of the words they agreed to, on the dashboard or by answering the server's question.
 * It counts while the fact's own hash is the same, and a correction clears it. Null for every
 * fact until a person says so.
 */
import { sql } from "kysely";
import type { Migration } from "kysely/migration";

export const WISHED_0016: Migration = {
  async up(db) {
    await sql`ALTER TABLE facts ADD COLUMN wished_hash bytea`.execute(db);
  },
};
