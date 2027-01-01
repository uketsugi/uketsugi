/**
 * A member leaving a group by themselves: it ends as being taken out of it does, and the one
 * person who cannot leave a group with others in it is told how.
 */
import {
  addToGroup,
  createNamedProject,
  handOver,
  leaveGroup,
  listGroups,
  listProjects,
  makeGroup,
  removeFromGroup,
  ToolFailure,
  type Caller,
} from "@uketsugi/core";
import { expect, test } from "vitest";
import { groupsWorld } from "./groups-world.ts";
import { TESTIMONY } from "./sharing-world.ts";
import { describeUseCases } from "./use-case-world.ts";

describeUseCases("a member leaving a group", (w) => {
  const s = groupsWorld(w);
  let made = 0;

  /** A group of Ann and Bob with a project of its own, Bob having written a fact in it. */
  async function household() {
    made += 1;
    const name = `Flat ${made}`;
    await makeGroup(s.ports, s.ann, { name });
    for (const person of [s.ann, s.bob]) {
      await addToGroup(s.ports, s.ann, name, { person: person.principalId });
    }
    const ann = await s.again(s.ann);
    const bob = await s.again(s.bob);
    const { key } = await createNamedProject(s.ports, ann, { slug: "bins", group: name });
    await s.calls(bob, key)("publish_fact", {
      claim: "The bins go out on Thursday night",
      citations: TESTIMONY,
    });
    return { name, key, ann, bob };
  }
  const refusal = (who: Caller, key: string) =>
    s
      .calls(who, key)("search_facts", { query: "bins" })
      .then(() => "answered")
      .catch((error: unknown) => String(error));

  test("they are out of it as if taken out: the project is closed to them, what they wrote is theirs to see, and the others are as they were", async () => {
    const left = await household();
    const taken = await household();

    const groups = await leaveGroup(s.ports, left.bob, left.name);
    await removeFromGroup(s.ports, taken.ann, taken.name, taken.bob.principalId, false);

    expect(groups.groups.map((group) => group.name)).not.toContain(left.name);
    const bob = await s.again(s.bob);
    expect(bob.groups.map((group) => group.name)).not.toContain(left.name);
    expect(bob.groups.map((group) => group.name)).not.toContain(taken.name);
    const told = await refusal(bob, left.key);
    expect(told).toContain(`You are no longer in the group ${left.name}`);
    const alike = (text: string, one: { name: string; key: string }) =>
      text.replaceAll(one.key, "KEY").replaceAll(one.name, "NAME");
    expect(alike(told, left)).toBe(alike(await refusal(bob, taken.key), taken));
    const mine = (await listProjects(s.ports, bob)).projects;
    expect(mine.find((one) => one.key === left.key)).toMatchObject({
      left_group: left.name,
      facts: 1,
    });
    // The others still read it, with Bob listed no more.
    const ann = await s.again(s.ann);
    const view = (await listGroups(s.ports, ann)).groups.find((group) => group.name === left.name);
    expect(view?.members.map((member) => member.id)).toEqual([ann.principalId]);
    expect(await refusal(ann, left.key)).toBe("answered");
  });

  test("it can be undone only by the administrator, who puts them back", async () => {
    const { name, key, ann, bob } = await household();
    await leaveGroup(s.ports, bob, name);

    await addToGroup(s.ports, ann, name, { person: bob.principalId });

    expect(await refusal(await s.again(s.bob), key)).toBe("answered");
  });

  test("the administrator cannot leave a group with others in it, is told to hand the organization on, and can leave once they have", async () => {
    const { name, ann, bob } = await household();

    await expect(leaveGroup(s.ports, ann, name)).rejects.toThrow(
      `You made this organization, so you cannot leave ${name} while others are in it.`,
    );
    const told = await leaveGroup(s.ports, ann, name).catch((error: unknown) => error);
    expect(told).toBeInstanceOf(ToolFailure);
    expect((told as ToolFailure).text.next).toContain("Hand the organization to another");
    expect((await s.again(s.ann)).groups.map((group) => group.name)).toContain(name);

    await handOver(s.ports, ann, { person: bob.principalId });
    await leaveGroup(s.ports, await s.again(s.ann), name);
    expect((await s.again(s.ann)).groups.map((group) => group.name)).not.toContain(name);
    // Put the organization back as the other cases find it.
    await handOver(s.ports, await s.again(s.bob), { person: ann.principalId });
  });

  test("the administrator alone in a group may leave it", async () => {
    made += 1;
    const name = `Alone ${made}`;
    await makeGroup(s.ports, s.ann, { name });
    await leaveGroup(s.ports, await s.again(s.ann), name);
    expect((await s.again(s.ann)).groups.map((group) => group.name)).not.toContain(name);
  });

  test("everyone cannot be left this way, and a group one is not in is answered as one nobody made", async () => {
    const { name } = await household();

    await expect(leaveGroup(s.ports, await s.again(s.bob), "everyone")).rejects.toThrow(
      "every person's own group",
    );
    const never = await leaveGroup(s.ports, await s.again(s.cy), name).catch((e: unknown) =>
      String(e),
    );
    expect(never).toContain(`You are not in a group called ${name}`);
    const nobody = await leaveGroup(s.ports, await s.again(s.cy), "Nobody made").catch(
      (e: unknown) => String(e),
    );
    expect(nobody).toContain("You are not in a group called Nobody made");
  });
});
