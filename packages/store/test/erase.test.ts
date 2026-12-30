/** What an erased account's row holds: a hash of its subject and a name that names nobody. */
import { newSession } from "@uketsugi/core";
import { fakeUuid } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import { onEachHost } from "./support/leave-world.ts";

const SUBJECT = "https://issuer.example#a-provider-subject-4417";

/** On both engines: what erasing does is plain SQL, and a machine with no PostgreSQL server holds it too. */
onEachHost("an erased account", (open) => {
  test("keeps only a hash of the subject, which is still found and refused", async () => {
    const { store, rows } = open();
    const seed = {
      subject: SUBJECT,
      displayName: "a-provider-subject-4417",
      orgId: fakeUuid(0, 1),
      principalId: fakeUuid(0, 2),
      audienceId: fakeUuid(0, 3),
    };
    await store.directory.ensurePrincipal(seed);
    await store.directory.eraseAccount(seed.orgId, seed.principalId, new Date());
    // A deleted account is told from one an administrator removed: nothing of it can come back.
    expect(await store.directory.knownSubject(SUBJECT)).toEqual({
      orgId: seed.orgId,
      removed: true,
      deleted: true,
    });
    const text = JSON.stringify(await rows("select t::text as r from principals t"));
    expect(text).toContain("erased:");
    expect(text).toContain("deleted account");
    expect(text).not.toContain("4417");
  });

  test("takes the account's name off what its sessions cost and leaves the cost in the organization's total", async () => {
    const { store } = open();
    // Another organization than the first test's: both run on the one host.
    const org = fakeUuid(0, 101);
    const person = (n: number) => ({
      subject: `https://issuer.example#spender-${n}`,
      displayName: `spender-${n}`,
      orgId: org,
      principalId: fakeUuid(0, 110 + n),
      audienceId: fakeUuid(0, 120 + n),
    });
    // The first person of an organization runs it, and an account that runs a team is not erased.
    const [staying, leaving] = [person(1), person(2)];
    const at = new Date("2100-01-01T00:00:00Z");
    const since = new Date(at.getTime() - 60_000);
    for (const [n, who, tokens] of [
      [1, staying, 50],
      [2, leaving, 300],
    ] as const) {
      await store.directory.ensurePrincipal(who);
      const key = {
        orgId: org,
        principalId: who.principalId,
        clientName: "claude-code",
        conversationId: `c-${n}`,
        project: null,
      };
      const session = newSession(key, fakeUuid(1, n), null, at);
      await store.sessions.open(session);
      await store.sessions.spent(org, session.id, { input: tokens, output: 0 }, at);
    }
    await store.directory.eraseAccount(org, leaving.principalId, at);
    expect(await store.sessions.spentBy(org, staying.principalId, since)).toEqual({
      organization: 350,
      person: 50,
    });
    expect(await store.sessions.spentBy(org, leaving.principalId, since)).toEqual({
      organization: 350,
      person: 0,
    });
  });
});
