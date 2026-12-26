/** What the catalog says of the schema, and a way to find in every table what a person had. */
import type { Host } from "./leave-world.ts";

/** Every table that has an `org_id`, with its columns that can hold an id or a key. */
export async function idColumns(host: Host): Promise<Map<string, string[]>> {
  const rows = await host.rows(`select table_name as t, column_name as c, data_type as d
    from information_schema.columns
    where table_schema = 'public' and table_name in (
      select table_name from information_schema.columns
      where table_schema = 'public' and column_name = 'org_id')
    order by 1, ordinal_position`);
  const tables = new Map<string, string[]>();
  for (const row of rows) {
    const columns = tables.get(String(row.t)) ?? [];
    if (row.d === "uuid" || row.d === "text") columns.push(String(row.c));
    tables.set(String(row.t), columns);
  }
  return tables;
}

const list = (values: readonly string[]) =>
  `array[${values.map((v) => `'${v}'`).join(",")}]::text[]`;

/** For each table, how many rows of the organization have any id or key column equal to one of `needles`. */
export async function holding(
  host: Host,
  org: string,
  needles: readonly string[],
): Promise<Record<string, number>> {
  const found: Record<string, number> = {};
  for (const [table, columns] of await idColumns(host)) {
    const tests = columns.map((column) => `${column}::text = any(${list(needles)})`);
    const [row] = await host.rows(
      `select count(*)::int as n from ${table} where org_id = '${org}' and (${tests.join(" or ")})`,
    );
    if (Number(row?.n) > 0) found[table] = Number(row?.n);
  }
  return found;
}

export async function column(host: Host, statement: string): Promise<string[]> {
  return (await host.rows(statement)).map((row) => String(row.v));
}
