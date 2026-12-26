/**
 * A project shared with a named group is deleted, and a person leaves, whichever of the person's
 * groups has the smaller id: the order of two ids is nobody's reason to be unable to.
 */
import { DELETE_ACCOUNT_WORDS } from "@uketsugi/contracts";
import {
  addToGroup,
  chooseTreatment,
  deleteAccount,
  deleteProject,
  leaveTeam,
  removeFromGroup,
  makeGroup,
} from "@uketsugi/core";
import { beforeAll, expect, test } from "vitest";
import { onEachHost, organizationOfThree, type Host } from "./support/leave-world.ts";

const SHARED = "github.com/acme/ordered-groups";
let made = 0;

onEachHost("a person's groups, in either order of their ids", (open) => {
  let host: Host;
  beforeAll(() => {
    host = open();
  });

  /** Bob is in two groups made in this order, so that the first has the smaller id, and shares a project with `shareWith`. */
  async function bobSharing(shareWith: "alpha" | "beta") {
    made += 1;
    const s = await organizationOfThree(host.store, 4200 + made, `-g${made}`);
    for (const name of ["alpha", "beta"]) {
      await makeGroup(s.ports, s.ann, { name });
      await addToGroup(s.ports, s.ann, name, { person: s.bob.principalId });
    }
    const bob = (await host.store.directory.callerOf(s.bob.orgId, s.bob.principalId)) ?? s.bob;
    const ids = bob.groups.filter((g) => g.name !== "everyone").map((g) => g.id);
    expect(ids[0]! < ids[1]!, "alpha has the smaller id").toBe(true);
    await s.calls(bob, SHARED)("publish_fact", { claim: `Bob ${made}`, citations: "a.ts:1" });
    await chooseTreatment(
      s.ports,
      bob,
      { project: SHARED, treatment: "shared", group: shareWith },
      "",
    );
    return { s, bob };
  }

  for (const group of ["alpha", "beta"] as const) {
    test(`a project shared with ${group}, the group of the ${group === "alpha" ? "smaller" : "larger"} id, is deleted`, async () => {
      const { s, bob } = await bobSharing(group);
      await deleteProject(s.ports, bob, { project: SHARED });
      expect(
        await host.rows(`select 1 from facts where author = '${bob.principalId}'`),
      ).toHaveLength(0);
    });

    test(`the administrator takes out a person whose project is shared with ${group}`, async () => {
      const { s, bob } = await bobSharing(group);
      const ann = (await host.store.directory.callerOf(s.ann.orgId, s.ann.principalId)) ?? s.ann;
      await removeFromGroup(s.ports, ann, "everyone", bob.principalId, true);
    });

    test(`a person with a project shared with ${group} leaves, and deletes the account`, async () => {
      const { s, bob } = await bobSharing(group);
      const now = await leaveTeam(s.ports, bob);
      await deleteAccount(s.ports, now, { confirm: DELETE_ACCOUNT_WORDS });
    });
  }
});
