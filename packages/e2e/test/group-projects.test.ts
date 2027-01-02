/**
 * Projects a group owns, `<owner>/<slug>`: made on the dashboard by a person of the group, named
 * and seen only by its people, a wall like every named project, shared as a repository's is, and
 * the place a folder or `me/<slug>` is joined into.
 */
import {
  addToGroup,
  createNamedProject,
  deleteProject,
  factDetail,
  joinProjects,
  listProjects,
  makeGroup,
  removeFromGroup,
  showFact,
  type Caller,
} from "@uketsugi/core";
import { expect, test } from "vitest";
import { groupsWorld } from "./groups-world.ts";
import { TESTIMONY } from "./sharing-world.ts";
import { describeUseCases } from "./use-case-world.ts";

describeUseCases("a project a group owns", (w) => {
  const s = groupsWorld(w);
  let made = 0;
  const next = () => (made += 1);

  /** A group of Ann and Bob, named as a person might, and Ann and Bob as they stand in it. */
  async function household() {
    const name = `Household ${next()}`;
    await makeGroup(s.ports, s.ann, { name });
    for (const person of [s.ann, s.bob]) {
      await addToGroup(s.ports, s.ann, name, { person: person.principalId });
    }
    return { name, ann: await s.again(s.ann), bob: await s.again(s.bob) };
  }
  const create = (
    who: Caller,
    group: string,
    slug: string,
    extra: { name?: string; about?: string } = {},
  ) => createNamedProject(s.ports, who, { slug, group, ...extra });
  const keysOf = async (who: Caller) =>
    (await listProjects(s.ports, who)).projects.map((project) => project.key);
  const claimsIn = async (who: Caller, project: string, query: string) =>
    (await s.calls(who, project)("search_facts", { query })).facts.map((fact) => fact.claim);

  test("a person of the group makes it with a name and a line; its people see it and nobody else does", async () => {
    const { name, ann, bob } = await household();
    const made = await create(ann, name, "groceries", {
      name: "Groceries",
      about: "What the house needs from the shop",
    });
    expect(made.key).toMatch(/^household-\d+\/groceries$/);
    expect(made).toMatchObject({
      kind: "named",
      name: "Groceries",
      owned_by: name,
      about: "What the house needs from the shop",
    });
    for (const who of [ann, bob]) expect(await keysOf(who)).toContain(made.key);
    expect(await keysOf(s.cy)).not.toContain(made.key);

    // Nor can Cy name it, make one under it or learn that it is there from a refusal.
    await expect(create(s.cy, name, "other")).rejects.toThrow(/not in a group called/);
    // The refusal echoes the name sent, which teaches nothing: it is the same for a name nobody made.
    const refusal = async (key: string) =>
      JSON.stringify(
        await s
          .calls(s.cy, key)("search_facts", { query: "groceries" })
          .catch((error: unknown) => String(error)),
      )
        .split(key)
        .join("<name>");
    const nobody = "nobody-made/groceries";
    expect(await refusal(made.key)).toBe(await refusal(nobody));
  });

  test("an agent cannot make one: a call that names a group's project that was not made is refused", async () => {
    const { name, ann } = await household();
    const key = `${name.toLowerCase().replace(" ", "-")}/never-made`;
    const result = await s
      .calls(ann, key)("publish_fact", { claim: "x", citations: TESTIMONY })
      .catch((error: unknown) => String(error));
    expect(JSON.stringify(result)).toMatch(/project/);
    expect(await keysOf(ann)).not.toContain(key);
  });

  test("the owner part is made from the group's name once and kept; two names of one form get two owners; a slug is made once", async () => {
    const one = await makeGroup(s.ports, s.ann, { name: `Research ${next()} Group!` });
    const two = await makeGroup(s.ports, s.ann, { name: `research-${made} group` });
    for (const group of [one, two]) {
      await addToGroup(s.ports, s.ann, group.group.name, { person: s.ann.principalId });
    }
    const ann = await s.again(s.ann);
    const first = await create(ann, one.group.name, "reading");
    const second = await create(ann, two.group.name, "reading");
    const again = await create(ann, one.group.name, "papers");
    const owner = (key: string) => key.split("/")[0];
    expect(owner(first.key)).toBe(`research-${made}-group`);
    expect(owner(second.key)).toBe(`research-${made}-group-2`);
    expect(owner(again.key)).toBe(owner(first.key));
    await expect(create(ann, one.group.name, "reading")).rejects.toThrow(/already exists/);
  });

  test("it is a wall: a member's folders and me do not read it, and it reads neither", async () => {
    const { name, ann, bob } = await household();
    const { key } = await create(ann, name, "trip");
    const folder = `file://sandbox/home/ann/wall-${next()}`;
    const store = (who: Caller, project: string, claim: string) =>
      s.calls(who, project)("publish_fact", { claim, citations: TESTIMONY });
    await store(ann, key, "The ferry to Porto leaves at nine on the zebra pier");
    await store(ann, folder, "The zebra pier ferry tickets are in the blue folder");
    await store(ann, "me", "Ann prefers the zebra pier window seat on ferries");
    await store(bob, key, "Bob booked the zebra pier ferry for Friday");
    await store(bob, `file://sandbox/home/bob/wall-${made}`, "Bob's own zebra pier ferry note");
    await store(bob, "me", "Bob's me zebra pier ferry note");

    for (const from of [folder, "me"]) {
      const found = await claimsIn(ann, from, "zebra pier ferry");
      expect(found.join("|")).not.toMatch(/Porto|Bob/);
    }
    expect(await claimsIn(ann, key, "zebra pier ferry")).toEqual([
      "The ferry to Porto leaves at nine on the zebra pier",
    ]);
    // Bob's own, in his folders and me, are his alone and not read there either.
    expect(await claimsIn(bob, key, "zebra pier ferry")).toEqual([
      "Bob booked the zebra pier ferry for Friday",
    ]);
  });

  test("each person's choice is theirs, a fact held back in a repository is held back here, and it is shared with the group alone", async () => {
    const { name, ann, bob } = await household();
    const { key } = await create(ann, name, "budget");
    const said = { kind: "person", who: "Ann", quote: "the cap is a thousand a month" };
    const made = await s.calls(ann, key)("publish_fact", {
      claim: "The budget cap is one thousand a month",
      citations: [said],
    });
    // Nothing is shared until each person chooses, and a person's word is held back as in a repository.
    expect(made.audience).toBe("private");
    await expect(s.choose(ann, key, "everyone")).rejects.toThrow(/belongs to/);
    await s.choose(ann, key);
    const { showing } = await factDetail(s.ports, ann, made.id);
    expect(showing).toMatchObject({ state: "offer", group: name });
    await showFact(s.ports, ann, made.id, { token: showing?.token ?? "" });
    // Bob chooses for what he writes; what Ann shows is read by the group's people.
    expect(await claimsIn(bob, key, "budget cap")).toEqual([
      "The budget cap is one thousand a month",
    ]);
    expect(await claimsIn(s.cy, key, "budget cap").catch(() => [])).toEqual([]);
  });

  test("a folder, and me/<slug>, join into it with everything in them; me itself does not; a stranger cannot", async () => {
    const { name, ann } = await household();
    const { key } = await create(ann, name, "garden");
    const folder = `file://sandbox/home/ann/join-${next()}`;
    const own = await createNamedProject(s.ports, ann, { slug: `seeds-${made}` });
    const call = (project: string, claim: string) =>
      s.calls(ann, project)("publish_fact", { claim, citations: TESTIMONY });
    await call(folder, "Tomatoes go in the south bed in april");
    await call(folder, "A fact restated here from another folder about the compost");
    await call(own.key, "The seed order closes on the third");

    const joined = await joinProjects(s.ports, ann, { from: folder, into: key });
    expect(joined).toMatchObject({ into: key, facts: 2 });
    expect(await joinProjects(s.ports, ann, { from: own.key, into: key })).toMatchObject({
      facts: 1,
    });
    expect(await claimsIn(ann, key, "tomatoes south bed")).toEqual([
      "Tomatoes go in the south bed in april",
    ]);
    await expect(joinProjects(s.ports, ann, { from: "me", into: key })).rejects.toThrow(
      /cannot be joined into a group's project/,
    );
    await expect(
      joinProjects(s.ports, s.cy, { from: `file://sandbox/home/cy/x-${made}`, into: key }),
    ).rejects.toThrow();
  });

  test("a person taken out of the group cannot name its projects, and has them again when put back", async () => {
    const { name, ann, bob } = await household();
    const { key } = await create(ann, name, "rota");
    await s.calls(bob, key)("publish_fact", {
      claim: "Bob does the rota on odd weeks",
      citations: TESTIMONY,
    });
    expect(await keysOf(bob)).toContain(key);

    await removeFromGroup(s.ports, ann, name, bob.principalId, false);
    const gone = await s.again(bob);
    // Its name is closed to them; the page lists it only as theirs to see, export and delete.
    expect(
      (await listProjects(s.ports, gone)).projects.find((one) => one.key === key),
    ).toMatchObject({
      left_group: name,
    });
    expect(await claimsIn(gone, key, "rota odd weeks").catch(() => [])).toEqual([]);

    await addToGroup(s.ports, ann, name, { person: bob.principalId });
    const back = await s.again(bob);
    expect(await keysOf(back)).toContain(key);
    expect(await claimsIn(back, key, "rota odd weeks")).toEqual(["Bob does the rota on odd weeks"]);
  });

  test("one person deleting what they hold in it leaves it to the group", async () => {
    const { name, ann, bob } = await household();
    const { key } = await create(ann, name, "keep");
    await deleteProject(s.ports, ann, { project: key });
    expect(await keysOf(bob)).toContain(key);
    expect(await keysOf(ann)).toContain(key);
  });
});
