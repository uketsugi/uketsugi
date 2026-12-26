/**
 * A request made for a person where they were, and landing after they moved, acts on nothing and
 * says so: it is refused with the words of a moved memory, never answered as done. Every call that
 * takes a caller resolved before the move is here, with what it does; and the guards that make it so
 * are pinned, each by a test that fails when the guard is taken out.
 */
import { DELETE_ACCOUNT_WORDS } from "@uketsugi/contracts";
import {
  accountContents,
  chooseTreatment,
  createNamedProject,
  deleteAccount,
  exportMine,
  handOver,
  leaveTeam,
  listGroups,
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

const PRIVATE = "github.com/bob/stale-private";
const MOVED = /Your person's memory moved to another organization while this call was running\./;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let made = 0;
const team = (host: Host): Promise<People> => {
  made += 1;
  return organizationOfThree(host.store, 300 + made, `-s${made}`);
};

onEachHost("a request for a person who has moved on", (open) => {
  let host: Host;
  beforeAll(() => {
    host = open();
  });

  test("deleting the account is refused and deletes nothing, where the person now is or anywhere", async () => {
    const s = await team(host);
    await s.calls(s.bob, PRIVATE)("publish_fact", { claim: "Still here", citations: "a.ts:1" });
    const now = await leaveTeam(s.ports, s.bob);
    await expect(deleteAccount(s.ports, s.bob, { confirm: DELETE_ACCOUNT_WORDS })).rejects.toThrow(
      MOVED,
    );
    // The store refuses it too, under the person's lock, whatever reached it: a race lands here.
    await expect(
      host.store.directory.eraseAccount(s.bob.orgId, s.bob.principalId, s.clock.now()),
    ).rejects.toThrow(MOVED);
    const live = await host.rows(
      `select org_id as o, subject as s from principals where id = '${s.bob.principalId}' and removed_at is null`,
    );
    expect(live).toEqual([{ o: now.orgId, s: `https://idp.example#${s.bob.displayName}` }]);
    const facts = await host.rows(
      `select org_id as o from facts where audience_id = '${s.bob.privateAudienceId}'`,
    );
    expect(facts).toEqual([{ o: now.orgId }]);
    // Sent again with the caller where the person is, it deletes.
    await deleteAccount(s.ports, now, { confirm: DELETE_ACCOUNT_WORDS });
    expect(
      await host.rows(`select 1 from facts where audience_id = '${s.bob.privateAudienceId}'`),
    ).toEqual([]);
  });

  test("every other call that takes the caller from before the move says so and does nothing", async () => {
    const s = await team(host);
    await s.calls(s.bob, PRIVATE)("publish_fact", { claim: "Still here", citations: "a.ts:1" });
    await leaveTeam(s.ports, s.bob);
    const attempts: [string, () => Promise<unknown>][] = [
      ["download", () => exportMine(s.ports, s.bob)],
      ["what the account holds", () => accountContents(s.ports, s.bob)],
      ["the groups", () => listGroups(s.ports, s.bob)],
      ["the projects", () => listProjects(s.ports, s.bob)],
      [
        "a choice",
        () =>
          chooseTreatment(s.ports, s.bob, { project: PRIVATE, treatment: "shared" }, ADD_PERSON),
      ],
      ["a named project", () => createNamedProject(s.ports, s.bob, { slug: "late", name: "Late" })],
      [
        "a tool call",
        () => s.calls(s.bob, PRIVATE)("publish_fact", { claim: "Late", citations: "b.ts:1" }),
      ],
    ];
    for (const [what, attempt] of attempts) {
      await expect(attempt(), what).rejects.toThrow(MOVED);
    }
    // These are refused for what they are, not as moved: a member who has left is no administrator, and has left already.
    await expect(handOver(s.ports, s.bob, { person: s.cy.principalId })).rejects.toThrow(
      /Only the person who made/,
    );
    await expect(
      removeFromGroup(s.ports, s.bob, "everyone", s.cy.principalId, true),
    ).rejects.toThrow(/Only the person who made/);
    await expect(leaveTeam(s.ports, s.bob)).rejects.toThrow(/You have left this team already/);
  });

  test("a late write to a session that moved is refused by the store itself, whatever the path that reached it", async () => {
    const s = await team(host);
    const { bob } = s;
    await s.calls(bob, PRIVATE)("publish_fact", { claim: "Session fact", citations: "a.ts:1" });
    const session = await host.store.sessions.latest(bob.orgId, bob.principalId, PRIVATE);
    if (session === null) throw new Error("the call left no session");
    await leaveTeam(s.ports, bob);
    const at = s.clock.now();
    const { sessions, jobs } = host.store;
    const writes: [string, () => Promise<unknown>][] = [
      ["a note", () => sessions.setNote(bob.orgId, session.id, { text: "late", final: false, at })],
      [
        "a turn",
        () =>
          sessions.addTurn(bob.orgId, session.id, {
            id: s.ports.ids.uuid(),
            request: "x",
            answer: null,
            at,
          }),
      ],
      ["a call counted", () => sessions.touch(bob.orgId, session.id, at, "publish", null)],
      ["a reading armed", () => jobs.armDigest(bob.orgId, session.id, at)],
    ];
    for (const [what, write] of writes) await expect(write(), what).rejects.toThrow(MOVED);
    expect(
      await host.rows(
        `select 1 from sessions where org_id = '${bob.orgId}' and id = '${session.id}'`,
      ),
    ).toEqual([]);
  });

  test("leaving against the person's own deletion at once: the account is deleted in full, or refused and still whole", async () => {
    for (let n = 0; n < 24; n += 1) {
      const s = await team(host);
      const { bob } = s;
      for (let i = 0; i < 3; i += 1) {
        await s.calls(bob, PRIVATE)("publish_fact", {
          claim: `Race ${n} ${i}`,
          citations: "a.ts:1",
        });
      }
      const [left, deleted] = await Promise.allSettled([
        leaveTeam(s.ports, bob),
        pause(n % 5).then(() => deleteAccount(s.ports, bob, { confirm: DELETE_ACCOUNT_WORDS })),
      ]);
      const facts = await host.rows(
        `select 1 from facts where audience_id = '${bob.privateAudienceId}'`,
      );
      const live = await host.rows(
        `select subject as s from principals where id = '${bob.principalId}' and removed_at is null`,
      );
      if (deleted.status === "fulfilled") {
        // Said done: then nothing of theirs is left anywhere and no live row holds their sign-in.
        expect(facts, `round ${n}`).toEqual([]);
        expect(
          live.filter((row) => !String(row.s).startsWith("erased:")),
          `round ${n}`,
        ).toEqual([]);
      } else {
        expect(String((deleted.reason as Error).message), `round ${n}`).toMatch(MOVED);
        expect(facts, `round ${n}`).toHaveLength(3);
        expect(left.status, `round ${n}`).toBe("fulfilled");
      }
    }
  });

  test("deleting a left team's records while a member writes there ends in a whole state, not a key violation", async () => {
    for (let n = 0; n < 12; n += 1) {
      const s = await team(host);
      const { bob, ann } = s;
      const shared = "github.com/acme/stale-shared";
      await chooseTreatment(s.ports, ann, { project: shared, treatment: "shared" }, ADD_PERSON);
      await chooseTreatment(s.ports, bob, { project: shared, treatment: "shared" }, ADD_PERSON);
      const mine = await s.calls(bob, shared)("publish_fact", {
        claim: `Bob shared ${n}`,
        citations: "a.ts:1",
      });
      const now = await leaveTeam(s.ports, bob);
      const annsAfter = (await host.store.directory.callerOf(ann.orgId, ann.principalId)) ?? ann;
      const results = await Promise.allSettled([
        deleteAccount(s.ports, now, { confirm: DELETE_ACCOUNT_WORDS }),
        pause(n % 4).then(() =>
          s.calls(annsAfter, shared)("publish_fact", {
            claim: `Ann builds on bob ${n}`,
            citations: ["b.ts:1", { kind: "fact", fact: mine.id }],
          }),
        ),
      ]);
      for (const result of results) {
        if (result.status === "rejected") {
          expect(String((result.reason as Error).message), `round ${n}`).not.toMatch(
            /violates|deadlock|internal|went wrong/i,
          );
        }
      }
      expect(
        await host.rows(`select 1 from facts where author = '${bob.principalId}'`),
        `round ${n}`,
      ).toEqual([]);
    }
  });
});
