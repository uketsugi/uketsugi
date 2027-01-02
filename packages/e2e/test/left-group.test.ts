/**
 * Somebody taken out of a group: naming the group's project says that they are no longer in the
 * group and who can put them back, no list names the project as theirs, and what they wrote there
 * is still theirs to see, export and delete. To somebody who was never in the group nothing changes.
 */
import {
  addToGroup,
  deleteProject,
  exportMarkdown,
  exportMine,
  leaveGroup,
  listShowable,
  showFacts,
  listFacts,
  listProjects,
  projectContents,
  removeFromGroup,
  type Caller,
} from "@uketsugi/core";
import { expect, test } from "vitest";
import { groupsWorld } from "./groups-world.ts";
import { TESTIMONY } from "./sharing-world.ts";
import { describeUseCases } from "./use-case-world.ts";

describeUseCases("a person taken out of a group", (w) => {
  const s = groupsWorld(w);
  let made = 0;

  /** Ann (who runs the server), Bob and Cy; Ann and Bob in a group with a project, Bob having written two facts in it, one shown to the group. */
  async function leaver(how: "taken" | "left" = "taken", inGroup = false) {
    made += 1;
    const name = `Flat ${made}`;
    const { ann, key, ...people } = await s.flat(name, "bins");
    let { bob } = people;
    const said = { kind: "person", who: "Bob", quote: "the bins go out on Thursday night" };
    const kept = await s.calls(bob, key)("publish_fact", {
      claim: "The bins go out on Thursday night",
      citations: [said],
    });
    const shown = await s.calls(bob, key)("publish_fact", {
      claim: "The stopcock is under the sink",
      citations: TESTIMONY,
    });
    await s.choose(bob, key, inGroup ? name : undefined);
    // Shown, a fact is in the group's audience, which Bob's own does not hold once he is out.
    if (inGroup) {
      const { facts } = await listShowable(s.ports, bob, { project: key });
      const one = facts.find(
        (fact) => fact.showing.said.claim === "The bins go out on Thursday night",
      );
      await showFacts(s.ports, bob, {
        facts: [{ id: one?.id ?? "", token: one?.showing.token ?? "" }],
      });
    }
    if (how === "taken") await removeFromGroup(s.ports, ann, name, bob.principalId, false);
    else await leaveGroup(s.ports, await s.again(bob), name);
    bob = await s.again(bob);
    return { name, key, ann, bob, kept, shown };
  }
  const refusal = (who: Caller, key: string) =>
    s
      .calls(who, key)("search_facts", { query: "bins" })
      .then(() => "answered")
      .catch((error: unknown) => String(error));

  const claimsOnPage = async (who: Caller, key: string) =>
    (await listFacts(s.ports, who, { project: key, limit: 25 })).facts.map((fact) => fact.claim);

  test("naming the project says they are no longer in the group and who can put them back, and no list names it as theirs", async () => {
    const { key, name } = await leaver();

    const told = await refusal(s.bob, key);

    expect(told).toContain(`You are no longer in the group ${name}`);
    expect(told).toContain("Groups page");
    expect(told).not.toContain("project is required");
    expect(told).not.toContain("Your named projects");
    const other = await refusal(s.bob, "me/not-here");
    expect(other).not.toContain(key);
  });

  test("what they wrote is still theirs: listed on their page as the group's they are out of, exported and deleted from there", async () => {
    const { key, name, ann } = await leaver();
    const bob = await s.again(s.bob);

    const listed = (await listProjects(s.ports, bob)).projects.find((one) => one.key === key);
    expect(listed).toMatchObject({ left_group: name, facts: 2 });
    expect((await projectContents(s.ports, bob, { project: key })).facts).toBe(2);
    const exported = await exportMine(s.ports, bob);
    expect(
      exported.facts
        .filter((fact) => fact.project === key)
        .map((fact) => fact.claim)
        .sort(),
    ).toEqual(["The bins go out on Thursday night", "The stopcock is under the sink"]);
    expect(await claimsOnPage(bob, key)).toEqual(
      expect.arrayContaining(["The bins go out on Thursday night"]),
    );

    await deleteProject(s.ports, bob, { project: key });

    expect(
      (await listProjects(s.ports, await s.again(s.bob))).projects.map((one) => one.key),
    ).not.toContain(key);
    expect(
      (await exportMine(s.ports, await s.again(s.bob))).facts.filter(
        (fact) => fact.project === key,
      ),
    ).toEqual([]);
    expect(ann.groups.map((group) => group.name)).toContain(name);
  });

  /** The claims an export holds of one project, from its document. */
  const exportedClaims = async (who: Caller, project?: string) =>
    (await exportMarkdown(s.ports, who, project))
      .filter((file) => project === undefined || file.project === project)
      .flatMap((file) => [...file.content.matchAll(/^## (.*)$/gm)].map((one) => one[1]))
      .sort();

  test.each(["taken", "left"] as const)(
    "a person who was %s out of a group exports exactly what their page lists there, their own and nobody else's, and a colleague's export is as it was",
    async (how) => {
      const { key, name, ann } = await leaver(how, true);
      await s.choose(await s.again(ann), key, name);
      // Ann's fact is one the group reads: she shows it through the page's own act, so it is in the group's audience.
      await s.calls(ann, key)("publish_fact", {
        claim: "Ann keeps the spare key",
        citations: [{ kind: "person", who: "Ann", quote: "the spare key is with me" }],
      });
      const offered = (await listShowable(s.ports, await s.again(ann), { project: key })).facts;
      const hers = offered.find((fact) => fact.showing.said.claim === "Ann keeps the spare key");
      expect(hers).toBeDefined();
      await showFacts(s.ports, await s.again(ann), {
        facts: [{ id: hers?.id ?? "", token: hers?.showing.token ?? "" }],
      });
      const bob = await s.again(s.bob);
      const listed = (await claimsOnPage(bob, key)).sort();
      expect(listed).toEqual([
        "The bins go out on Thursday night",
        "The stopcock is under the sink",
      ]);
      expect(await exportedClaims(bob, key)).toEqual(listed);
      // The export of everything holds the same for that project, and the project is named once.
      expect(await exportedClaims(bob)).toEqual(expect.arrayContaining(listed));
      expect(JSON.stringify(await exportMarkdown(s.ports, bob))).not.toContain("spare key");
      // Ann, who is still in the group, exports what her own page lists.
      const annNow = await s.again(ann);
      const annPage = (await claimsOnPage(annNow, key)).sort();
      expect(annPage).toContain("Ann keeps the spare key");
      expect(await exportedClaims(annNow, key)).toEqual(annPage);
      // What Bob showed reaches her; what he kept does not.
      expect(annPage).toContain("The bins go out on Thursday night");
      expect(annPage).not.toContain("The stopcock is under the sink");
    },
  );

  test("somebody who was never in the group is answered as for a name nobody made, and is shown nothing of it", async () => {
    const { key, name } = await leaver();

    const never = await refusal(s.cy, key);

    const made = `${key.split("/")[0]}/never-made`;
    expect(never.split(key).join("<name>")).toBe(
      (await refusal(s.cy, made)).split(made).join("<name>"),
    );
    expect(never).not.toContain(name);
    expect(never).toContain(`${key} is none of your projects.`);
    const cy = await s.again(s.cy);
    expect((await listProjects(s.ports, cy)).projects.map((one) => one.key)).not.toContain(key);
  });

  test("put back, they have it again and are no longer told they are out", async () => {
    const { key, name, ann } = await leaver();

    await addToGroup(s.ports, ann, name, { person: s.bob.principalId });

    const back = await s.again(s.bob);
    const found = (await listProjects(s.ports, back)).projects.find((one) => one.key === key);
    expect(found?.left_group).toBeUndefined();
    expect(await refusal(back, key)).toBe("answered");
  });
});
