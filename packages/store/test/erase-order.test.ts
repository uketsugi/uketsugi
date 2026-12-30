/**
 * Two people who left the same two teams in opposite orders delete their accounts at once: each
 * takes the groups' heads of both teams, and a deletion that took them in the order the person left
 * would hold one team's while the other held the other's. The heads are taken in one list in the
 * order of their ids, as a join takes them, so both deletions are done.
 *
 * Only a server has two connections to cross on; the embedded store runs one thing at a time.
 */
import { joinTeam, leaveTeam, makeGroup, type Caller } from "@uketsugi/core";
import { expect, test } from "vitest";
import { describe } from "vitest";
import { TEST_POSTGRES_URL } from "@uketsugi/testkit";
import { organizationOfThree, serverHost, type People } from "./support/leave-world.ts";

/** Many groups in a team, so that taking their heads is long enough for the other deletion to be in the other team's. */
const GROUPS = 40;

describe.runIf(TEST_POSTGRES_URL !== "")("on a server", () => {
  test("accounts that left the same teams in opposite orders are both deleted", async () => {
    const host = await serverHost();
    try {
      const teams: People[] = [];
      for (const tag of ["-x", "-y"]) {
        const team = await organizationOfThree(host.store, 9800 + teams.length * 10, tag);
        for (let n = 0; n < GROUPS; n += 1)
          await makeGroup(team.ports, team.ann, { name: `g${n}` });
        teams.push(team);
      }
      const [x, y] = teams as [People, People];
      /** A person who joins each team in turn and leaves it. */
      const visiting = async (name: string, order: People[]): Promise<Caller> => {
        let person = await x.signIn(name);
        for (const team of order) {
          const joined = await joinTeam(team.ports, person, {
            invitation: await team.invite(),
            name,
          });
          person = await leaveTeam(team.ports, joined.caller);
        }
        return person;
      };
      const a = await visiting("visits-x-then-y", [x, y]);
      const b = await visiting("visits-y-then-x", [y, x]);
      // Each person left their first team first: the order the deletion went through teams in.
      for (const [person, first, second] of [
        [a, x, y],
        [b, y, x],
      ] as const) {
        for (const [team, when] of [
          [first, "2026-01-01"],
          [second, "2026-01-02"],
        ] as const) {
          await host.rows(
            `update principals set removed_at = '${when}' where org_id = '${team.ann.orgId}' and id = '${person.principalId}'`,
          );
        }
      }
      const at = new Date();
      const both = await Promise.all([
        host.store.directory.eraseAccount(a.orgId, a.principalId, at),
        host.store.directory.eraseAccount(b.orgId, b.principalId, at),
      ]);
      expect(both.map((erased) => erased !== null)).toEqual([true, true]);
    } finally {
      await host.close();
    }
  });
});
