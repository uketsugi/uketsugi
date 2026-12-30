/**
 * Deleting or moving a row asks every table that has a foreign key to it for the rows it ties: a
 * key that no index serves is a scan of the whole table for each row that goes. The catalog is
 * asked for every foreign key, and each is led by a whole index (not a partial one, which a lookup
 * by the key cannot use unless it implies the index's condition) whose leading columns are the
 * key's own. A key with no such index is named below with the reason it is left, so that the next
 * key added cannot go unseen.
 */
import { beforeAll, expect, test } from "vitest";
import { onEachHost, type Host } from "./support/leave-world.ts";

const ONE_AT_A_TIME =
  "its parent's rows go one at a time, and a lookup is one scan of a small table";
const NARROWER =
  "a narrower index (org_id and the parent's id) serves it, and the audience adds no rows";

/** The keys with no index of their own columns, and why each is left. */
const UNLED: Record<string, string> = {
  // The parent is a person's row, which is never deleted, or an audience.
  audiences_org_id_owner_id_fkey: ONE_AT_A_TIME,
  credentials_org_id_principal_id_fkey: ONE_AT_A_TIME,
  invitations_org_id_created_by_fkey: ONE_AT_A_TIME,
  project_choices_org_id_audience_id_fkey: ONE_AT_A_TIME,
  // The parent is a project's record, which goes one at a time when nothing holds it.
  project_choices_org_id_project_fkey: ONE_AT_A_TIME,
  project_names_org_id_project_fkey: ONE_AT_A_TIME,
  sessions_org_id_project_fkey: ONE_AT_A_TIME,
  // Rows that go with a fact or a task, each served by an index that begins with org_id and the parent's id.
  confirmations_org_id_audience_id_fact_id_fkey: NARROWER,
  rulings_org_id_audience_id_fact_id_fkey: NARROWER,
  task_notes_org_id_audience_id_task_id_fkey: NARROWER,
  // `facts_by_successor` is partial on `superseded_by is not null`, which a lookup by it implies.
  facts_org_id_audience_id_superseded_by_fkey: "a partial index serves it",
  // A job is deleted when it is done: the table holds what is waiting, and a trial found no cost.
  outbox_org_id_audience_id_subject_fkey: "few rows",
};

onEachHost("the foreign keys", (open) => {
  let host: Host;
  beforeAll(() => {
    host = open();
  });

  test("each is led by an index of its own columns, but the named exceptions", async () => {
    const unled = await host.rows(`select c.conname as name from pg_constraint c
      where c.contype = 'f' and c.connamespace = current_schema()::regnamespace
        and not exists (
          select 1 from pg_index i
          where i.indrelid = c.conrelid and i.indpred is null and i.indisvalid
            and (string_to_array(i.indkey::text, ' ')::int2[])[1:cardinality(c.conkey)] @> c.conkey
            and (string_to_array(i.indkey::text, ' ')::int2[])[1:cardinality(c.conkey)] <@ c.conkey)
      order by 1`);
    const names = unled.map((row) => String(row.name));
    expect(names.filter((name) => !(name in UNLED))).toEqual([]);
    // An exception that has an index now is no exception: it is taken off the list.
    expect(Object.keys(UNLED).filter((name) => !names.includes(name))).toEqual([]);
  });
});
