/**
 * A person who leaves takes everything that is theirs alone to an organization of their own, and
 * nothing of it is left where it was. The proof is not a list of tables: it asks the catalog for
 * every table that has an `org_id` and every column that can hold an id or a key, and looks in each
 * for what the person had.
 */
import {
  chooseTreatment,
  confirmFact,
  createNamedProject,
  joinProjects,
  leaveTeam,
} from "@uketsugi/core";
import { beforeAll, expect, test } from "vitest";
import { DEPARTURE } from "../src/move.ts";
import {
  ADD_PERSON,
  onEachHost,
  organizationOfThree,
  type Host,
  type People,
} from "./support/leave-world.ts";

const SHARED = "github.com/acme/shared-repo";
const PRIVATE = "github.com/bob/private-repo";
const OLD_NAME = "github.com/bob/old-name";
const FOLDER = "file://bobs-laptop/home/bob/notes";

/** Every table that has an `org_id`, with its columns that can hold an id or a key. */
async function idColumns(host: Host): Promise<Map<string, string[]>> {
  const rows = await host.rows(`select table_name as t, column_name as c, data_type as d
    from information_schema.columns
    where table_schema = 'public' and table_name in (
      select table_name from information_schema.columns
      where table_schema = 'public' and column_name = 'org_id')
    order by 1, ordinal_position`);
  const tables = new Map<string, string[]>();
  for (const row of rows) {
    const columns = tables.get(String(row.t)) ?? [];
    if (row.d === "uuid" || row.d === "text") columns.push(String(row.c));
    tables.set(String(row.t), columns);
  }
  return tables;
}

const list = (values: readonly string[]) =>
  `array[${values.map((v) => `'${v}'`).join(",")}]::text[]`;

/** For each table, how many rows of the organization have any id or key column equal to one of `needles`. */
async function holding(
  host: Host,
  org: string,
  needles: readonly string[],
): Promise<Record<string, number>> {
  const found: Record<string, number> = {};
  for (const [table, columns] of await idColumns(host)) {
    const tests = columns.map((column) => `${column}::text = any(${list(needles)})`);
    const [row] = await host.rows(
      `select count(*)::int as n from ${table} where org_id = '${org}' and (${tests.join(" or ")})`,
    );
    if (Number(row?.n) > 0) found[table] = Number(row?.n);
  }
  return found;
}

async function column(host: Host, statement: string): Promise<string[]> {
  return (await host.rows(statement)).map((row) => String(row.v));
}

onEachHost("leaving", (open) => {
  let host: Host;
  let s: People;
  beforeAll(async () => {
    host = open();
    s = await organizationOfThree(host.store);
  });
  test("every table of the schema is one the departure has a rule for", async () => {
    const tables = [...(await idColumns(host)).keys()].sort();
    expect(Object.keys(DEPARTURE).sort()).toEqual(tables);
  });

  test("everything of Bob's alone moves, and not a row, an id or a key of it is left in the old organization", async () => {
    const { bob, ann, cy } = s;
    const calls = (project: string) => s.calls(bob, project);
    // What stays: a project shared with the team, and what Ann and Cy hold.
    const shared = await calls(SHARED)("publish_fact", {
      claim: "Shared by bob: money is integers",
      citations: "src/money.ts:1",
    });
    await calls(SHARED)("publish_task", { title: "Shared task of bob" });
    const annsShared = await s.calls(ann, SHARED)("publish_fact", {
      claim: "Ann's note on the shared repo",
      citations: "src/a.ts:1",
    });
    await s.calls(ann, "github.com/ann/private")("publish_fact", {
      claim: "Ann private only",
      citations: "x.ts:1",
    });
    await s.calls(cy, "github.com/cy/private")("publish_fact", {
      claim: "Cy private only",
      citations: "x.ts:1",
    });
    // Bob's own: facts with a chain, a citation of a shared fact, a task with a lease.
    const first = await calls(PRIVATE)("publish_fact", {
      claim: "Bob private fact one",
      citations: "src/a.ts:1",
    });
    await calls(PRIVATE)("update_fact", { id: first.id, claim: "Bob private fact one, corrected" });
    await calls(PRIVATE)("publish_fact", {
      claim: "Bob private fact citing a shared one",
      citations: ["src/b.ts:2", { kind: "fact", fact: shared.id }],
    });
    const task = await calls(PRIVATE)("publish_task", { title: "Bob private task" });
    await calls(PRIVATE)("claim_task", { id: task.task.id });
    // A fact shared later that cites a private one: the reverse.
    await calls(SHARED)("publish_fact", {
      claim: "Shared by bob later, resting on a private one",
      citations: ["src/c.ts:3", { kind: "fact", fact: first.id }],
    });
    await s.ports.store.directory.names(bob.orgId, [bob.principalId]);
    await chooseTreatment(s.ports, bob, { project: SHARED, treatment: "shared" }, ADD_PERSON);
    // A named project, a folder, and a project joined into another.
    const side = await createNamedProject(s.ports, bob, { slug: "side-notes", name: "Side notes" });
    await calls(side.key)("publish_fact", {
      claim: "Bob fact in his named project",
      citations: "n.ts:1",
    });
    await calls(FOLDER)("publish_fact", { claim: "Bob fact in a folder", citations: "f.ts:1" });
    await calls(OLD_NAME)("publish_fact", {
      claim: "Bob fact in the repository he renamed",
      citations: "o.ts:1",
    });
    await joinProjects(s.ports, bob, { from: OLD_NAME, into: PRIVATE });
    // A session's note, a turn not yet read, a reading waiting, and a confirmation of Ann's shared fact.
    const session = await host.store.sessions.latest(bob.orgId, bob.principalId, PRIVATE);
    if (session === null) throw new Error("no session");
    await host.store.sessions.setNote(bob.orgId, session.id, {
      text: "Where bob stopped",
      final: false,
      at: s.clock.now(),
    });
    await host.store.sessions.addTurn(bob.orgId, session.id, {
      id: s.ports.ids.uuid(),
      request: "do it",
      answer: null,
      at: s.clock.now(),
    });
    await host.store.jobs.armDigest(
      bob.orgId,
      session.id,
      new Date(s.clock.now().getTime() + 600_000),
    );
    await chooseTreatment(s.ports, ann, { project: SHARED, treatment: "shared" }, ADD_PERSON);
    const bobNow = (await host.store.directory.callerOf(bob.orgId, bob.principalId)) ?? bob;
    await confirmFact(s.ports, bobNow, annsShared.id, { checked: "read it" });

    // What there is to find.
    const sessions = await column(
      host,
      `select id as v from sessions where org_id = '${bob.orgId}' and principal_id = '${bob.principalId}'`,
    );
    const ownFacts = await column(
      host,
      `select id as v from facts where org_id = '${bob.orgId}' and audience_id = '${bob.privateAudienceId}'`,
    );
    const ownTasks = await column(
      host,
      `select id as v from tasks where org_id = '${bob.orgId}' and audience_id = '${bob.privateAudienceId}'`,
    );
    const memory = [
      bob.privateAudienceId,
      ...sessions,
      ...ownFacts,
      ...ownTasks,
      PRIVATE,
      OLD_NAME,
      FOLDER,
      side.key,
    ];
    expect(ownFacts.length).toBeGreaterThanOrEqual(5);
    expect(sessions.length).toBeGreaterThanOrEqual(4);
    const before = await holding(host, bob.orgId, memory);
    // It is in all of these: the rows of every table that can hold a person's own memory.
    expect(Object.keys(before).sort()).toEqual([
      "audience_head",
      "audiences",
      "cited_facts",
      "events",
      "facts",
      "outbox",
      "project_choices",
      "project_names",
      "projects",
      "session_turns",
      "sessions",
      "tasks",
    ]);
    const annBefore = await holding(host, ann.orgId, [ann.privateAudienceId, cy.privateAudienceId]);

    const now = await leaveTeam(s.ports, bob);
    expect(now.principalId).toBe(bob.principalId);
    expect(now.orgId).not.toBe(bob.orgId);

    // Nothing of it is in the old organization, in any column of any table.
    expect(await holding(host, bob.orgId, memory)).toEqual({});
    // Of the person themselves the old organization holds a removed person's row, and what they shared.
    const mine = await holding(host, bob.orgId, [bob.principalId]);
    expect(Object.keys(mine).sort()).toEqual(
      ["confirmations", "events", "facts", "principals", "tasks"].filter((t) => t in mine).sort(),
    );
    for (const table of ["facts", "tasks", "events", "confirmations"]) {
      const [row] = await host.rows(
        `select count(*)::int as n from ${table} where org_id = '${bob.orgId}' and audience_id = '${bob.privateAudienceId}'`,
      );
      expect(row?.n).toBe(0);
    }
    // All of it is in the new one, as it was, except what could not cross: a citation to a fact that
    // stays is cut, and the fact that cited it is flagged, with the flag's entry in its log.
    const after = await holding(host, now.orgId, memory);
    expect(after).toEqual({
      ...before,
      cited_facts: (before.cited_facts ?? 0) - 1,
      events: (before.events ?? 0) + 1,
      flags: 1,
    });
    // The others are untouched.
    expect(await holding(host, ann.orgId, [ann.privateAudienceId, cy.privateAudienceId])).toEqual(
      annBefore,
    );
  });
});
