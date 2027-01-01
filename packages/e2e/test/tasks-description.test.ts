/**
 * A listing of tasks shows titles and the newest note; a task with a description says so, and how
 * to read it, so that an agent that does not claim a task does not take its title for all of it.
 */
import { expect, test } from "vitest";
import { groupsWorld } from "./groups-world.ts";
import { describeUseCases } from "./use-case-world.ts";

describeUseCases("a task with a description, in a listing", (w) => {
  const s = groupsWorld(w);
  const project = "github.com/acme/tasks-description";

  test("is marked in the listing and read whole by its id; one without says nothing", async () => {
    const call = s.calls(s.ann, project);
    const quotes = "Quote 1: 450 for the roof. Quote 2: 620 with the gutters.";
    const { task } = await call("publish_task", {
      title: "Compare the roofing quotes",
      description: quotes,
    });
    await call("publish_task", { title: "Call the roofer" });

    const listed = await call("search_tasks", {});

    const byTitle = new Map(listed.tasks.map((one) => [one.title, one]));
    expect(byTitle.get("Compare the roofing quotes")?.has_description).toBe(true);
    expect(byTitle.get("Compare the roofing quotes")?.description).toBeUndefined();
    expect(byTitle.get("Call the roofer")?.has_description).toBeUndefined();
    expect(listed.text).toContain("has a description: search_tasks with its id reads it");
    expect(listed.text.match(/has a description/g)).toHaveLength(1);
    expect((await call("search_tasks", { id: task.id })).tasks[0]?.description).toBe(quotes);
  });
});
