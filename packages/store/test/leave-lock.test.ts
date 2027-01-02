/**
 * The departure moves what hangs off a session before it moves the session. A write that names the
 * session and arrives in between must wait for the departure, not land in the old place and not
 * break it. The departure is paused between those statements, on a server, and a write of each
 * kind named in the ticket lands in the pause.
 */
import { chooseTreatment, exportMine, leaveTeam } from "@uketsugi/core";
import { eventually, TEST_POSTGRES_URL } from "@uketsugi/testkit";
import pg from "pg";
import { beforeAll, expect, onTestFinished, test } from "vitest";
import {
  ADD_PERSON,
  onEachHost,
  organizationOfThree,
  type Host,
  type People,
} from "./support/leave-world.ts";

const PRIVATE = "github.com/bob/lock-private";
const MOVED = /moved to another organization/;
/** The writes that do not wait for the departure: a download is read as of before it, and a model's cost is kept with no person. */
const WRITES_NOT_WAITING = 2;
const CLIENT = { name: "claude-code", version: null, conversationId: "lock-1" };

let made = 0;

onEachHost("writes in the middle of the departure", (open) => {
  let host: Host;
  beforeAll(() => {
    host = open();
  });

  /** Every write the ticket names, as a person's stale caller or a late job would make it. A model reading's cost is kept, with no person. */
  const writes = (s: People, session: string): [string, () => Promise<unknown>][] => [
    [
      "arming a reading",
      () => host.store.jobs.armDigest(s.bob.orgId, session, new Date(Date.now() + 600_000)),
    ],
    [
      "a turn",
      () =>
        host.store.sessions.addTurn(s.bob.orgId, session, {
          id: s.ports.ids.uuid(),
          request: "late",
          answer: null,
          at: s.clock.now(),
        }),
    ],
    [
      "a note",
      () =>
        host.store.sessions.setNote(s.bob.orgId, session, {
          text: "late",
          final: false,
          at: s.clock.now(),
        }),
    ],
    [
      "a call counted",
      () => host.store.sessions.touch(s.bob.orgId, session, s.clock.now(), "publish", null),
    ],
    [
      "a choice",
      () => chooseTreatment(s.ports, s.bob, { project: PRIVATE, treatment: "shared" }, ADD_PERSON),
    ],
    [
      "a session opened",
      () => s.app.beginSession(s.bob, { ...CLIENT, conversationId: "lock-2" }, PRIVATE),
    ],
    // Late by a moment, as on a loaded machine: the departure must not be let go before it is read.
    [
      "a download",
      async () => (await new Promise((done) => setTimeout(done, 400)), exportMine(s.ports, s.bob)),
    ],
    [
      "model spend",
      () =>
        host.store.sessions.spent(s.bob.orgId, session, { input: 30, output: 3 }, s.clock.now()),
    ],
  ];

  test("every write that lands in a pause between the departure's statements is refused or follows it, and the departure is whole", async (context) => {
    if (host.database === null) return context.skip();
    made += 1;
    const s = await organizationOfThree(host.store, 400 + made, `-k${made}`);
    const { bob } = s;
    await s.calls(bob, PRIVATE)("publish_fact", { claim: "Lock fact", citations: "a.ts:1" });
    const session = await host.store.sessions.latest(bob.orgId, bob.principalId, PRIVATE);
    if (session === null) throw new Error("the call left no session");
    await host.store.jobs.armDigest(bob.orgId, session.id, new Date(Date.now() + 600_000));
    await host.store.sessions.addTurn(bob.orgId, session.id, {
      id: s.ports.ids.uuid(),
      request: "first",
      answer: null,
      at: s.clock.now(),
    });

    // The departure stops at its statement on session_turns (after the outbox, before the sessions)
    // until the test lets go of a lock; the test sees it waiting, with no sleep to guess by.
    const url = new URL(TEST_POSTGRES_URL);
    url.pathname = `/${host.database}`;
    const holder = new pg.Client({ connectionString: url.href });
    await holder.connect();
    await host.rows(
      `create or replace function pause_${made}() returns trigger language plpgsql as $$
       begin if pg_try_advisory_xact_lock(4243) then perform pg_advisory_xact_lock(4242); end if; return null; end $$`,
    );
    await host.rows(
      `create trigger pause_${made} before update on session_turns for each statement execute function pause_${made}()`,
    );
    await holder.query("select pg_advisory_lock(4242)");
    const leaving = leaveTeam(s.ports, bob);
    leaving.catch(() => undefined);
    // Whatever the test ends in, the lock is let go and what waits for it settles, so that the
    // store can be closed after it.
    const pending: Promise<unknown>[] = [leaving];
    onTestFinished(async () => {
      await holder.end().catch(() => undefined);
      await Promise.allSettled(pending);
    });
    await eventually(async () => {
      const [waiting] = await host.rows(
        `select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted`,
      );
      expect(Number(waiting?.n)).toBeGreaterThan(0);
    });

    const named = writes(s, session.id);
    const late = named.map(([what, write]) =>
      write().then(
        (): [string, string] => [what, "written"],
        (error: Error): [string, string] => [what, error.message],
      ),
    );
    // Let the departure go when every write that must wait for it is waiting: the departure and
    // those writes, each held by a lock, are what the server shows waiting.
    pending.push(...late);
    const waiters = 1 + late.length - WRITES_NOT_WAITING;
    await eventually(async () => {
      const [waiting] = await host.rows(
        `select count(*)::int as n from pg_stat_activity
         where datname = '${host.database}' and wait_event_type = 'Lock'`,
      );
      expect(
        Number(waiting?.n),
        `${String(waiting?.n)} waiting on a lock; the departure and ${waiters - 1} of the ${late.length} writes should be`,
      ).toBeGreaterThanOrEqual(waiters);
    });
    // The download does not wait for the departure: it is over before the departure goes on. A
    // download that is late would otherwise read after the departure commits, and be refused as it
    // should. The model's cost may wait for a lock of the departure's, so it is not waited for here.
    await late[named.findIndex(([what]) => what === "a download")];
    await holder.query("select pg_advisory_unlock(4242)");
    await holder.end();
    const now = await leaving;
    const said = Object.fromEntries(await Promise.all(late));

    for (const [what, text] of Object.entries(said)) {
      // A download read before the departure commits is whole, as of just before: it is the later one that is refused (leave-sweep).
      if (what === "model spend" || what === "a download") expect(text, what).toBe("written");
      else expect(text, what).toMatch(MOVED);
    }
    const where = (org: string) =>
      host.rows(
        `select 'outbox' as t from outbox where org_id = '${org}' and subject = '${session.id}'
         union all select 'turns' from session_turns where org_id = '${org}' and session_id = '${session.id}'
         union all select 'sessions' from sessions where org_id = '${org}' and id = '${session.id}'`,
      );
    expect(await where(bob.orgId)).toEqual([]);
    expect((await where(now.orgId)).map((row) => row.t).sort()).toEqual([
      "outbox",
      "sessions",
      "turns",
    ]);
    const spend = await host.rows(
      `select principal_id as p, tokens as t from model_spend where org_id = '${bob.orgId}'`,
    );
    expect(spend).toEqual([{ p: null, t: 33 }]);
  });
});
