/**
 * The join takes the lower of its two `principals` rows first, the person's or the team's
 * administrator's, whichever has the lower `(org_id, id)`. Two joins that cross each other take the
 * two rows in the same order, and so cannot wait for each other. The race tests cannot show a
 * reversed order (one statement takes both, with no window between them); this one holds the
 * higher row in another connection, lets the join start, and asks with NOWAIT whether the join
 * already holds the lower.
 */
import { joinTeam } from "@uketsugi/core";
import { eventually, TEST_POSTGRES_URL } from "@uketsugi/testkit";
import pg from "pg";
import { expect, test } from "vitest";
import { organizationOfThree, serverHost } from "./support/leave-world.ts";

interface Row {
  readonly org_id: string;
  readonly id: string;
}

const key = (row: Row): string => `${row.org_id}/${row.id}`;
const LOCK_NOT_AVAILABLE = "55P03";

test.runIf(TEST_POSTGRES_URL !== "")(
  "the join takes the lower of the person's and the administrator's rows first",
  async () => {
    const host = await serverHost();
    const url = new URL(TEST_POSTGRES_URL);
    url.pathname = `/${host.database}`;
    const holder = new pg.Client({ connectionString: url.href });
    const probe = new pg.Client({ connectionString: url.href });
    try {
      const s = await organizationOfThree(host.store, 2100, "-ord");
      const dan = await s.signIn("dan-ord");
      const link = await s.invite();
      const [admin] = (await host.rows(
        `select org_id, id from principals where org_id = '${s.ann.orgId}' and administrator`,
      )) as unknown as Row[];
      const person: Row = { org_id: dan.orgId, id: dan.principalId };
      if (admin === undefined) throw new Error("the team has no administrator");
      const [low, high] = key(person) < key(admin) ? [person, admin] : [admin, person];
      await Promise.all([holder.connect(), probe.connect()]);
      await holder.query("begin");
      await holder.query("select 1 from principals where org_id = $1 and id = $2 for update", [
        high.org_id,
        high.id,
      ]);
      const joining = joinTeam(s.ports, dan, { invitation: link, name: "dan" });
      joining.catch(() => undefined);
      await eventually(async () => {
        const [waiting] = await host.rows(
          `select count(*)::int as n from pg_stat_activity
           where datname = '${host.database}' and wait_event_type = 'Lock'
             and query ilike '%from principals%for update%'`,
        );
        expect(Number(waiting?.n)).toBeGreaterThan(0);
      });
      const heldByJoin = await probe
        .query("select 1 from principals where org_id = $1 and id = $2 for update nowait", [
          low.org_id,
          low.id,
        ])
        .then(
          () => false,
          (error: { code?: string }) => error.code === LOCK_NOT_AVAILABLE,
        );
      await holder.query("rollback");
      await joining;
      expect(heldByJoin, "the join holds the lower row while it waits for the higher").toBe(true);
    } finally {
      await Promise.all([holder.end().catch(() => undefined), probe.end().catch(() => undefined)]);
      await host.close();
    }
  },
  120_000,
);
