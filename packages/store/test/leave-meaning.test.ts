/**
 * What leaving means to the people it touches: the person goes on with the same sign-in and the
 * same memory, what they shared stays and what they had claimed lapses, what cited across the line
 * is flagged, their choices do not come and their names do, both ways out end the same, and a
 * second departure changes nothing.
 */
import { DELETE_ACCOUNT_WORDS } from "@uketsugi/contracts";
import {
  accountContents,
  chooseTreatment,
  createNamedProject,
  deleteAccount,
  DEFAULT_TASK_LEASE_MS,
  exportMine,
  handOver,
  leaveTeam,
  listProjects,
  removeFromGroup,
} from "@uketsugi/core";
import { beforeAll, expect, test } from "vitest";
import {
  ADD_PERSON,
  onEachHost,
  organizationOfThree,
  type Host,
  type People,
} from "./support/leave-world.ts";

const SHARED = "github.com/acme/meaning-shared";
const OWN = "github.com/bob/meaning-own";

let made = 0;
async function team(host: Host): Promise<People> {
  made += 1;
  return organizationOfThree(host.store, 50 + made, `-m${made}`);
}

/** Bob shares a project with the team and writes there, and has a repository of his own with a fact citing across. */
async function bobWrites(s: People) {
  const mine = (project: string) => s.calls(s.bob, project);
  const shared = await mine(SHARED)("publish_fact", {
    claim: "Shared: amounts are integers",
    citations: "src/money.ts:1",
  });
  const own = await mine(OWN)("publish_fact", {
    claim: "Own: the ledger rests on integers",
    citations: "src/ledger.ts:1",
  });
  const citing = await mine(OWN)("publish_fact", {
    claim: "Own: totals follow the shared rule",
    citations: ["src/total.ts:1", { kind: "fact", fact: shared.id }],
  });
  const resting = await mine(SHARED)("publish_fact", {
    claim: "Shared: the shared ledger rests on an own fact",
    citations: ["src/rest.ts:1", { kind: "fact", fact: own.id }],
  });
  await chooseTreatment(s.ports, s.bob, { project: SHARED, treatment: "shared" }, ADD_PERSON);
  const teamTask = await mine(SHARED)("publish_task", { title: "Team task bob takes" });
  const claim = await mine(SHARED)("claim_task", { id: teamTask.task.id });
  const ownTask = await mine(OWN)("publish_task", { title: "Own task bob holds" });
  const ownClaim = await mine(OWN)("claim_task", { id: ownTask.task.id });
  return { shared, own, citing, resting, teamTask, claim, ownTask, ownClaim };
}

onEachHost("what leaving means", (open) => {
  let host: Host;
  beforeAll(() => {
    host = open();
  });

  test("the harness goes on with the same sign-in and finds the same memory, and a claim on a private task is still held", async () => {
    const s = await team(host);
    const w = await bobWrites(s);
    const now = await leaveTeam(s.ports, s.bob);
    // The next call of the harness: its token makes the person its provider's subject is.
    const signedIn = await s.signIn(s.bob.displayName);
    expect(signedIn).toMatchObject({ principalId: s.bob.principalId, orgId: now.orgId });
    const found = await s.calls(signedIn, OWN)("search_facts", { query: "ledger integers totals" });
    expect(found.facts.map((fact) => fact.claim).sort()).toEqual(
      ["Own: the ledger rests on integers", "Own: totals follow the shared rule"].sort(),
    );
    const kept = await s.calls(signedIn, OWN)("update_task", {
      id: w.ownTask.task.id,
      lease: w.ownClaim.lease,
      note: "still mine after the move",
    });
    expect(kept.task.state).toBe("claimed");
  });

  test("what was shared stays with the team under his name, and the team sees nothing that was private", async () => {
    const s = await team(host);
    const w = await bobWrites(s);
    await leaveTeam(s.ports, s.bob);
    const ann = (await host.store.directory.callerOf(s.ann.orgId, s.ann.principalId)) ?? s.ann;
    await chooseTreatment(s.ports, ann, { project: SHARED, treatment: "shared" }, ADD_PERSON);
    const seen = await s.calls(ann, SHARED)("search_facts", {
      query: "shared ledger amounts integers rests",
    });
    expect(seen.facts.map((fact) => [fact.claim, fact.author])).toEqual(
      expect.arrayContaining([["Shared: amounts are integers", `${s.bob.displayName} (has left)`]]),
    );
    const own = await s.calls(ann, OWN)("search_facts", { query: "ledger integers totals" });
    expect(own.facts).toEqual([]);
    expect(JSON.stringify(await s.calls(ann, SHARED)("search_tasks", {}))).toContain(
      "Team task bob takes",
    );
    void w;
  });

  test("a claim on the team's task lapses with the lease: held until it runs out, then anyone may take it", async () => {
    const s = await team(host);
    const w = await bobWrites(s);
    await leaveTeam(s.ports, s.bob);
    const ann = (await host.store.directory.callerOf(s.ann.orgId, s.ann.principalId)) ?? s.ann;
    await chooseTreatment(s.ports, ann, { project: SHARED, treatment: "shared" }, ADD_PERSON);
    const take = () => s.calls(ann, SHARED)("claim_task", { id: w.teamTask.task.id });
    await expect(take()).rejects.toThrow(/lease|held|claimed/i);
    s.clock.advance(DEFAULT_TASK_LEASE_MS - 1000);
    await expect(take()).rejects.toThrow(/lease|held|claimed/i);
    s.clock.advance(2000);
    expect((await take()).task.state).toBe("claimed");
  });

  test("a private fact that cites one that stays is kept and flagged as having a source that changed", async () => {
    const s = await team(host);
    await bobWrites(s);
    const now = await leaveTeam(s.ports, s.bob);
    const own = await s.calls(now, OWN)("search_facts", { query: "totals follow the shared rule" });
    expect(own.facts.map((fact) => [fact.claim, fact.flags])).toEqual([
      ["Own: totals follow the shared rule", ["source_changed"]],
    ]);
  });

  test("a fact that stays and cites one that goes is kept and flagged the same way", async () => {
    const s = await team(host);
    const w = await bobWrites(s);
    // Ann builds on a fact of his that is shared; he takes it back before he leaves.
    const ann = (await host.store.directory.callerOf(s.ann.orgId, s.ann.principalId)) ?? s.ann;
    await chooseTreatment(s.ports, ann, { project: SHARED, treatment: "shared" }, ADD_PERSON);
    await s.calls(ann, SHARED)("publish_fact", {
      claim: "Ann builds on the shared rule",
      citations: ["src/ann.ts:1", { kind: "fact", fact: w.shared.id }],
    });
    await chooseTreatment(s.ports, s.bob, { project: SHARED, treatment: "private" }, ADD_PERSON);
    await leaveTeam(s.ports, s.bob);
    const there = await s.calls(ann, SHARED)("search_facts", {
      query: "Ann builds on the shared rule",
    });
    expect(there.facts.map((fact) => [fact.claim, fact.flags])).toEqual([
      ["Ann builds on the shared rule", ["source_changed"]],
    ]);
  });

  test("a choice about the team's people does not come along, and the names of named projects and folders do", async () => {
    const s = await team(host);
    await bobWrites(s);
    const side = await createNamedProject(s.ports, s.bob, {
      slug: "side-notes",
      name: "Side notes",
    });
    await s.calls(s.bob, side.key)("publish_fact", {
      claim: "A fact of the side project",
      citations: "n.ts:1",
    });
    const before = (await listProjects(s.ports, s.bob)).projects.find((p) => p.key === SHARED);
    expect(before).toMatchObject({ treatment: "shared", chosen: true });
    const now = await leaveTeam(s.ports, s.bob);
    const { projects } = await listProjects(s.ports, now);
    expect(projects.find((p) => p.key === SHARED)).toMatchObject({ treatment: "private" });
    // The choice about the team's people is not a row of the new organization, nor still of the old.
    const choices = await host.rows(
      `select org_id as o, project as p, audience_id as a, display_name as n from project_choices
       where principal_id = '${s.bob.principalId}' order by project`,
    );
    expect(choices).toEqual([{ o: now.orgId, p: side.key, a: null, n: "Side notes" }]);
    expect(projects.find((p) => p.key === side.key)).toMatchObject({ name: "Side notes" });
  });

  test("an administrator who takes him out of everyone does the same to him as his own leaving", async () => {
    const s = await team(host);
    await bobWrites(s);
    const ann = (await host.store.directory.callerOf(s.ann.orgId, s.ann.principalId)) ?? s.ann;
    await removeFromGroup(s.ports, ann, "everyone", s.bob.principalId, true);
    const now = await s.signIn(s.bob.displayName);
    expect(now.orgId).not.toBe(s.bob.orgId);
    const found = await s.calls(now, OWN)("search_facts", { query: "ledger integers totals" });
    expect(found.facts).toHaveLength(2);
    // And the person is no longer among the people of the old team.
    expect((await host.store.directory.people(s.bob.orgId)).map((p) => p.id)).not.toContain(
      s.bob.principalId,
    );
  });

  test("an administrator cannot leave; a second departure, by either way, changes nothing and says they have left", async () => {
    const s = await team(host);
    const ann = (await host.store.directory.callerOf(s.ann.orgId, s.ann.principalId)) ?? s.ann;
    await expect(leaveTeam(s.ports, ann)).rejects.toThrow(/administrator/);
    await leaveTeam(s.ports, s.bob);
    await expect(leaveTeam(s.ports, s.bob)).rejects.toThrow(/You have left this team already/);
    await expect(
      removeFromGroup(s.ports, ann, "everyone", s.bob.principalId, true),
    ).rejects.toThrow(/Nobody with the id/);
    // The same two at once: one wins, the other is told, and the person is live in one place.
    const results = await Promise.allSettled([
      leaveTeam(s.ports, s.cy),
      removeFromGroup(s.ports, ann, "everyone", s.cy.principalId, true),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const live = await host.rows(
      `select org_id as o from principals where id = '${s.cy.principalId}' and removed_at is null`,
    );
    expect(live).toHaveLength(1);
    void handOver;
  });

  test("Your data says what stays, the downloads include it, and deleting the account deletes it, marks what cited it and takes his name off it", async () => {
    const s = await team(host);
    const w = await bobWrites(s);
    const ann0 = (await host.store.directory.callerOf(s.ann.orgId, s.ann.principalId)) ?? s.ann;
    await chooseTreatment(s.ports, ann0, { project: SHARED, treatment: "shared" }, ADD_PERSON);
    // Ann cites Bob's shared fact, so that deleting it has something to mark.
    const annCites = await s.calls(ann0, SHARED)("publish_fact", {
      claim: "Ann builds on bob's shared rule",
      citations: ["src/ann.ts:1", { kind: "fact", fact: w.shared.id }],
    });
    // What the question says before: how many stay.
    const before = await accountContents(s.ports, await s.signIn(s.bob.displayName));
    const stays = before.groups.reduce(
      (n, g) => ({ facts: n.facts + g.facts, tasks: n.tasks + g.tasks }),
      { facts: 0, tasks: 0 },
    );
    expect(stays).toEqual({ facts: 1, tasks: 1 });
    const now = await leaveTeam(s.ports, s.bob);
    const after = await accountContents(s.ports, now);
    expect(after.left_teams).toEqual([
      { left_at: s.clock.now().toISOString(), facts: 1, tasks: 1 },
    ]);
    // The download has what he wrote there, and what is his alone.
    const mine = await exportMine(s.ports, now);
    expect(mine.facts.map((fact) => fact.claim).sort()).toEqual(
      [
        "Own: the ledger rests on integers",
        "Own: totals follow the shared rule",
        "Shared: amounts are integers",
        "Shared: the shared ledger rests on an own fact",
      ].sort(),
    );
    expect(mine.tasks.map((task) => task.title)).toEqual(
      expect.arrayContaining(["Team task bob takes", "Own task bob holds"]),
    );

    const subject = `https://idp.example#${s.bob.displayName}`;
    s.clock.advance(1000);
    await deleteAccount(s.ports, now, { confirm: DELETE_ACCOUNT_WORDS });
    const annSees = await s.calls(ann0, SHARED)("search_facts", {
      query: "shared rule ledger integers",
    });
    expect(annSees.facts.map((fact) => fact.claim)).toEqual(["Ann builds on bob's shared rule"]);
    expect(annSees.facts[0]?.flags).toEqual(["source_changed"]);
    void annCites;
    const rows =
      await host.rows(`select org_id as o, display_name as n, subject as s, removed_at is null as live
      from principals where id = '${s.bob.principalId}' order by live`);
    // His own organization before he joined the team, the team, and the one he left it for.
    expect(rows).toHaveLength(3);
    for (const row of rows) expect(row).toMatchObject({ n: "deleted account", live: false });
    // Only the row that was live keeps the hash of the subject, the ones left behind keep neither.
    const subjects = rows.map((row) => String(row.s));
    expect(subjects.filter((value) => value.startsWith("erased:"))).toHaveLength(1);
    expect(subjects.filter((value) => value.startsWith("left:"))).toHaveLength(2);
    expect(subjects.join(" ")).not.toContain(subject);
  });
});
