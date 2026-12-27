/**
 * What the dashboard says of how long each kind of record is kept names every table the store
 * makes: a table added later is placed under a line of `RETENTION`, or this test fails and the
 * person is not left unaware of what is kept about them.
 */
import { KEPT_UNDER, RETENTION } from "@uketsugi/contracts";
import { beforeAll, expect, test } from "vitest";
import { onEachHost, type Host } from "./support/leave-world.ts";

/** The tables that hold nothing of a person: which embedding model the vectors were made with. */
const NOTHING_OF_A_PERSON = ["embedding_model"];

onEachHost("what is kept", (open) => {
  let host: Host;
  beforeAll(() => {
    host = open();
  });

  test("every table of the store is kept under a line the dashboard says, and every line names a kind that exists", async () => {
    const rows = await host.rows(`select table_name as t from information_schema.tables
      where table_schema = 'public' and table_type = 'BASE TABLE' and table_name not like '%migration%'
      order by 1`);
    const tables = rows.map((row) => String(row.t)).filter((t) => !NOTHING_OF_A_PERSON.includes(t));
    expect(Object.keys(KEPT_UNDER).sort()).toEqual(tables.sort());
    const said = new Set<string>(RETENTION.map((row) => row.what));
    for (const [table, what] of Object.entries(KEPT_UNDER)) {
      expect(said.has(what), `${table} is kept under "${what}", which the list does not say`).toBe(
        true,
      );
    }
  });
});
