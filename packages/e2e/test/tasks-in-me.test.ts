/**
 * A task an agent filed under `me` (work that is the person's and not a folder's) is found from the
 * person's folders: in a listing, in the brief, and it can be taken up and closed from there. A
 * repository and a named project see their own tasks alone, and nobody's other folder is read.
 */
import { expect, test } from "vitest";
import { groupsWorld } from "./groups-world.ts";
import { describeUseCases } from "./use-case-world.ts";

describeUseCases("a task left under me, found from a folder", (w) => {
  const s = groupsWorld(w);
  let made = 0;
  const unique = () => (made += 1);
  const folder = () => `file://home-machine/home/ann/tasks-in-me-${unique()}`;
  const titles = async (project: string, who = s.ann) =>
    (await s.calls(who, project)("search_tasks", {})).tasks.map((task) => task.title);

  test("a listing from a folder shows me's open tasks, each saying where it is, and the folder's own say nothing", async () => {
    const [here, elsewhere] = [folder(), folder()];
    await s.calls(s.ann, "me")("publish_task", { title: "Plan my mother's party" });
    await s.calls(s.ann, here)("publish_task", { title: "Tidy the folder's notes" });
    await s.calls(s.ann, elsewhere)("publish_task", { title: "Another folder's chore" });

    const listed = await s.calls(s.ann, here)("search_tasks", {});

    const where = new Map(listed.tasks.map((task) => [task.title, task.project]));
    expect(where.get("Plan my mother's party")).toBe("me");
    expect(where.has("Tidy the folder's notes")).toBe(true);
    expect(where.get("Tidy the folder's notes")).toBeUndefined();
    expect(where.has("Another folder's chore")).toBe(false);
    expect(listed.text).toContain("filed under me");
  });

  test("the brief of a folder's session lists them", async () => {
    const here = folder();
    await s.calls(s.ann, "me")("publish_task", { title: "Book the florist for the party" });

    const first = await s.calls(s.ann, here)("search_facts", { query: "florist" });

    expect(first.brief?.tasks.map((task) => task.title)).toContain(
      "Book the florist for the party",
    );
    expect(first.text).toContain("filed under me");
  });

  test("one can be read by its id, taken up, noted and closed from the folder", async () => {
    const here = folder();
    const { task } = await s.calls(s.ann, "me")("publish_task", { title: "Send the invitations" });
    const call = s.calls(s.ann, here);

    expect((await call("search_tasks", { id: task.id })).tasks[0]?.project).toBe("me");
    const claimed = await call("claim_task", { id: task.id });
    const closed = await call("update_task", {
      id: task.id,
      lease: claimed.lease,
      state: "done",
      note: "Sent to all twelve",
    });

    expect(closed.task.state).toBe("done");
    expect(await titles(here)).not.toContain("Send the invitations");
  });

  test("a repository and a named project see their own tasks alone, and one person's me is not another's", async () => {
    const repository = `github.com/acme/tasks-in-me-${unique()}`;
    await s.calls(s.ann, "me")("publish_task", { title: "Renew the passport" });
    await s.calls(s.ann, repository)("publish_task", { title: "Fix the gateway retry" });

    expect(await titles(repository)).toEqual(["Fix the gateway retry"]);
    expect(await titles(folder(), s.bob)).not.toContain("Renew the passport");
    await expect(
      s.calls(s.bob, folder())("search_tasks", { id: "00000000-0000-4000-8000-000000000000" }),
    ).rejects.toThrow();
  });
});
