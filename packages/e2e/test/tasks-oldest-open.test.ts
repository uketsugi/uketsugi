/** The oldest open work is the first a search offers, however many tasks come after it. */
import { expect, test } from "vitest";
import { describeUseCases } from "./use-case-world.ts";

/** More than the most tasks a search reads before it orders them. */
const TASKS = 501;

describeUseCases("more unfinished tasks than a search reads", (w) => {
  test("the task that has waited longest is still the first offered", async () => {
    const first = await w.plain("publish_task", { title: "Task number 0" });
    for (let n = 1; n < TASKS; n += 1) {
      w.clock.advance(1000);
      await w.plain("publish_task", { title: `Task number ${n}` });
    }
    const found = await w.plain("search_tasks", { limit: 3 });
    expect(found.tasks.map((task) => task.id)[0]).toBe(first.task.id);
    expect(found.matched).toBe(TASKS);
  });
});
