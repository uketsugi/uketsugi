/**
 * A folder with no origin remote is a project of its person's own once something is written
 * there: a search under its key answers as an empty project and leaves nothing on Projects.
 */
import { listProjects } from "@uketsugi/core";
import { toolCaller } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import { TESTIMONY } from "./sharing-world.ts";
import { CLIENT, describeUseCases } from "./use-case-world.ts";

describeUseCases("a project made by a folder", (w) => {
  let made = 0;
  const folder = () => `file://box/home/ann/folder-${(made += 1)}`;
  const calls = (project: string) => toolCaller(w.app, w.owner, CLIENT, project);
  const listed = async (key: string) =>
    (await listProjects(w.portsWith(null), w.owner)).projects.filter((p) => p.key === key);

  test("a search alone answers as an empty project and leaves nothing on Projects", async () => {
    const key = folder();
    const result = await calls(key)("search_facts", { query: "anything at all" });
    expect(result.facts).toEqual([]);
    expect(await listed(key)).toEqual([]);
    const tasks = await calls(key)("search_tasks", {});
    expect(tasks.tasks).toEqual([]);
    expect(await listed(key)).toEqual([]);
  });

  const writes: [string, (key: string) => Promise<unknown>][] = [
    [
      "a publish",
      (key) =>
        calls(key)("publish_fact", {
          claim: "The folder's queue retries six times",
          citations: TESTIMONY,
        }),
    ],
    ["a task", (key) => calls(key)("publish_task", { title: "Move the folder's queue" })],
    [
      "a session note",
      (key) =>
        w.app.noteSession(
          w.owner,
          { client: CLIENT.name, id: key, project: key },
          "Stopped at the queue.",
        ),
    ],
  ];
  test.each(writes)(
    "%s makes the folder's project, private and the person's own",
    async (_name, write) => {
      const key = folder();
      await calls(key)("search_facts", { query: "before anything is written" });
      expect(await listed(key)).toEqual([]);
      await write(key);
      expect(await listed(key)).toMatchObject([{ key, kind: "path", treatment: "private" }]);
    },
  );
});
