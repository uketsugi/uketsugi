/** A join into a folder that is refused leaves the folder out of the person's project list. */
import { joinProjects, listProjects } from "@uketsugi/core";
import { expect, test } from "vitest";
import { CHECKABLE, sharedWorld } from "./sharing-world.ts";
import { describeUseCases } from "./use-case-world.ts";

describeUseCases("a refused join into a folder", (w) => {
  const s = sharedWorld(w);

  test("leaves the project list as it was, and a join that goes through makes the folder private", async () => {
    const old = "github.com/acme/team-folder-old";
    const folder = "file://box/work/folder-target";
    await s.choose(s.ann, old, "shared");
    await s.calls(s.ann, old)("publish_fact", {
      claim: "Ann shares a retry fact",
      citations: CHECKABLE,
    });
    const keys = async () =>
      (await listProjects(s.ports, s.ann)).projects.map((project) => project.key);
    const before = await keys();

    await expect(joinProjects(s.ports, s.ann, { from: old, into: folder })).rejects.toMatchObject({
      code: "conflict",
    });
    expect(await keys()).toEqual(before);
    expect(await s.ports.store.projects.choice(s.ann.orgId, s.ann.principalId, folder)).toBeNull();

    await s.choose(s.ann, old, "private");
    await joinProjects(s.ports, s.ann, { from: old, into: folder });
    expect(
      await s.ports.store.projects.choice(s.ann.orgId, s.ann.principalId, folder),
    ).toMatchObject({
      groupId: null,
    });
  });
});
