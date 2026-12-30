/**
 * What the model step cost is summed past what a 4-byte integer holds: three rows of a thousand
 * million tokens are three thousand million, for the server and for an organization and a person.
 */
import { beforeAll, expect, test } from "vitest";
import { onEachHost, organizationOfThree, type Host } from "./support/leave-world.ts";

onEachHost("the model step's spend, summed", (open) => {
  let host: Host;
  beforeAll(() => {
    host = open();
  });

  test("a window above 2,147,483,647 tokens is a number, not an error", async () => {
    const s = await organizationOfThree(host.store, 9900, "-spend");
    const { orgId, principalId } = s.bob;
    for (let row = 0; row < 3; row += 1) {
      await host.rows(`insert into model_spend (org_id, at, tokens, principal_id)
        values ('${orgId}', now(), 1000000000, '${principalId}')`);
    }
    const since = new Date(Date.now() - 24 * 3_600_000);
    expect(await host.store.sessions.spentSince(since)).toBeGreaterThanOrEqual(3_000_000_000);
    expect(await host.store.sessions.spentBy(orgId, principalId, since)).toEqual({
      organization: 3_000_000_000,
      person: 3_000_000_000,
    });
  });
});
