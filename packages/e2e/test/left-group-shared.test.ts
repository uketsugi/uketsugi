/**
 * Somebody taken out of a group, and what they wrote in its project in the group's own audience:
 * facts shown to the group and tasks published to it. They see, export and delete what they wrote,
 * a task only while nobody else has written in it; nothing that others wrote reaches them.
 */
import {
  addToGroup,
  createNamedProject,
  factDetail,
  deleteProject,
  exportMine,
  listFacts,
  listProjects,
  listTasks,
  makeGroup,
  projectContents,
  removeFromGroup,
  showFact,
} from "@uketsugi/core";
import { expect, test } from "vitest";
import { groupsWorld } from "./groups-world.ts";
import { describeUseCases } from "./use-case-world.ts";

describeUseCases("a person taken out of a group, after writing in its audience", (w) => {
  const s = groupsWorld(w);
  let made = 0;

  /** Bob wrote a fact and two tasks in the group's project; Ann flagged his fact and wrote a note on one task; then Bob was taken out. */
  async function leaver() {
    made += 1;
    const name = `Shared flat ${made}`;
    await makeGroup(s.ports, s.ann, { name });
    for (const person of [s.ann, s.bob]) {
      await addToGroup(s.ports, s.ann, name, { person: person.principalId });
    }
    const ann = await s.again(s.ann);
    let bob = await s.again(s.bob);
    const { key } = await createNamedProject(s.ports, ann, { slug: "bins", group: name });
    await s.choose(bob, key);
    await s.choose(ann, key);
    const said = s.calls(bob, key);
    const fact = await said("publish_fact", {
      claim: "The bins go out on Thursday night",
      citations: [{ kind: "person", who: "Bob", quote: "the bins go out on Thursday night" }],
    });
    const { showing } = await factDetail(s.ports, bob, fact.id);
    await showFact(s.ports, bob, fact.id, { token: showing?.token ?? "" });
    const open = (await said("publish_task", { title: "Buy bin bags" })).task;
    await said("claim_task", { id: open.id });
    const worked = (await said("publish_task", { title: "Fix the lid" })).task;
    await s.calls(ann, key)("update_fact", { id: fact.id, flag: "contradiction" });
    const claimed = await s.calls(ann, key)("claim_task", { id: worked.id });
    await s.calls(ann, key)("update_task", {
      id: worked.id,
      note: "ANNNOTE started on it",
      lease: claimed.lease,
    });
    // Ann's own work in the project: a fact shown to the group, two tasks, one of them held by Bob.
    const hers = s.calls(ann, key);
    const annFact = await hers("publish_fact", {
      claim: "ANNFACT the bins are collected from the lane",
      citations: [{ kind: "person", who: "Ann", quote: "the bins are collected from the lane" }],
    });
    const annShown = await factDetail(s.ports, ann, annFact.id);
    await showFact(s.ports, ann, annFact.id, { token: annShown.showing?.token ?? "" });
    await hers("publish_task", { title: "ANNTASK sweep the yard" });
    const annHeld = (await hers("publish_task", { title: "ANNTASK repaint the gate" })).task;
    await said("claim_task", { id: annHeld.id });
    const held = (await said("publish_task", { title: "Hold the ladder" })).task;
    await s.calls(ann, key)("claim_task", { id: held.id });
    const finished = (await said("publish_task", { title: "Paint the shed" })).task;
    const done = await s.calls(ann, key)("claim_task", { id: finished.id });
    await s.calls(ann, key)("update_task", { id: finished.id, state: "done", lease: done.lease });
    await removeFromGroup(s.ports, ann, name, bob.principalId, false);
    bob = await s.again(bob);
    return { name, key, ann, bob, open, worked, held, finished, annFact };
  }

  test("sees what they wrote there, tasks counted, and nothing that others wrote", async () => {
    const { key, bob, annFact } = await leaver();

    const listed = (await listProjects(s.ports, bob)).projects.find((one) => one.key === key);
    const page = await listFacts(s.ports, bob, { project: key, limit: 25 });
    const tasks = await listTasks(s.ports, bob, { project: key, limit: 25 });

    expect(listed?.left_group).toBeDefined();
    expect(listed?.facts).toBe(1);
    expect(page.facts.map((fact) => fact.claim)).toEqual(["The bins go out on Thursday night"]);
    const opened = await factDetail(s.ports, bob, page.facts[0]?.id ?? "");
    expect(opened).toMatchObject({
      confirmations: [],
      history: [],
      fact: { left_group: listed?.left_group },
    });
    await expect(factDetail(s.ports, bob, annFact.id)).rejects.toThrow();
    expect(JSON.stringify(tasks)).not.toContain("ANNTASK");
    expect(JSON.stringify(page)).not.toContain("ANNFACT");
    expect(page.facts[0]).toMatchObject({ flags: [], superseded_by: null });
    expect(JSON.stringify(page)).not.toMatch(/ann/i);
    expect(tasks.tasks.map((task) => task.title).sort()).toEqual([
      "Buy bin bags",
      "Fix the lid",
      "Hold the ladder",
      "Paint the shed",
    ]);
    expect(JSON.stringify(tasks)).not.toContain("ANNNOTE");
    const held = await projectContents(s.ports, bob, { project: key });
    expect([held.facts, held.tasks]).toEqual([1, 4]);
    expect(held.others_facts + held.others_tasks).toBe(0);
  });

  test("exports it, and deletes the fact and the task nobody else wrote in; the others stay with the group", async () => {
    const { key, ann, worked, held, finished, annFact } = await leaver();
    const bob = await s.again(s.bob);
    const exported = await exportMine(s.ports, bob);
    expect(JSON.stringify(exported)).not.toContain("ANN");
    expect(exported.facts.filter((fact) => fact.project === key)).toHaveLength(1);
    expect(exported.tasks.filter((task) => task.project === key)).toHaveLength(4);

    await deleteProject(s.ports, bob, { project: key });

    const afterwards = await exportMine(s.ports, await s.again(s.bob));
    const stayed = afterwards.tasks.filter((task) => task.project === key).map((task) => task.id);
    expect(stayed.sort()).toEqual([worked.id, held.id, finished.id].sort());
    expect(afterwards.facts.filter((fact) => fact.project === key)).toEqual([]);
    const annSees = await listTasks(s.ports, await s.again(ann), { project: key, limit: 25 });
    expect(annSees.tasks.map((task) => task.title).sort()).toEqual([
      "ANNTASK repaint the gate",
      "ANNTASK sweep the yard",
      "Fix the lid",
      "Hold the ladder",
    ]);
    const annFacts = await listFacts(s.ports, await s.again(ann), { project: key, limit: 25 });
    expect(annFacts.facts.map((fact) => fact.id)).toContain(annFact.id);
  });

  const tasksIn = async (key: string) =>
    (await exportMine(s.ports, await s.again(s.bob))).tasks
      .filter((task) => task.project === key)
      .map((task) => task.id);

  test("a task the leaver claimed themselves goes with their delete", async () => {
    const { key, open } = await leaver();
    expect(await tasksIn(key)).toContain(open.id);

    await deleteProject(s.ports, await s.again(s.bob), { project: key });

    expect(await tasksIn(key)).not.toContain(open.id);
  });

  test("a claim of somebody else that has run out is no claim: the task goes with the delete", async () => {
    const { key, worked, held, finished } = await leaver();
    w.clock.advance(16 * 60 * 1000);

    await deleteProject(s.ports, await s.again(s.bob), { project: key });

    expect((await tasksIn(key)).sort()).toEqual([worked.id, finished.id].sort());
    expect(await tasksIn(key)).not.toContain(held.id);
  });
});
