/**
 * Every foreign key is checked at the end of its statement, as before, and may be deferred to the
 * end of the transaction: a person moves between organizations by changing `org_id` on their rows
 * (`move.ts`), and for a moment their rows are in an organization that does not have the parent
 * row yet. The keys are found in the catalog and not listed, so none is missed.
 */
import { sql } from "kysely";
import type { Migration } from "kysely/migration";

export const DEFERRABLE_KEYS_0011: Migration = {
  async up(db) {
    await sql`DO $$
      DECLARE key record;
      BEGIN
        FOR key IN
          SELECT c.conname, c.conrelid::regclass AS tbl FROM pg_constraint c
          WHERE c.contype = 'f' AND c.connamespace = current_schema()::regnamespace AND NOT c.condeferrable
        LOOP
          EXECUTE format('ALTER TABLE %s ALTER CONSTRAINT %I DEFERRABLE INITIALLY IMMEDIATE', key.tbl, key.conname);
        END LOOP;
      END $$`.execute(db);
  },
};
