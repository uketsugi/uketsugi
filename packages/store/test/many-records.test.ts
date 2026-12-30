/**
 * A person with more than 65,535 facts and tasks (the most a statement can bind as one parameter
 * each) can still delete a project, delete the account and share a project, on both engines: the
 * ids of a person's whole output are one array, not a parameter apiece.
 */
import { DELETE_ACCOUNT_WORDS } from "@uketsugi/contracts";
import { deleteAccount } from "@uketsugi/core";
import { targetOf } from "@uketsugi/testkit";
import { beforeAll, expect, test } from "vitest";
import { onEachHost, organizationOfThree, type Host } from "./support/leave-world.ts";

const MANY = 66_000;
const PROJECT = "github.com/acme/very-many";

let made = 0;

onEachHost("a person who stored very many notes", (open) => {
  let host: Host;
  beforeAll(() => {
    host = open();
  });

  /** Bob, with `MANY` facts and `MANY` tasks of his own in a project. */
  async function bob() {
    made += 1;
    const s = await organizationOfThree(host.store, 9700 + made, `-m${made}`);
    const caller = (await host.store.directory.callerOf(s.bob.orgId, s.bob.principalId)) ?? s.bob;
    const { orgId: org, principalId: person, privateAudienceId: audience } = caller;
    await host.rows(`insert into facts (org_id, id, audience_id, project, claim, status, author,
        content_hash, claim_hash, created_at, updated_at)
      select '${org}', gen_random_uuid(), '${audience}', '${PROJECT}', 'Note ' || n, 'unconfirmed',
        '${person}', '\\x00', '\\x00', now(), now()
      from generate_series(1, ${MANY}) n`);
    await host.rows(`insert into tasks (org_id, id, audience_id, project, title, state, version,
        tracked, publisher, created_at, updated_at)
      select '${org}', gen_random_uuid(), '${audience}', '${PROJECT}', 'Task ' || n, 'open', 1,
        false, '${person}', now(), now()
      from generate_series(1, ${MANY}) n`);
    // What autovacuum does soon enough on a server: without it a delete of this many plans a scan per row.
    await host.rows("analyze facts");
    await host.rows("analyze tasks");
    return { s, caller };
  }

  const left = async (org: string, table: string) =>
    Number(
      (await host.rows(`select count(*)::int as n from ${table} where org_id = '${org}'`))[0]?.n,
    );

  test("deletes the project", async () => {
    const { s, caller } = await bob();
    const at = s.clock.now();
    const gone = await host.store.unit(targetOf(caller, at), (unit) => unit.forgetProject(PROJECT));
    expect(gone).toMatchObject({ facts: MANY, tasks: MANY });
    expect(await left(caller.orgId, "facts")).toBe(0);
    expect(await left(caller.orgId, "tasks")).toBe(0);
  });

  test("deletes the account", async () => {
    const { s, caller } = await bob();
    const erased = await deleteAccount(s.ports, caller, { confirm: DELETE_ACCOUNT_WORDS });
    expect(erased).toMatchObject({ facts: MANY, tasks: MANY });
    expect(await left(caller.orgId, "facts")).toBe(0);
  });

  test("shares the project with a group", async () => {
    const { s, caller } = await bob();
    const everyone = caller.groups.find((group) => group.name === "everyone")?.id ?? "";
    const target = targetOf(caller, s.clock.now());
    const ids = async (table: string) =>
      (
        await host.rows(
          `select id from ${table} where org_id = '${caller.orgId}' and audience_id = '${caller.privateAudienceId}'`,
        )
      ).map((row) => String(row.id));
    const [facts, tasks] = [await ids("facts"), await ids("tasks")];
    await host.store.unit(target, async (unit) => {
      await unit.on(everyone);
      await unit.move({ from: caller.privateAudienceId, to: everyone, facts, tasks });
    });
    const moved = await host.rows(
      `select count(*)::int as n from facts where org_id = '${caller.orgId}' and audience_id = '${everyone}'`,
    );
    expect(moved[0]?.n).toBe(MANY);
  });
});
