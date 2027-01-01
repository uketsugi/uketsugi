/**
 * Somebody who left a team: what they wrote there and the team's people can read (facts, tasks and
 * notes on tasks) is theirs to read and delete on a page of their own, by project, and nothing
 * anybody else wrote reaches them. What a deletion does to the team is what it does when it is
 * made inside the team.
 */
import {
  addToGroup,
  confirmFact,
  createNamedProject,
  exportMine,
  factDetail,
  forgetInLeftTeam,
  leaveTeam,
  leftTeams,
  makeGroup,
  makeInvitation,
  scopeOf,
  showFact,
  type Caller,
} from "@uketsugi/core";
import { joinedBy } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import { groupsWorld } from "./groups-world.ts";
import { describeUseCases } from "./use-case-world.ts";

describeUseCases("a person who left a team", (w) => {
  const s = groupsWorld(w);
  let made = 0;

  /** The person shows one of their facts to the team, as the page's own question has them do. */
  async function show(who: Caller, id: string) {
    const { showing } = await factDetail(s.ports, who, id);
    await showFact(s.ports, who, id, { token: showing?.token ?? "" });
  }

  /** A person who joins Ann's team and the group she makes with them, writes in the group's project, and leaves the team. */
  async function leaver() {
    made += 1;
    let ann = await s.again(s.ann);
    const invitation = await makeInvitation(s.ports, ann, {});
    let dee = await joinedBy(s.ports, invitation.secret, {
      displayName: `dee${made}`,
      subject: `idp#dee${made}`,
    });
    const name = `Left team ${made}`;
    await makeGroup(s.ports, ann, { name });
    for (const person of [ann, dee]) {
      await addToGroup(s.ports, ann, name, { person: person.principalId });
    }
    const { key } = await createNamedProject(s.ports, await s.again(ann), {
      slug: `bins-${made}`,
      group: name,
    });
    [ann, dee] = [await s.again(ann), await s.again(dee)];
    await s.choose(dee, key);
    await s.choose(ann, key);
    const said = s.calls(dee, key);
    const fact = await said("publish_fact", {
      claim: "DEEFACT the bins go out on Thursday night",
      citations: [{ kind: "person", who: "Dee", quote: "the bins go out on Thursday night" }],
    });
    await show(dee, fact.id);
    const mine = (await said("publish_task", { title: "DEETASK buy bin bags" })).task;
    const held = await said("claim_task", { id: mine.id });
    await said("update_task", { id: mine.id, note: "DEENOTE own task", lease: held.lease });
    const annHeld = (await said("publish_task", { title: "DEETASK fix the lid" })).task;
    const lid = await s.calls(ann, key)("claim_task", { id: annHeld.id });
    await s.calls(ann, key)("update_task", {
      id: annHeld.id,
      note: "ANNNOTE on lid",
      lease: lid.lease,
    });
    // What colleagues do afterwards must not show on the leaver's page: a confirmation, a close.
    await confirmFact(s.ports, ann, fact.id, { checked: "read it" });
    await s.calls(ann, key)("update_task", { id: annHeld.id, state: "done", lease: lid.lease });
    const hers = s.calls(ann, key);
    const annTask = (await hers("publish_task", { title: "ANNTASK repaint the gate" })).task;
    const taken = await said("claim_task", { id: annTask.id });
    await said("update_task", {
      id: annTask.id,
      note: "DEENOTE on Ann's task",
      lease: taken.lease,
    });
    await hers("publish_fact", {
      claim: "ANNFACT the bins are collected from the lane",
      citations: [{ kind: "person", who: "Ann", quote: "the bins are collected from the lane" }],
    });
    const built = await hers("publish_fact", {
      claim: "ANNFACT built on Dee's",
      citations: [
        { kind: "fact", fact: fact.id },
        { kind: "person", who: "Ann", quote: "the bins are Dee's to know" },
      ],
    });
    await show(ann, built.id);
    const left = await leaveTeam(s.ports, await s.again(dee));
    return { ann: await s.again(ann), dee: left, key, fact, mine, annHeld, annTask, built };
  }

  const page = async (who: Caller) => (await leftTeams(s.ports, who)).teams;

  test("finds on a page of their own what they wrote there, by project, and nothing anybody else wrote", async () => {
    const { dee, key, fact } = await leaver();

    const [team, ...more] = await page(dee);
    expect(more).toEqual([]);
    const [project, ...others] = team?.projects ?? [];
    expect(others).toEqual([]);
    expect(project?.project).toBe(key);
    expect(project?.facts.map((one) => one.id)).toEqual([fact.id]);
    expect(project?.tasks.map((task) => task.title).sort()).toEqual([
      "DEETASK buy bin bags",
      "DEETASK fix the lid",
    ]);
    expect(project?.notes.map((note) => note.text).sort()).toEqual([
      "DEENOTE on Ann's task",
      "DEENOTE own task",
    ]);
    const text = JSON.stringify(team);
    for (const nobody of ["ANNFACT", "ANNTASK", "ANNNOTE"]) expect(text).not.toContain(nobody);
    // Nothing a colleague did since reaches them: not a confirmation, a claim, a note or a close, nor the time they moved.
    const [only] = project?.facts ?? [];
    expect(only).toMatchObject({ flags: [], trust: "unreviewed", status: "unconfirmed" });
    expect(only?.updated_at).toBe(only?.created_at);
    for (const task of project?.tasks ?? []) {
      expect(task).toMatchObject({ state: "open", version: 1 });
      expect(task.updated_at).toBe(task.created_at);
    }
  });

  test("a colleague who stayed finds nothing there, and cannot delete what the person left", async () => {
    const { ann, dee, key, fact } = await leaver();
    const [team] = await page(dee);
    const named = { team: team?.team ?? "", project: key };

    expect(await page(ann)).toEqual([]);
    await expect(
      forgetInLeftTeam(s.ports, ann, { ...named, kind: "fact", id: fact.id }),
    ).rejects.toThrow();
    // Another person who left the same team reads and deletes only what they wrote there.
    const other = await leaver();
    expect((await page(other.dee))[0]?.team).toBe(named.team);
    await expect(
      forgetInLeftTeam(s.ports, other.dee, { ...named, kind: "fact", id: fact.id }),
    ).rejects.toThrow();
    await expect(forgetInLeftTeam(s.ports, other.dee, named)).rejects.toThrow();
    expect((await page(dee))[0]?.projects[0]?.facts).toHaveLength(1);
  });

  test("deletes one fact: gone for the team, and the facts built on it are flagged", async () => {
    const { ann, dee, key, fact, built } = await leaver();
    const [team] = await page(dee);

    const gone = await forgetInLeftTeam(s.ports, dee, {
      team: team?.team ?? "",
      project: key,
      kind: "fact",
      id: fact.id,
    });

    expect(gone).toEqual({ facts: 1, tasks: 0, notes: 0, kept: 0 });
    expect(await s.ports.store.facts.get(scopeOf(ann), fact.id)).toBeNull();
    const flags = await s.ports.store.review.openFlags(scopeOf(ann), [built.id]);
    expect(flags.map((flag) => flag.kind)).toEqual(["source_changed"]);
    expect((await page(dee))[0]?.projects[0]?.facts).toEqual([]);
  });

  test("deletes one task, one note; a task the team has written in stays and says so", async () => {
    const { ann, dee, key, mine, annHeld } = await leaver();
    const [team] = await page(dee);
    const named = { team: team?.team ?? "", project: key };

    const stays = await forgetInLeftTeam(s.ports, dee, { ...named, kind: "task", id: annHeld.id });
    expect(stays).toEqual({ facts: 0, tasks: 0, notes: 0, kept: 1 });
    expect(await s.ports.store.tasks.get(scopeOf(ann), annHeld.id)).not.toBeNull();

    const noteOnAnns = (await page(dee))[0]?.projects[0]?.notes.find(
      (note) => note.text === "DEENOTE on Ann's task",
    );
    const note = await forgetInLeftTeam(s.ports, dee, {
      ...named,
      kind: "note",
      id: noteOnAnns?.id ?? "",
    });
    expect(note).toEqual({ facts: 0, tasks: 0, notes: 1, kept: 0 });

    const task = await forgetInLeftTeam(s.ports, dee, { ...named, kind: "task", id: mine.id });
    expect(task).toEqual({ facts: 0, tasks: 1, notes: 0, kept: 0 });
    expect(await s.ports.store.tasks.get(scopeOf(ann), mine.id)).toBeNull();
  });

  test("deletes all of a project's at once, and leaves what others wrote", async () => {
    const { ann, dee, key, annHeld, annTask } = await leaver();
    const [team] = await page(dee);

    const gone = await forgetInLeftTeam(s.ports, dee, { team: team?.team ?? "", project: key });

    expect(gone).toEqual({ facts: 1, tasks: 1, notes: 2, kept: 1 });
    // What is left is the one task the team's work holds.
    const [left] = (await page(dee))[0]?.projects ?? [];
    expect(left?.tasks.map((task) => task.title)).toEqual(["DEETASK fix the lid"]);
    expect([left?.facts, left?.notes]).toEqual([[], []]);
    expect(await s.ports.store.tasks.get(scopeOf(ann), annTask.id)).not.toBeNull();
    expect(await s.ports.store.tasks.get(scopeOf(ann), annHeld.id)).not.toBeNull();
    const claims = await s.claimsOf(ann, key);
    expect(JSON.stringify(claims)).not.toContain("DEEFACT");
    const exported = JSON.stringify(await exportMine(s.ports, dee));
    expect(exported).not.toContain("DEEFACT");
    expect(exported).not.toContain("DEENOTE");
  });
});
