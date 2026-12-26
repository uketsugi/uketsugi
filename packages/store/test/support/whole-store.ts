import { column } from "./catalog.ts";
import type { Host } from "./leave-world.ts";

/** A text that is the same while nothing anywhere in the store changed: every table, in whatever order its rows are held. */
export async function wholeStore(host: Host): Promise<string> {
  const tables = await column(
    host,
    "select table_name as v from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1",
  );
  const parts: string[] = [];
  for (const table of tables) {
    const [row] = await host.rows(
      `select md5(coalesce(string_agg(t::text, ',' order by t::text), '')) as h, count(*) as n from "${table}" t`,
    );
    parts.push(`${table}:${String(row?.n)}:${String(row?.h)}`);
  }
  return parts.join("\n");
}
