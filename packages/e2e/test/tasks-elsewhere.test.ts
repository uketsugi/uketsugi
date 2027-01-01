/**
 * Work left as a task in one of a person's folders is found from their other folders: listed (the
 * folder's own first, each saying where it was left), taken up, noted and closed there, and
 * pointed to by a search of facts that found little. Nothing crosses a wall: another person, a
 * repository, a named project, a folder given a name.
 */
import { createApp, createNamedProject, createTokenIdentity, joinProjects } from "@uketsugi/core";
import { toolCaller } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import { groupsWorld } from "./groups-world.ts";
import { CLIENT, describeUseCases } from "./use-case-world.ts";

describeUseCases("a task left in one folder, found from another", (w) => {
  const s = groupsWorld(w);
  let made = 0;
  const unique = () => (made += 1);
  const folder = (who = "ann") => `file://home-machine/home/${who}/elsewhere-${unique()}`;
  const titles = async (project: string, who = s.ann) =>
    (await s.calls(who, project)("search_tasks", {})).tasks.map((task) => task.title);

  test("a listing shows the other folders' open tasks, the folder's own first, each saying where", async () => {
    const [here, there] = [folder(), folder()];
    await s.calls(s.ann, there)("publish_task", { title: "Compare quotes for the flat" });
    await s.calls(s.ann, here)("publish_task", { title: "Water the plants rota" });

    const listed = await s.calls(s.ann, here)("search_tasks", {});

    expect(listed.tasks.map((task) => task.title)).toEqual([
      "Water the plants rota",
      "Compare quotes for the flat",
    ]);
    expect(listed.tasks[0]?.project).toBeUndefined();
    expect(listed.tasks[1]?.project).toBe(there);
    expect(listed.text).toContain(`filed under ${there}`);
  });

  test("it can be read, taken up, noted and closed from the other folder", async () => {
    const [here, there] = [folder(), folder()];
    const { task } = await s.calls(s.ann, there)("publish_task", { title: "Send the deposit" });
    const call = s.calls(s.ann, here);

    expect((await call("search_tasks", { id: task.id })).tasks[0]?.project).toBe(there);
    const claimed = await call("claim_task", { id: task.id });
    const noted = await call("update_task", { id: task.id, lease: claimed.lease, note: "Paid" });
    const closed = await call("update_task", { id: task.id, lease: claimed.lease, state: "done" });

    expect(noted.task.state).toBe("claimed");
    expect(closed.task.state).toBe("done");
    expect(await titles(there)).not.toContain("Send the deposit");
  });

  test("two folders claiming at once leave one owner", async () => {
    const [a, b, c] = [folder(), folder(), folder()];
    const { task } = await s.calls(s.ann, c)("publish_task", { title: "Book the van" });

    const tries = await Promise.allSettled([
      s.calls(s.ann, a)("claim_task", { id: task.id }),
      s.calls(s.ann, b)("claim_task", { id: task.id }),
    ]);

    expect(tries.filter((one) => one.status === "fulfilled")).toHaveLength(1);
    expect(tries.filter((one) => one.status === "rejected")).toHaveLength(1);
  });

  test("a search of facts that found nothing says that an open task of the person's may be the work", async () => {
    const [here, there] = [folder("cy"), folder("cy")];
    await s.calls(s.cy, there)("publish_task", { title: "Compare the removal quotes" });

    const found = await s.calls(s.cy, here)("search_facts", { query: "removal quotes mum" });

    expect(found.text).toContain("1 open task of yours may be this work");
    const bobs = await s.calls(s.bob, folder("bob"))("search_facts", { query: "removal quotes" });
    expect(bobs.text).not.toContain("open task");
  });

  test("the brief of a folder's session lists the person's own tasks, then at most three of the others'", async () => {
    const [here, there] = [folder("bob"), folder("bob")];
    await s.calls(s.bob, "me")("publish_task", { title: "Own chore" });
    for (const n of [1, 2, 3, 4, 5]) {
      await s.calls(s.bob, there)("publish_task", { title: `Elsewhere chore number ${n}` });
    }

    const first = await s.calls(s.bob, here)("search_facts", { query: "chores" });

    const shown = first.brief?.tasks.map((task) => task.title) ?? [];
    expect(shown).toHaveLength(4);
    expect(shown[0]).toBe("Own chore");
  });

  test("nothing crosses to another person, a repository, a named project or a named folder", async () => {
    const [here, there, kept] = [folder(), folder(), folder()];
    const repository = `github.com/acme/elsewhere-${unique()}`;
    const ofAnn = await s.calls(s.ann, there)("publish_task", { title: "Folder task of Ann" });
    const walled = [
      (await s.calls(s.ann, repository)("publish_task", { title: "Repository task" })).task.id,
      (await s.calls(s.ann, kept)("publish_task", { title: "Task of the kept folder" })).task.id,
    ];
    const named = await createNamedProject(s.ports, s.ann, { slug: `flat-${unique()}` });
    walled.push(
      (await s.calls(s.ann, named.key)("publish_task", { title: "Task of the named project" })).task
        .id,
    );
    await joinProjects(s.ports, s.ann, { from: kept, into: named.key });

    const seen = await titles(here);
    expect(seen).toContain("Folder task of Ann");
    expect(seen).not.toContain("Repository task");
    expect(seen).not.toContain("Task of the named project");
    expect(seen).not.toContain("Task of the kept folder");
    expect(await titles(there, s.bob)).not.toContain("Folder task of Ann");
    expect(await titles(repository)).toEqual(["Repository task"]);
    expect(await titles(named.key)).not.toContain("Folder task of Ann");
    expect(await titles(kept)).not.toContain("Folder task of Ann");
    const id = ofAnn.task.id;
    const call = s.calls(s.ann, here);
    for (const [tool, other] of [
      ["search_tasks", { id }],
      ["claim_task", { id }],
      ["update_task", { id, note: "mine now" }],
    ] as const) {
      await expect(s.calls(s.ann, repository)(tool, other)).rejects.toThrow();
      await expect(s.calls(s.bob, folder("bob"))(tool, other)).rejects.toThrow();
    }
    // The walled tasks are as absent from the folder: read by id, and written to.
    for (const walledId of walled) {
      await expect(call("search_tasks", { id: walledId })).rejects.toThrow();
      await expect(call("update_task", { id: walledId, note: "x" })).rejects.toThrow();
    }
    // The folder's own is not walled from its own: the read by id works.
    expect((await call("search_tasks", { id })).tasks[0]?.title).toBe("Folder task of Ann");
  });

  test("a search that found something good says nothing of tasks", async () => {
    const [here, there] = [folder("cy"), folder("cy")];
    await s.calls(s.cy, there)("publish_task", { title: "Compare the pension quotes" });
    const claim = "The pension quotes are due with the adviser on Friday";
    await s.calls(s.cy, here)("publish_fact", {
      claim,
      citations: "the person said so, in this conversation",
    });

    const found = await s.calls(s.cy, here)("search_facts", { query: claim });

    expect(found.confidence).toBe("strong");
    expect(found.text).not.toContain("open task");
  });

  test("a task somebody holds now is not said to be waiting", async () => {
    const [here, there] = [folder("bob"), folder("bob")];
    const { task } = await s.calls(s.bob, there)("publish_task", { title: "Hold this one" });
    const before = await s.calls(s.bob, here)("search_facts", { query: "zzqx unrelated" });
    await s.calls(s.bob, there)("claim_task", { id: task.id });
    const after = await s.calls(s.bob, here)("search_facts", { query: "zzqx unrelated" });

    expect(before.text).toMatch(/open tasks? of yours/);
    const count = (text: string) => Number(/(\d+) open task/.exec(text)?.[1] ?? 1);
    expect(count(after.text)).toBe(count(before.text) - 1);
  });

  test("the folder's own tasks come into the brief first, however many stand elsewhere", async () => {
    const [here, there] = [folder(), folder()];
    await s.calls(s.ann, here)("publish_task", { title: "Own old task" });
    for (let n = 0; n < 52; n += 1) {
      await s.calls(s.ann, there)("publish_task", { title: `Newer chore ${n}` });
    }
    const app = createApp({ ...s.ports, identity: createTokenIdentity(s.ports) });
    const second = { ...CLIENT, name: "a-second-session" };

    const first = await toolCaller(app, s.ann, second, here)("search_facts", { query: "chores" });

    const shown = first.brief?.tasks.map((task) => task.title) ?? [];
    expect(shown[0]).toBe("Own old task");
    expect(shown.length).toBeLessThanOrEqual(4);
  });
});
