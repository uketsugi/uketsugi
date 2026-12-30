/**
 * Indexes for two foreign keys whose deletes were a scan of the whole table for each row that goes.
 * The first is the key from `flags` to facts. The only index of `flags` that begins with
 * those columns is `flags_one_open`, which is partial (`cleared_at IS NULL`), and the key's lookup
 * has no such condition: so deleting or moving a fact scanned every flag of the table, once for
 * each fact. `outbox` has the same key and no index, and is left as it is: it holds only the jobs
 * that are waiting, and an index showed no cost to save there. The second is the key from a ruling
 * to the ruling that reverted it: a person's rulings are deleted in bulk with their facts, and each
 * asks the key for the rulings it reverted (20,000 rulings took 12 to 15 seconds, and 0.4 with the index).
 */
import { sql } from "kysely";
import type { Migration } from "kysely/migration";

export const DELETES_BY_KEY_0014: Migration = {
  async up(db) {
    await sql`CREATE INDEX flags_by_fact ON flags (org_id, audience_id, fact_id)`.execute(db);
    await sql`CREATE INDEX rulings_by_reverter ON rulings (org_id, reverted_by)`.execute(db);
  },
};
