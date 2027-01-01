/**
 * What a group's project says of itself goes through what a shared text goes through, its key's
 * owner part is allotted once even when groups are made at the same moment, and a group whose
 * name has nothing to make a key from is given one by its person.
 */
import { groupKey } from "@uketsugi/contracts";
import {
  addToGroup,
  createNamedProject,
  listProjects,
  makeGroup,
  type Caller,
} from "@uketsugi/core";
import { expect, test } from "vitest";
import { groupsWorld } from "./groups-world.ts";
import { describeUseCases } from "./use-case-world.ts";

describeUseCases("a group's project's own words and key", (w) => {
  const s = groupsWorld(w);
  let made = 0;

  async function groupOf(name: string): Promise<Caller> {
    await makeGroup(s.ports, s.ann, { name });
    await addToGroup(s.ports, s.ann, name, { person: s.ann.principalId });
    return s.again(s.ann);
  }
  const make = (ann: Caller, group: string, extra: Record<string, unknown>) =>
    createNamedProject(s.ports, ann, { slug: `p${(made += 1)}`, group, ...extra });

  test.each([
    ["a key", { name: "Key AKIAQ3Z7XK2P2LM4TW6R" }, /secret|private data/],
    ["a password in the line", { about: "password = Tr0ub4dor&3xyz" }, /secret|private data/],
    ["two lines", { about: "line1\nline2" }, /one line/],
    ["a phone number", { about: "Call 415-555-2671" }, /phone number or an e-mail address/],
    ["an address in the name", { name: "Ask ann@corp.io" }, /phone number or an e-mail address/],
  ])("%s is refused, and nothing is made", async (_, line, why) => {
    const ann = await groupOf(`Lines ${(made += 1)}`);
    const group = ann.groups.at(-1)?.name ?? "";
    const before = (await listProjects(s.ports, ann)).projects.length;
    await expect(make(ann, group, line)).rejects.toThrow(why);
    expect((await listProjects(s.ports, ann)).projects).toHaveLength(before);
  });

  test("a secret is refused even when the form says everybody sees the line", async () => {
    const ann = await groupOf(`Lines ${(made += 1)}`);
    const group = ann.groups.at(-1)?.name ?? "";
    await expect(
      make(ann, group, { about: "password = Tr0ub4dor&3xyz", shown_to_group: true }),
    ).rejects.toThrow(/secret|private data/);
  });

  test("a contact is kept when the form says that everybody in the group sees the line", async () => {
    const ann = await groupOf(`Lines ${(made += 1)}`);
    const group = ann.groups.at(-1)?.name ?? "";
    const project = await make(ann, group, {
      about: "Ask Joe: 415-555-2671",
      shown_to_group: true,
    });
    expect(project.about).toBe("Ask Joe: 415-555-2671");
  });

  test("groups made at the same moment, with names of one form, get different owner parts", async () => {
    const names = ["Rc one", "rc-one", "RC one!", "rc.one", "rc_one", "Rc/one"].map((name) =>
      `${name} ${""}`.trim(),
    );
    let ann: Caller = s.ann;
    for (const name of names) ann = await groupOf(`${name}`);
    const keys = await Promise.all(names.map((name, n) => make(ann, name, { slug: `race-${n}` })));
    const owners = keys.map((project) => project.key.split("/")[0]);
    expect(new Set(owners).size).toBe(names.length);
    expect(owners.filter((owner) => owner === "rc-one")).toHaveLength(1);
  });

  test("a name with no Latin letters or digits needs the person's short name, which then is the group's", async () => {
    const ann = await groupOf(`日本の家 ${(made += 1)}`.replace(/ \d+$/, "") + `${"　"}`.trim());
    const group = ann.groups.at(-1)?.name ?? "";
    const listed = await listProjects(s.ports, ann);
    expect(listed.owners).toContainEqual({ group, owner: null });
    await expect(make(ann, group, {})).rejects.toThrow(/no letters or digits/);
    const first = await make(ann, group, { owner: "Our House", slug: "plans" });
    // The key the form shows is `groupKey`, the same function the server uses.
    expect(first.key).toBe(groupKey("Our House", "plans"));
    expect(first.key).toMatch(/^our-house\//);
    const next = await make(ann, group, { owner: "other" });
    expect(next.key.split("/")[0]).toBe("our-house");
    expect((await listProjects(s.ports, ann)).owners).toContainEqual({
      group,
      owner: "our-house",
    });
  });

  test("the list says before the first project what its key will begin with", async () => {
    const ann = await groupOf("Smith household");
    const group = ann.groups.at(-1)?.name ?? "";
    const { owners } = await listProjects(s.ports, ann);
    expect(owners).toContainEqual({ group, owner: "smith-household" });
    const project = await make(ann, group, { slug: "kitchen" });
    expect(project.key).toBe("smith-household/kitchen");
  });
});
