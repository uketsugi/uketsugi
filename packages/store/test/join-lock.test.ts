/**
 * The join moves a person's rows in one transaction, statement after statement. A request that
 * began before it, and the people of the team who do something at the same moment, must find it
 * done or wait for it: the join is paused on a server, by an advisory lock the test holds, before
 * the statement on each table it moves, and a write of each kind lands in the pause.
 */
import {
  createNamedProject,
  deleteAccount,
  exportMine,
  handOver,
  joinTeam,
  leaveTeam,
  makeInvitation,
  type Caller,
} from "@uketsugi/core";
import { DELETE_ACCOUNT_WORDS } from "@uketsugi/contracts";
import { eventually, TEST_POSTGRES_URL } from "@uketsugi/testkit";
import pg from "pg";
import { beforeAll, expect, test } from "vitest";
import { onEachHost, organizationOfThree, type Host, type People } from "./support/leave-world.ts";

const PRIVATE = "github.com/dan/join-lock";
const MOVED = "moved";
const CLIENT = { name: "claude-code", version: null, conversationId: "join-lock-1" };
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The tables whose statement the join is paused before: its first, one in the middle, and the one that moves the session. */
const POINTS = ["principals", "session_turns", "sessions"];

let made = 0;

onEachHost("writes in the middle of a join", (open) => {
  let host: Host;
  beforeAll(() => {
    host = open();
  });

  /** What a request of Dan's from before the join does, as his stale caller makes it, and what is said. */
  const writes = (s: People, dan: Caller, link: string, session: string) =>
    [
      [
        "arming a reading",
        MOVED,
        () => host.store.jobs.armDigest(dan.orgId, session, new Date(Date.now() + 600_000)),
      ],
      [
        "a turn",
        MOVED,
        () =>
          host.store.sessions.addTurn(dan.orgId, session, {
            id: s.ports.ids.uuid(),
            request: "late",
            answer: null,
            at: s.clock.now(),
          }),
      ],
      [
        "a note",
        MOVED,
        () =>
          host.store.sessions.setNote(dan.orgId, session, {
            text: "late",
            final: false,
            at: s.clock.now(),
          }),
      ],
      [
        "a call counted",
        MOVED,
        () => host.store.sessions.touch(dan.orgId, session, s.clock.now(), "publish", null),
      ],
      [
        "a project made",
        MOVED,
        () => createNamedProject(s.ports, dan, { slug: "late", name: "Late" }),
      ],
      [
        "a session opened",
        MOVED,
        () => s.app.beginSession(dan, { ...CLIENT, conversationId: "join-lock-2" }, PRIVATE),
      ],
      [
        "a tool call",
        MOVED,
        async () => {
          const answer = await s.app.callTool(
            dan,
            "publish_fact",
            { project: PRIVATE, claim: "Late call", citations: "q.ts:1" },
            CLIENT,
          );
          if (answer.isError) throw new Error(String(answer.content[0]?.text));
        },
      ],
      [
        "the account deleted",
        "either",
        () => deleteAccount(s.ports, dan, { confirm: DELETE_ACCOUNT_WORDS }),
      ],
      [
        "the same press again",
        "written",
        () => joinTeam(s.ports, dan, { invitation: link, name: dan.displayName }),
      ],
      ["a download", "either", () => exportMine(s.ports, dan)],
      [
        "model spend",
        "written",
        () =>
          host.store.sessions.spent(dan.orgId, session, { input: 30, output: 3 }, s.clock.now()),
      ],
      [
        "the team's administrator handing it over",
        "written",
        () => handOver(s.ports, s.ann, { person: s.bob.principalId }),
      ],
      ["a teammate leaving", "written", () => leaveTeam(s.ports, s.cy)],
      ["a new link", "written", () => makeInvitation(s.ports, s.ann, {})],
    ] as const;

  test("a write landing between the statements of the join waits for it or is refused, and the join is whole", async (context) => {
    if (host.database === null) return context.skip();
    const url = new URL(TEST_POSTGRES_URL);
    url.pathname = `/${host.database}`;
    const holder = new pg.Client({ connectionString: url.href });
    await holder.connect();
    await host.rows(
      `create or replace function join_pause() returns trigger language plpgsql as $$
       begin if pg_try_advisory_xact_lock(4343 + 2 * tg_argv[0]::int) then perform pg_advisory_xact_lock(4342 + 2 * tg_argv[0]::int); end if; return null; end $$`,
    );
    try {
      for (const point of POINTS) {
        made += 1;
        const s = await organizationOfThree(host.store, 1500 + made, `-q${made}`);
        const alone = await s.signIn(`dan-q${made}`);
        await s.calls(alone, PRIVATE)("publish_fact", {
          claim: "Dan's memory",
          citations: "a.ts:1",
        });
        const dan = (await host.store.directory.callerOf(alone.orgId, alone.principalId)) ?? alone;
        const session = await host.store.sessions.latest(dan.orgId, dan.principalId, PRIVATE);
        if (session === null) throw new Error("the call left no session");
        await host.store.jobs.armDigest(dan.orgId, session.id, new Date(Date.now() + 600_000));
        await host.store.sessions.addTurn(dan.orgId, session.id, {
          id: s.ports.ids.uuid(),
          request: "first",
          answer: null,
          at: s.clock.now(),
        });
        const link = await s.invite();
        await host.rows(
          `create trigger join_pause_${made} before update on ${point} for each statement execute function join_pause(${made})`,
        );
        await holder.query("select pg_advisory_lock($1)", [4342 + 2 * made]);
        const joining = joinTeam(s.ports, dan, { invitation: link, name: dan.displayName });
        joining.catch(() => undefined);
        await eventually(async () => {
          const [waiting] = await host.rows(
            `select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted`,
          );
          expect(Number(waiting?.n), `the join reaches its statement on ${point}`).toBeGreaterThan(
            0,
          );
        });
        const late = writes(s, dan, link, session.id).map(([what, said, write]) =>
          write().then(
            (): [string, string, string] => [what, said, "written"],
            (error: Error): [string, string, string] => [what, said, error.message],
          ),
        );
        await sleep(300);
        await holder.query("select pg_advisory_unlock($1)", [4342 + 2 * made]);
        const joined = await joining;
        const results = await Promise.all(late);
        for (const [what, said, got] of results) {
          // A download that read before the join committed is whole as of then, and one that read after is refused.
          if (said === "either")
            expect(got, `${what} at ${point}`).toMatch(
              /^written$|moved to another|is not one of your projects/,
            );
          else if (said === "written") expect(got, `${what} at ${point}`).toBe("written");
          else expect(got, `${what} at ${point}`).toMatch(/moved to another organization/);
        }
        // Whole: everything of his is in the team and nothing of it is where he was; the team has one administrator, and he is live once.
        const live = await host.rows(
          `select org_id as o from principals where id = '${dan.principalId}' and removed_at is null`,
        );
        expect(live).toEqual([{ o: joined.caller.orgId }]);
        for (const [table, column, value] of [
          ["audiences", "id", dan.privateAudienceId],
          ["facts", "audience_id", dan.privateAudienceId],
          ["events", "audience_id", dan.privateAudienceId],
          ["outbox", "subject", session.id],
          ["session_turns", "session_id", session.id],
          ["sessions", "id", session.id],
        ] as const) {
          const where = await host.rows(
            `select distinct org_id as o from ${table} where ${column} = '${value}'`,
          );
          expect(where, `${table} at ${point}`).toEqual([{ o: joined.caller.orgId }]);
        }
        const admins = await host.rows(
          `select count(*)::int as n from principals where org_id = '${joined.caller.orgId}' and administrator and removed_at is null`,
        );
        expect(admins).toEqual([{ n: 1 }]);
      }
    } finally {
      await holder.end();
    }
  }, 120_000);
});
