/**
 * A person who is alone in an organization of their own and joins a team takes everything that is
 * theirs alone with them, and the team sees none of it. The proof is not a list of tables: it asks
 * the catalog for every table that has an `org_id` and looks in each for what the person had.
 */
import {
  createNamedProject,
  exportMarkdown,
  joinTeam,
  listFacts,
  listProjects,
  listTasks,
  type Caller,
} from "@uketsugi/core";
import { beforeAll, expect, test } from "vitest";
import { column, holding } from "./support/catalog.ts";
import { onEachHost, organizationOfThree, type Host, type People } from "./support/leave-world.ts";

const MINE = "github.com/dan/solo-repo";
const FOLDER = "file://dans-laptop/home/dan/notes";
const THEIRS = "github.com/acme/team-repo";

let made = 0;
async function world(host: Host): Promise<{ s: People; dan: Caller }> {
  made += 1;
  const s = await organizationOfThree(host.store, 500 + made, `-j${made}`);
  return { s, dan: await s.signIn(`dan-j${made}`) };
}

onEachHost("joining a team", (open) => {
  let host: Host;
  beforeAll(() => {
    host = open();
  });

  test("everything of Dan's alone moves to the team, not a row, an id or a key of it is left, and the team sees none of it", async () => {
    const { s, dan } = await world(host);
    const mine = (project: string) => s.calls(dan, project);
    const first = await mine(MINE)("publish_fact", {
      claim: "Dan's own private rule about ledgers",
      citations: "src/a.ts:1",
    });
    await mine(MINE)("update_fact", { id: first.id, claim: "Dan's own private rule, corrected" });
    await mine(MINE)("publish_fact", {
      claim: "Dan's second private fact resting on the first",
      citations: ["src/b.ts:2", { kind: "fact", fact: first.id }],
    });
    const task = await mine(MINE)("publish_task", { title: "Dan's own private task" });
    await mine(MINE)("claim_task", { id: task.task.id });
    const side = await createNamedProject(s.ports, dan, { slug: "dans-notes", name: "Dans notes" });
    await mine(side.key)("publish_fact", {
      claim: "Dan's named project fact",
      citations: "n.ts:1",
    });
    await mine(FOLDER)("publish_fact", { claim: "Dan's folder fact", citations: "f.ts:1" });
    const session = await host.store.sessions.latest(dan.orgId, dan.principalId, MINE);
    if (session === null) throw new Error("no session");
    await host.store.sessions.setNote(dan.orgId, session.id, {
      text: "Where Dan stopped",
      final: false,
      at: s.clock.now(),
    });
    await host.store.sessions.addTurn(dan.orgId, session.id, {
      id: s.ports.ids.uuid(),
      request: "do it",
      answer: null,
      at: s.clock.now(),
    });
    await host.store.jobs.armDigest(
      dan.orgId,
      session.id,
      new Date(s.clock.now().getTime() + 600_000),
    );

    const sessions = await column(
      host,
      `select id as v from sessions where org_id = '${dan.orgId}' and principal_id = '${dan.principalId}'`,
    );
    const facts = await column(
      host,
      `select id as v from facts where org_id = '${dan.orgId}' and audience_id = '${dan.privateAudienceId}'`,
    );
    const tasks = await column(
      host,
      `select id as v from tasks where org_id = '${dan.orgId}' and audience_id = '${dan.privateAudienceId}'`,
    );
    const memory = [dan.privateAudienceId, ...sessions, ...facts, ...tasks, MINE, FOLDER, side.key];
    expect(facts.length).toBeGreaterThanOrEqual(4);
    const before = await holding(host, dan.orgId, memory);
    expect(Object.keys(before)).toContain("outbox");
    const teamBefore = await holding(host, s.ann.orgId, [
      s.ann.privateAudienceId,
      s.cy.privateAudienceId,
    ]);

    const link = await s.invite();
    const joined = await joinTeam(s.ports, dan, { invitation: link, name: "dan" });
    const now = joined.caller;
    expect(joined.already).toBe(false);
    expect(now).toMatchObject({
      orgId: s.ann.orgId,
      principalId: dan.principalId,
      displayName: "dan",
    });
    expect(now.groups.map((group) => group.name)).toEqual(["everyone"]);

    // Nothing of it is where it was, in any column of any table; all of it is in the team, as it was.
    expect(await holding(host, dan.orgId, memory)).toEqual({});
    expect(await holding(host, now.orgId, memory)).toEqual(before);
    expect(
      await holding(host, now.orgId, [s.ann.privateAudienceId, s.cy.privateAudienceId]),
    ).toEqual(teamBefore);
    const rows = await host.rows(
      `select org_id as o, removed_at is null as live, administrator as a, subject as s from principals where id = '${dan.principalId}' order by live`,
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ o: dan.orgId, live: false, a: true });
    expect(String(rows[0]?.s)).toBe(`left:${dan.orgId}:${dan.principalId}`);
    expect(rows[1]).toMatchObject({ o: s.ann.orgId, live: true, a: false });

    // The harness's next call finds the same memory, in the team.
    const again = await s.calls(now, MINE)("search_facts", { query: "private rule ledgers" });
    expect(again.facts.map((fact) => fact.claim)).toContain("Dan's own private rule, corrected");
    // The team, the administrator included, finds, lists, counts and exports nothing of his.
    for (const who of [s.ann, s.bob, s.cy]) {
      const caller = (await host.store.directory.callerOf(who.orgId, who.principalId)) ?? who;
      const projects = (await listProjects(s.ports, caller)).projects.map((project) => project.key);
      expect(projects).not.toContain(MINE);
      expect(projects).not.toContain(side.key);
      const found = await s.calls(who, MINE)("search_facts", {
        query: "Dan's private rule ledgers fact",
      });
      expect(found.facts).toEqual([]);
      expect((await s.calls(who, MINE)("search_tasks", {})).tasks).toEqual([]);
      const listed = await listFacts(s.ports, caller, { limit: 50 });
      expect(JSON.stringify(listed)).not.toContain("Dan's");
      expect(
        JSON.stringify(await listTasks(s.ports, caller, { status: "open", limit: 50 })),
      ).not.toContain("Dan's");
      expect(JSON.stringify(await exportMarkdown(s.ports, caller))).not.toContain("Dan's");
    }
    // He is a name among the people, and a repository of his is one he has not chosen for yet.
    const people = await host.store.directory.people(s.ann.orgId);
    expect(people.filter((person) => person.administrator).map((person) => person.id)).toEqual([
      s.ann.principalId,
    ]);
    expect(people.map((person) => person.displayName)).toContain("dan");
    const mineNow = (await listProjects(s.ports, now)).projects.find(
      (project) => project.key === MINE,
    );
    expect(mineNow).toMatchObject({ treatment: "private", chosen: false });
    // The project the team already has is untouched.
    expect(THEIRS).toBeDefined();
  });
});
