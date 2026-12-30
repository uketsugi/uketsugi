/**
 * A person has a row in every table of the schema that has an `org_id`, and each of the four things
 * that take a person's rows away or elsewhere does to it what `DEPARTURE` says: leaving a team,
 * joining one, deleting a project and deleting the account. A table added later with no row
 * planted here fails the first test; one with a line in `DEPARTURE` and no code that moves or
 * deletes its rows fails the second.
 */
import { DELETE_ACCOUNT_WORDS } from "@uketsugi/contracts";
import {
  chooseTreatment,
  deleteAccount,
  deleteProject,
  joinTeam,
  leaveTeam,
  type Caller,
} from "@uketsugi/core";
import { beforeAll, describe, expect, test } from "vitest";
import { HOLDERS } from "../src/forget.ts";
import { DEPARTURE, type Effect, type Operation, type Rule } from "../src/move.ts";
import { idColumns } from "./support/catalog.ts";
import {
  ADD_PERSON,
  onEachHost,
  organizationOfThree,
  type Host,
  type People,
} from "./support/leave-world.ts";

/** What is planted for one person: ids that a probe looks for. */
interface Planted {
  readonly org: string;
  readonly person: string;
  readonly audience: string;
  readonly everyone: string;
  readonly project: string;
  readonly fact: string;
  readonly task: string;
  readonly session: string;
  readonly credential: string;
  readonly invitation: string;
  readonly tokens: number;
}

/** For each table, the rows of an organization that are the one planted: what to ask of the table. */
const PLANTED: Record<string, (p: Planted) => string> = {
  principals: (p) => `id = '${p.person}'`,
  credentials: (p) => `id = '${p.credential}'`,
  audiences: (p) => `id = '${p.audience}'`,
  audience_head: (p) => `audience_id = '${p.audience}'`,
  audience_members: (p) => `principal_id = '${p.person}' and audience_id = '${p.everyone}'`,
  projects: (p) => `key = '${p.project}'`,
  project_choices: (p) => `principal_id = '${p.person}' and project = '${p.project}'`,
  project_names: (p) => `principal_id = '${p.person}' and project = '${p.project}'`,
  sessions: (p) => `id = '${p.session}'`,
  session_turns: (p) => `session_id = '${p.session}'`,
  facts: (p) => `id = '${p.fact}'`,
  fact_idents: (p) => `fact_id = '${p.fact}'`,
  cited_facts: (p) => `fact_id = '${p.fact}'`,
  confirmations: (p) => `fact_id = '${p.fact}' and person = '${p.person}'`,
  flags: (p) => `fact_id = '${p.fact}'`,
  events: (p) => `subject = '${p.fact}'`,
  rulings: (p) => `fact_id = '${p.fact}'`,
  outbox: (p) => `subject = '${p.fact}'`,
  tasks: (p) => `id = '${p.task}'`,
  task_notes: (p) => `task_id = '${p.task}'`,
  invitations: (p) => `id = '${p.invitation}'`,
  model_spend: (p) => `tokens = ${p.tokens}`,
};

let made = 0;

const count = async (host: Host, table: string, org: string, where: string): Promise<number> =>
  Number(
    (
      await host.rows(
        `select count(*)::int as n from ${table} where org_id = '${org}' and ${where}`,
      )
    )[0]?.n,
  );

/**
 * Gives the person a row in every table: facts, a task and a session through the app, and the
 * rest where the app has no way to (a credential, an invitation, a ruling) by statement. One fact
 * replaced another, so that a chain and a ruling that holds the fact are among them.
 */
async function plant(host: Host, s: People, who: Caller): Promise<Planted> {
  made += 1;
  // A folder: a repository's choice is dropped when its person goes, a folder's goes with them.
  const project = `file://planted-${made}/home/notes`;
  const { orgId: org, principalId: person, privateAudienceId: audience } = who;
  const call = s.calls(who, project);
  const older = await call("publish_fact", { claim: `Older rule ${made}`, citations: "a.ts:1" });
  const fact = (await call("publish_fact", { claim: `Newer rule ${made}`, citations: "a.ts:2" }))
    .id;
  const task = (await call("publish_task", { title: `A task ${made}` })).task.id;
  const session = await host.store.sessions.latest(org, person, project);
  if (session === null) throw new Error("no session");
  await host.store.sessions.addTurn(org, session.id, {
    id: s.ports.ids.uuid(),
    request: "do it",
    answer: null,
    at: s.clock.now(),
  });
  const group = (
    await host.rows(`select id from audiences where org_id = '${org}' and name = 'everyone'`)
  )[0]?.id;
  // A choice that names a group, which a person alone in their organization cannot make.
  const chosen = (await count(host, "principals", org, "true")) > 1 ? `'${audience}'` : "null";
  const id = () => s.ports.ids.uuid();
  const [credential, invitation, tokens] = [id(), id(), 424242 + made];
  const at = `'2026-01-01T00:00:00Z'`;
  await host.rows(
    `update facts set status = 'superseded', superseded_by = '${fact}' where org_id = '${org}' and id = '${older.id}'`,
  );
  const name = `github.com/acme/old-name-${made}`;
  for (const statement of [
    `insert into credentials (org_id, id, principal_id, kind, label, token_hash, created_at)
      values ('${org}', '${credential}', '${person}', 'agent', 'planted', convert_to('planted-${made}', 'UTF8'), ${at})`,
    `insert into project_choices (org_id, principal_id, project, audience_id)
      values ('${org}', '${person}', '${project}', ${chosen})
      on conflict (org_id, principal_id, project) do update set audience_id = excluded.audience_id`,
    `insert into project_names (org_id, principal_id, name, project)
      values ('${org}', '${person}', '${name}', '${project}')`,
    `insert into fact_idents (org_id, fact_id, ident) values ('${org}', '${fact}', 'planted${made}')`,
    `insert into cited_facts (org_id, fact_id, cited_fact) values ('${org}', '${fact}', '${older.id}')
      on conflict do nothing`,
    `insert into confirmations (org_id, fact_id, person, audience_id, at)
      values ('${org}', '${fact}', '${person}', '${audience}', ${at}) on conflict do nothing`,
    `insert into flags (org_id, id, audience_id, fact_id, kind, raised_by_person, at)
      values ('${org}', '${id()}', '${audience}', '${fact}', 'marked_stale', '${person}', ${at})`,
    `insert into rulings (org_id, id, audience_id, decision, fact_id, decided_by_person, reasons, at)
      values ('${org}', '${id()}', '${audience}', 'merge_duplicate', '${fact}', '${person}', '{}'::jsonb, ${at})`,
    `insert into outbox (org_id, id, audience_id, kind, subject, run_after)
      values ('${org}', '${id()}', '${audience}', 'consolidate', '${fact}', ${at})`,
    `insert into task_notes (org_id, task_id, id, audience_id, kind, author, session, text, at)
      values ('${org}', '${task}', '${id()}', '${audience}', 'note', '${person}', '${session.id}', 'planted', ${at})`,
    `insert into invitations (org_id, id, token_hash, created_by, created_at, expires_at)
      values ('${org}', '${invitation}', convert_to('invited-${made}', 'UTF8'), '${person}', ${at}, ${at})`,
    `insert into model_spend (org_id, at, tokens, principal_id)
      values ('${org}', ${at}, ${tokens}, '${person}')`,
  ]) {
    await host.rows(statement);
  }
  return {
    org,
    person,
    audience,
    // A person alone in their organization is in no group.
    everyone: typeof group === "string" ? group : "00000000-0000-0000-0000-000000000000",
    project,
    fact,
    task,
    session: session.id,
    credential,
    invitation,
    tokens,
  };
}

type Row = Record<string, unknown>;

/** Every column of the planted row in each table, whole, so that no column has to be named. */
async function rowsOf(host: Host, org: string, p: Planted): Promise<Record<string, Row[]>> {
  const found: Record<string, Row[]> = {};
  for (const [table, where] of Object.entries(PLANTED)) {
    const rows = await host.rows(
      `select to_jsonb(t) as r from ${table} t where org_id = '${org}' and ${where(p)} order by 1`,
    );
    found[table] = rows.map((row) => row.r as Row);
  }
  return found;
}

/** What each table holds of the planted row, in the organization. */
async function seen(host: Host, org: string, p: Planted): Promise<Record<string, number>> {
  const found: Record<string, number> = {};
  for (const [table, where] of Object.entries(PLANTED)) {
    found[table] = await count(host, table, org, where(p));
  }
  return found;
}

/**
 * Compares what each table holds after with what `DEPARTURE` says of the operation. `elsewhere` is
 * the organization the person's rows go to, where there is one.
 */
async function expectEffects(
  host: Host,
  p: Planted,
  mine: Bystander,
  operation: Operation,
  elsewhere?: string,
): Promise<void> {
  const before = mine.before;
  const here = await seen(host, p.org, p);
  const there = elsewhere === undefined ? undefined : await seen(host, elsewhere, p);
  for (const [table, line] of Object.entries(DEPARTURE)) {
    const rule: Rule = line;
    const effect: Effect = rule[operation];
    if (effect === "none") continue;
    const had = before[table] ?? 0;
    const why = `${table} on ${operation}`;
    expect(had, `${why}: no row was planted`).toBeGreaterThan(0);
    if (effect === "stays") expect(here[table], why).toBe(had);
    else expect(here[table], why).toBe(0);
    // A person keeps their id, so what is theirs by it is looked for only in the rows that moved.
    if (effect === "moves" && there !== undefined) expect(there[table], why).toBe(had);
    if (effect !== "stays" && effect !== "moves") continue;
    // The row that is left is the row that was, but for the columns DEPARTURE names.
    const now = await rowsOf(host, effect === "moves" && elsewhere ? elsewhere : p.org, p);
    const was = mine.rows[table] ?? [];
    const is = now[table] ?? [];
    expect(
      is.map((row) => kept(row, rule, operation)),
      `${why}: the rows`,
    ).toEqual(was.map((row) => kept(row, rule, operation)));
    expectRewritten(why, rule, operation, was, is);
  }
}

/** What the line says is emptied is null where it says so, and what it says changed is different. */
function expectRewritten(why: string, rule: Rule, operation: Operation, was: Row[], is: Row[]) {
  const emptied = rule.emptied?.[operation];
  if (emptied !== undefined) {
    expect(
      was.map((row) => row[emptied] !== null),
      `${why}: ${emptied} was planted`,
    ).toEqual(was.map(() => true));
    expect(
      is.map((row) => row[emptied]),
      `${why}: ${emptied} is emptied`,
    ).toEqual(is.map(() => null));
  }
  for (const column of rule.changes?.[operation] ?? []) {
    expect(
      is.map((row, n) => row[column] !== was[n]?.[column]),
      `${why}: ${column} is changed`,
    ).toEqual(is.map(() => true));
  }
}

/** A row without its organization and the columns DEPARTURE says this operation rewrites. */
function kept(row: Row, rule: Rule, operation: Operation) {
  const rest = { ...row };
  delete rest.org_id;
  for (const column of [rule.emptied?.[operation], ...(rule.changes?.[operation] ?? [])]) {
    if (column !== undefined) delete rest[column];
  }
  return rest;
}

/** What a row that is not the operation's to touch held before, and must hold after, in each table. */
interface Bystander {
  readonly planted: Planted;
  readonly before: Record<string, number>;
  readonly rows: Record<string, Row[]>;
  /** The bystander's project is the operation's person's too: it writes to the same log. */
  readonly sameLog: boolean;
}

/** The rows of everyone and everything else are what they were, in every table. */
async function expectUntouched(host: Host, others: Bystander[], operation: string): Promise<void> {
  for (const { planted, before, rows, sameLog } of others) {
    const after = await seen(host, planted.org, planted);
    const whole = await rowsOf(host, planted.org, planted);
    // Deleting another project of the same person is an event in the log they share.
    if (sameLog)
      for (const row of [...whole.audience_head!, ...rows.audience_head!]) delete row.last_seq;
    for (const table of Object.keys(PLANTED)) {
      expect(before[table], `${table}: no bystander row was planted`).toBeGreaterThan(0);
      expect(after[table], `${table} of ${planted.project} on ${operation}`).toBe(before[table]);
      expect(whole[table], `${table} of ${planted.project} on ${operation}: the rows`).toEqual(
        rows[table],
      );
    }
  }
}

const bystander = async (host: Host, planted: Planted, sameLog = false): Promise<Bystander> => ({
  planted,
  sameLog,
  before: await seen(host, planted.org, planted),
  rows: await rowsOf(host, planted.org, planted),
});

onEachHost("a person's rows in every table", (open) => {
  let host: Host;
  beforeAll(() => {
    host = open();
  });

  test("every table that has an org_id has a row planted, and a line in DEPARTURE", async () => {
    const tables = [...(await idColumns(host)).keys()].sort();
    expect(Object.keys(PLANTED).sort()).toEqual(tables);
    expect(Object.keys(DEPARTURE).sort()).toEqual(tables);
  });

  /**
   * Bob, in a team of three, with a row in every table in two projects, and Cy beside him with
   * rows in every table of a project of his own: what is not Bob's, and what is Bob's in another
   * project, is what a deletion of one project must leave as it is.
   */
  async function bob() {
    const s = await organizationOfThree(host.store, 9100 + made, `-e${made}`);
    const caller = (await host.store.directory.callerOf(s.bob.orgId, s.bob.principalId)) ?? s.bob;
    const cy = (await host.store.directory.callerOf(s.cy.orgId, s.cy.principalId)) ?? s.cy;
    const planted = await plant(host, s, caller);
    const other = await plant(host, s, caller);
    const theirs = await plant(host, s, cy);
    return {
      s,
      caller,
      planted,
      mine: await bystander(host, planted),
      other: await bystander(host, other, true),
      cy: await bystander(host, theirs),
    };
  }

  test("leaving moves each table's rows as DEPARTURE says, and touches nobody else's", async () => {
    const { s, caller, planted, mine, other, cy } = await bob();
    const now = await leaveTeam(s.ports, caller);
    await expectEffects(host, planted, mine, "leave", now.orgId);
    await expectEffects(host, other.planted, other, "leave", now.orgId);
    await expectUntouched(host, [cy], "leave");
  });

  test("joining a team moves each table's rows as DEPARTURE says, and touches nobody else's", async () => {
    const s = await organizationOfThree(host.store, 9300 + made, `-e${made}`);
    const dan = await s.signIn(`dan-e${made}`);
    const cy = (await host.store.directory.callerOf(s.cy.orgId, s.cy.principalId)) ?? s.cy;
    const planted = await plant(host, s, dan);
    const mine = await bystander(host, planted);
    const theirs = await bystander(host, await plant(host, s, cy));
    const joined = await joinTeam(s.ports, dan, { invitation: await s.invite(), name: "dan" });
    await expectEffects(host, planted, mine, "join", joined.caller.orgId);
    await expectUntouched(host, [theirs], "join");
  });

  test("deleting a project deletes each table's rows as DEPARTURE says, and leaves everything else", async () => {
    const { s, caller, planted, mine, other, cy } = await bob();
    await deleteProject(s.ports, caller, { project: planted.project });
    await expectEffects(host, planted, mine, "project");
    await expectUntouched(host, [other, cy], "project");
  });

  test("deleting the account deletes each table's rows as DEPARTURE says, and leaves everyone else's", async () => {
    const { s, caller, planted, mine, other, cy } = await bob();
    await deleteAccount(s.ports, caller, { confirm: DELETE_ACCOUNT_WORDS });
    await expectEffects(host, planted, mine, "account");
    await expectEffects(host, other.planted, other, "account");
    await expectUntouched(host, [cy], "account");
  });

  /**
   * Each thing that holds a project's record holds it by itself: Bob is the one person with a
   * stake in the project, and one row of somebody else's, in one table of `HOLDERS` and no other,
   * keeps the record when Bob's project is deleted, when his account is, and when he leaves. With
   * no such row the record goes (the control), so the cases can tell.
   */
  describe("what holds a project's record", () => {
    const KEPT: Record<string, (org: string, cy: string, audience: string, key: string) => string> =
      {
        facts: (org, cy, audience, key) =>
          `insert into facts (org_id, id, audience_id, project, claim, status, author, content_hash, claim_hash, created_at, updated_at)
          values ('${org}', gen_random_uuid(), '${audience}', '${key}', 'Cy holds', 'unconfirmed', '${cy}', '\\x00', '\\x00', now(), now())`,
        tasks: (org, cy, audience, key) =>
          `insert into tasks (org_id, id, audience_id, project, title, state, version, tracked, publisher, created_at, updated_at)
          values ('${org}', gen_random_uuid(), '${audience}', '${key}', 'Cy holds', 'open', 1, false, '${cy}', now(), now())`,
        sessions: (org, cy, _audience, key) =>
          `insert into sessions (org_id, id, principal_id, display_id, client_name, project, first_call_at, last_call_at, refused_calls, calls)
          values ('${org}', gen_random_uuid(), '${cy}', 'cy-held', 'claude-code', '${key}', now(), now(), 0, 0)`,
        project_choices: (org, cy, _audience, key) =>
          `insert into project_choices (org_id, principal_id, project) values ('${org}', '${cy}', '${key}')`,
        project_names: (org, cy, _audience, key) =>
          `insert into project_names (org_id, principal_id, name, project) values ('${org}', '${cy}', 'cy-name-${made}', '${key}')`,
      };

    test("the cases are one for each entry of HOLDERS", () => {
      expect(Object.keys(KEPT).sort()).toEqual(HOLDERS.map(([table]) => table).sort());
    });

    for (const holder of [undefined, ...Object.keys(KEPT)]) {
      for (const operation of ["project", "account", "leave"] as const) {
        const title = holder === undefined ? "nothing but Bob" : `only a row of ${holder}`;
        test(`${title} holds a project's record against ${operation}: ${holder === undefined ? "it goes" : "it stays"}`, async () => {
          made += 1;
          const s = await organizationOfThree(host.store, 9600 + made, `-h${made}`);
          const bobNow =
            (await host.store.directory.callerOf(s.bob.orgId, s.bob.principalId)) ?? s.bob;
          const key = `github.com/acme/held-${made}`;
          await s.calls(bobNow, key)("publish_fact", {
            claim: `Bob's ${made}`,
            citations: "h.ts:1",
          });
          const everyone = bobNow.groups.find((group) => group.name === "everyone")?.id ?? "";
          if (holder !== undefined)
            await host.rows(KEPT[holder]?.(bobNow.orgId, s.cy.principalId, everyone, key) ?? "");
          if (operation === "project") await deleteProject(s.ports, bobNow, { project: key });
          if (operation === "account")
            await deleteAccount(s.ports, bobNow, { confirm: DELETE_ACCOUNT_WORDS });
          if (operation === "leave") await leaveTeam(s.ports, bobNow);
          expect(await count(host, "projects", bobNow.orgId, `key = '${key}'`)).toBe(
            holder === undefined ? 0 : 1,
          );
        });
      }
    }
  });

  describe("a project that others hold things in", () => {
    const SHARED = "github.com/acme/held-by-others";

    test("a teammate's name for a project keeps its record when the person deletes it", async () => {
      const { s, caller, planted } = await bob();
      await host.rows(
        `insert into project_names (org_id, principal_id, name, project)
          values ('${planted.org}', '${s.cy.principalId}', 'github.com/cy/old-${made}', '${planted.project}')`,
      );
      await deleteProject(s.ports, caller, { project: planted.project });
      expect(await count(host, "projects", planted.org, `key = '${planted.project}'`)).toBe(1);
    });

    test("a note on another person's task goes with the account of the person who wrote it", async () => {
      const { s, caller, planted } = await bob();
      const theirs = (await s.calls(s.cy, SHARED)("publish_task", { title: "Cy's task" })).task.id;
      await host.rows(
        `insert into task_notes (org_id, task_id, id, audience_id, kind, author, session, text, at)
          select org_id, id, '${s.ports.ids.uuid()}', audience_id, 'note', '${caller.principalId}', '${planted.session}', 'a note on cy', now()
          from tasks where org_id = '${planted.org}' and id = '${theirs}'`,
      );
      await deleteAccount(s.ports, caller, { confirm: DELETE_ACCOUNT_WORDS });
      expect(await count(host, "task_notes", planted.org, `author = '${caller.principalId}'`)).toBe(
        0,
      );
    });

    test("a project's record stays while a group's fact still names it", async () => {
      const s = await organizationOfThree(host.store, 9500 + made, `-e${(made += 1)}`);
      const bobNow = (await host.store.directory.callerOf(s.bob.orgId, s.bob.principalId)) ?? s.bob;
      await s.calls(bobNow, SHARED)("publish_fact", {
        claim: "Bob's group fact",
        citations: "g.ts:1",
      });
      await chooseTreatment(s.ports, bobNow, { project: SHARED, treatment: "shared" }, ADD_PERSON);
      await s.calls(bobNow, SHARED)("publish_fact", {
        claim: "Bob's shared note",
        citations: "g.ts:2",
      });
      const cy = (await host.store.directory.callerOf(s.cy.orgId, s.cy.principalId)) ?? s.cy;
      await s.calls(cy, SHARED)("search_facts", { query: "Bob's shared note" });
      await leaveTeam(s.ports, bobNow);
      await deleteProject(s.ports, cy, { project: SHARED });
      expect(await count(host, "facts", cy.orgId, `project = '${SHARED}'`)).toBeGreaterThan(0);
      expect(await count(host, "projects", cy.orgId, `key = '${SHARED}'`)).toBe(1);
    });
  });
});
