/**
 * An administrator can add themselves to any group and read what is shared there, earlier things
 * included. The people already in the group are shown it where they look at the group: who was
 * added, by whom and when, and nobody is mailed.
 */
import { addToGroup, deleteAccount, handOver, listGroups, makeGroup } from "@uketsugi/core";
import { DELETE_ACCOUNT_WORDS } from "@uketsugi/contracts";
import { expect, test } from "vitest";
import { groupsWorld } from "./groups-world.ts";
import { describeUseCases } from "./use-case-world.ts";

describeUseCases("who the administrator put in a group is shown to the group", (w) => {
  const s = groupsWorld(w);

  test("a person added to a group, and an administrator who added themselves, are shown to the people already there, by whom and when", async () => {
    const ann = await s.again(s.ann);
    await makeGroup(s.ports, ann, { name: "ops" });
    await addToGroup(s.ports, ann, "ops", { person: s.cy.principalId });
    const before = (await listGroups(s.ports, await s.again(s.cy))).groups.find(
      (group) => group.name === "ops",
    );
    // The first addition is Cy's own, by Ann, and is on view to Cy.
    expect(before?.additions?.map((one) => [one.person.name, one.by.name])).toEqual([
      ["cy", "ann"],
    ]);
    // Ann hands the organization to Bob, who is in no group of Ann's, and adds himself to ops.
    await handOver(s.ports, ann, { person: s.bob.principalId });
    const bob = await s.again(s.bob);
    await addToGroup(s.ports, bob, "ops", { person: bob.principalId });
    const seen = (await listGroups(s.ports, await s.again(s.cy))).groups.find(
      (group) => group.name === "ops",
    );
    // The world's clock does not move, so two additions of one moment are in no set order.
    expect(seen?.additions?.map((one) => `${one.person.name} by ${one.by.name}`).sort()).toEqual([
      "bob by bob",
      "cy by ann",
    ]);
    expect(seen?.additions?.every((one) => !Number.isNaN(Date.parse(one.at)))).toBe(true);
    // A group nobody was added to after it was made says nothing.
    const design = (await listGroups(s.ports, await s.again(s.cy))).groups.find(
      (group) => group.name === "everyone",
    );
    expect(design?.additions).toBeUndefined();
  });

  test("a person who added, or was added, and then deletes their account is named nowhere on the group's card", async () => {
    // After the first case Bob administers, Ann is a member, and ops holds cy (added by ann) and bob (by himself).
    const ops = async (who: typeof s.cy) =>
      (await listGroups(s.ports, await s.again(who))).groups.find((group) => group.name === "ops");
    await deleteAccount(s.ports, await s.again(s.ann), { confirm: DELETE_ACCOUNT_WORDS });
    const afterAdder = await ops(s.cy);
    expect(
      afterAdder?.additions?.map((one) => `${one.person.name} by ${one.by.name}`).sort(),
    ).toEqual(["bob by bob", "cy by deleted account (has left)"]);
    expect(JSON.stringify(afterAdder)).not.toContain('"ann"');
    await deleteAccount(s.ports, await s.again(s.cy), { confirm: DELETE_ACCOUNT_WORDS });
    const afterAdded = await ops(s.bob);
    expect(afterAdded?.additions?.map((one) => one.person.name)).toEqual(["bob"]);
    expect(JSON.stringify(afterAdded)).not.toMatch(/"(ann|cy)"/);
  });
});
