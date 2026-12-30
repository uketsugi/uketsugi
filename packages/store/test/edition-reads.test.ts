/** What an edition asks of the store by name: who is in an organization, who has left, what a person holds, and the sweep of sessions nothing will read. */
import { DELETE_ACCOUNT_WORDS } from "@uketsugi/contracts";
import { deleteAccount, leaveTeam } from "@uketsugi/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import pg from "pg";
import { createTestDatabase, TEST_POSTGRES_URL } from "@uketsugi/testkit";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  administers,
  dropEmptySessions,
  hasSessionIn,
  holdPerson,
  holdSubject,
  lastLeftAt,
  countLivePeople,
  livePeople,
  openInvitations,
  organizationsEverIn,
  projectsHeld,
  sessionsBegunSince,
  sessionsHeld,
  turnsWaitingSince,
  wasErased,
} from "../src/index.ts";
import { startEngine, type Engine } from "../src/embedded.ts";
import { openServerStore } from "../src/server-postgres.ts";
import { createStore } from "../src/store.ts";
import { migrate } from "../src/migrations.ts";
import { organizationOfThree, type People } from "./support/leave-world.ts";

let engine: Engine;
let s: People;
/** The edition sees the database as the extension is told of it: no types. */
let db: Kysely<unknown>;

beforeAll(async () => {
  engine = await startEngine();
  await migrate(engine.db);
  db = engine.db as unknown as Kysely<unknown>;
  s = await organizationOfThree(createStore(engine.db, () => engine.close()));
});
afterAll(() => engine.close());

describe("the people of an organization", () => {
  test("are the ones who are in it now, found by organization, by person or by sign-in id", async () => {
    const names = (people: { subject: string }[]) =>
      people.map((one) => one.subject.slice(-6)).sort();
    const here = await livePeople(db, { orgId: s.ann.orgId });
    expect(names(here)).toHaveLength(3);
    expect(here.filter((one) => one.administrator).map((one) => one.id)).toEqual([
      s.ann.principalId,
    ]);
    expect(await countLivePeople(db, { orgId: s.ann.orgId }, 2)).toBe(2);
    expect(await countLivePeople(db, { orgId: s.ann.orgId }, 10)).toBe(3);
    expect(await countLivePeople(db, { id: "00000000-0000-7000-8000-000000000000" }, 1)).toBe(0);
    const bob = await livePeople(db, { id: s.bob.principalId });
    expect(bob).toEqual([
      {
        orgId: s.ann.orgId,
        id: s.bob.principalId,
        subject: "https://idp.example#bob",
        administrator: false,
      },
    ]);
    expect(await livePeople(db, { subject: "https://idp.example#bob" })).toEqual(bob);
    expect(await livePeople(db, { orgId: s.ann.orgId, id: s.cy.principalId })).toHaveLength(1);
    expect(await administers(db, { orgId: s.ann.orgId, id: s.ann.principalId })).toBe(true);
    expect(await administers(db, { orgId: s.bob.orgId, id: s.bob.principalId })).toBe(false);
  });

  test("do not include a person who has left, who is still named by what they were", async () => {
    await leaveTeam(s.ports, s.cy);
    const now = (await livePeople(db, { orgId: s.ann.orgId })).map((one) => one.id);
    expect(now).not.toContain(s.cy.principalId);
    expect(now).toHaveLength(2);
    // Cy is somewhere else, alone, and the organization they left holds their old row.
    expect(await livePeople(db, { id: s.cy.principalId })).toHaveLength(1);
    expect(await organizationsEverIn(db, s.cy.principalId)).toHaveLength(3);
    const [mine] = await livePeople(db, { id: s.cy.principalId });
    expect(mine?.orgId).not.toBe(s.ann.orgId);
    expect(await holdPerson(db, s.cy.principalId)).toEqual([mine?.orgId]);
    expect(await lastLeftAt(db, s.cy.principalId, mine!.orgId)).toBeInstanceOf(Date);
    expect(await lastLeftAt(db, s.bob.principalId, s.ann.orgId)).toBeNull();
  });

  test("tell an account deleted from one that was never made", async () => {
    const subject = "https://idp.example#bob";
    expect(await wasErased(db, subject)).toBe(false);
    await holdSubject(db, subject);
    await deleteAccount(s.ports, s.bob, { confirm: DELETE_ACCOUNT_WORDS });
    expect(await wasErased(db, subject)).toBe(true);
    expect(await livePeople(db, { subject })).toEqual([]);
  });
});

describe("what a person holds", () => {
  const who = () => ({ orgId: s.ann.orgId, principalId: s.ann.principalId });
  const day = 86_400_000;

  test("is counted to a bound, by session, project, waiting turn and open invitation", async () => {
    const at = new Date("2100-01-01T00:00:00Z");
    const insert = (id: string, project: string | null, last: Date) =>
      sql`insert into sessions (org_id, id, principal_id, display_id, client_name, project, first_call_at, last_call_at, calls, refused_calls)
        values (${who().orgId}, ${id}, ${who().principalId}, ${id}, 'test', ${project}, ${last}, ${last}, 1, 0)`.execute(
        db,
      );
    await sql`insert into projects (org_id, key, kind) values (${who().orgId}, 'p1', 'named'), (${who().orgId}, 'p2', 'named')`.execute(
      db,
    );
    await insert(crypto.randomUUID(), "p1", at);
    await insert(crypto.randomUUID(), "p1", new Date(at.getTime() - 3 * day));
    await insert(crypto.randomUUID(), "p2", new Date(at.getTime() - 3 * day));
    await insert(crypto.randomUUID(), null, new Date(at.getTime() - 3 * day));
    const since = new Date(at.getTime() - day);
    expect(await sessionsBegunSince(db, who(), 10, since)).toBe(1);
    expect(await sessionsHeld(db, who(), 10)).toBe(4);
    expect(await sessionsHeld(db, who(), 2)).toBe(2);
    expect(await projectsHeld(db, who(), 10)).toBe(2);
    expect(await hasSessionIn(db, who(), "p2")).toBe(true);
    expect(await hasSessionIn(db, who(), "p3")).toBe(false);
    expect(await turnsWaitingSince(db, who(), 10, since)).toBe(0);
    expect(await openInvitations(db, who(), 10, new Date())).toBe(0);
  });

  test("leaves a session nothing will read to be dropped, and keeps one that holds a call", async () => {
    const old = new Date("2000-01-01T00:00:00Z");
    const empty = crypto.randomUUID();
    await sql`insert into sessions (org_id, id, principal_id, display_id, client_name, first_call_at, last_call_at, calls, refused_calls)
      values (${who().orgId}, ${empty}, ${who().principalId}, 'e', 'test', ${old}, ${old}, 0, 0)`.execute(
      db,
    );
    await dropEmptySessions(db, new Date("2001-01-01T00:00:00Z"));
    const left = await sql<{
      id: string;
    }>`select id from sessions where org_id = ${who().orgId}`.execute(db);
    expect(left.rows.map((row) => row.id)).not.toContain(empty);
    expect(left.rows).toHaveLength(4);
  });
});

describe.runIf(TEST_POSTGRES_URL !== "")(
  "on a connection that was made without the store's names, as an operator's command makes its own",
  () => {
    test("the reads answer as they do on the store's own", async () => {
      const database = await createTestDatabase();
      const store = await openServerStore({ connectionString: database.url });
      const people = await organizationOfThree(store, 77);
      const plain = new Kysely<unknown>({
        dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: database.url }) }),
      });
      const here = await livePeople(plain, { orgId: people.ann.orgId });
      expect(here.map((one) => one.id).sort()).toEqual(
        [people.ann, people.bob, people.cy].map((one) => one.principalId).sort(),
      );
      expect(
        await administers(plain, { orgId: people.ann.orgId, id: people.ann.principalId }),
      ).toBe(true);
      expect(await organizationsEverIn(plain, people.bob.principalId)).toHaveLength(2);
      expect(await holdPerson(plain, people.bob.principalId)).toEqual([people.ann.orgId]);
      expect(await wasErased(plain, "https://idp.example#bob")).toBe(false);
      await plain.destroy();
      await store.close();
      await database.drop();
    });
  },
);
