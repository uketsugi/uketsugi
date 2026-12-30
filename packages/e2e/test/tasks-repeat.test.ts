/** A repeated publish of a task is found wherever the first landed: the person's own or the shared. */
import { expect, test } from "vitest";
import { sharedWorld } from "./sharing-world.ts";
import { describeUseCases, PROJECT } from "./use-case-world.ts";

describeUseCases("a task published twice in a shared project", (w) => {
  const s = sharedWorld(w);

  test("the same title is one task, whichever of tracked and shared came first", async () => {
    await s.choose(s.ann, PROJECT, "shared");
    const ann = s.calls(s.ann, PROJECT);
    const own = await ann("publish_task", { title: "Move retries to the queue", tracked: true });
    const again = await ann("publish_task", { title: "Move retries to the queue" });
    expect(own.created).toBe(true);
    expect(again).toMatchObject({ created: false, task: { id: own.task.id } });

    const shared = await ann("publish_task", { title: "Drop the cron job" });
    const turned = await ann("publish_task", { title: "Drop the cron job", tracked: true });
    expect(shared.created).toBe(true);
    expect(turned).toMatchObject({ created: false, task: { id: shared.task.id } });
  });
});
