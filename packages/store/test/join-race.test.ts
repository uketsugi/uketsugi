/**
 * Joins that meet: two people alone pressing each other's links, one link pressed by two, one
 * person pressing twice, a person taken out of one team while accepting another's link, a join
 * against a leave, against a hand-over and against the deletion of the team's only person. Each is
 * run over and over where there is a server to run it on. Whatever order they land in, every person
 * ends live in one place with their memory there, every organization that has people has one
 * administrator, and nothing fails but with words a person can act on.
 */
import {
  deleteAccount,
  deleteProject,
  handOver,
  joinTeam,
  leaveTeam,
  makeInvitation,
  removeFromGroup,
  ToolFailure,
  type Caller,
} from "@uketsugi/core";
import { beforeAll, expect, test } from "vitest";
import { DELETE_ACCOUNT_WORDS } from "@uketsugi/contracts";
import { onEachHost, organizationOfThree, type Host, type People } from "./support/leave-world.ts";

const PROJECT = "github.com/acme/race-repo";

let made = 0;
const next = (): number => (made += 1);

type Outcome = { ok: Caller; already: boolean } | { failed: ToolFailure };

/** What a press came to: the person in the team, or the refusal. Any other failure is a fault of the server and ends the test. */
async function pressed(work: Promise<{ caller: Caller; already: boolean }>): Promise<Outcome> {
  try {
    const joined = await work;
    return { ok: joined.caller, already: joined.already };
  } catch (error) {
    if (error instanceof ToolFailure) return { failed: error };
    throw error;
  }
}

const joinedOf = (outcomes: Outcome[]) => outcomes.filter((outcome) => "ok" in outcome);
const refusalsOf = (outcomes: Outcome[]) =>
  outcomes.flatMap((outcome) => ("failed" in outcome ? [outcome.failed.message] : []));

/** A person alone, with a private fact of their own to carry. */
async function aloneWith(s: People, host: Host, name: string): Promise<Caller> {
  const person = await s.signIn(`${name}-${next()}`);
  await s.calls(person, PROJECT)("publish_fact", {
    claim: `${name} private memory`,
    citations: "a.ts:1",
  });
  return (await host.store.directory.callerOf(person.orgId, person.principalId)) ?? person;
}

/**
 * Every person is live exactly once, with their private audience and everything that hangs off it in
 * that organization and in no other; every organization with people has one administrator. (The
 * schema-wide proof of what moves is `join.test.ts`'s; this is what a race could break.)
 */
async function intact(host: Host, people: readonly Caller[]): Promise<void> {
  for (const person of people) {
    const live = await host.rows(
      `select org_id as o from principals where id = '${person.principalId}' and removed_at is null`,
    );
    expect(live, `${person.displayName} is live once`).toHaveLength(1);
    const here = String(live[0]?.o);
    const own = await host.rows(
      `select org_id as o from audiences where id = '${person.privateAudienceId}'`,
    );
    expect(own, `${person.displayName}'s own audience`).toEqual([{ o: here }]);
    for (const [table, column, value] of [
      ["audiences", "id", person.privateAudienceId],
      ["audience_head", "audience_id", person.privateAudienceId],
      ["facts", "audience_id", person.privateAudienceId],
      ["events", "audience_id", person.privateAudienceId],
      ["sessions", "principal_id", person.principalId],
    ] as const) {
      const where = await host.rows(
        `select distinct org_id as o from ${table} where ${column} = '${value}'`,
      );
      for (const row of where) {
        expect(String(row.o), `${person.displayName}'s ${table}`).toBe(here);
      }
    }
  }
  const admins = await host.rows(
    `select org_id as o, count(*) filter (where administrator)::int as a from principals
     where removed_at is null group by org_id`,
  );
  for (const row of admins) expect(Number(row.a), `one administrator in ${String(row.o)}`).toBe(1);
}

onEachHost("joins that meet", (open) => {
  let host: Host;
  let rounds = 3;
  beforeAll(() => {
    host = open();
    rounds = host.database === null ? 3 : 12;
  });

  test("two people alone pressing each other's links: one joins, the other now runs a team with someone in it", async () => {
    for (let round = 0; round < rounds; round += 1) {
      const s = await organizationOfThree(host.store, 800 + next(), `-x${made}`);
      const p = await aloneWith(s, host, "pia");
      const q = await aloneWith(s, host, "quin");
      const pLink = (await makeInvitation(s.ports, p, {})).secret;
      const qLink = (await makeInvitation(s.ports, q, {})).secret;
      const outcomes = await Promise.all([
        pressed(joinTeam(s.ports, p, { invitation: qLink, name: "pia" })),
        pressed(joinTeam(s.ports, q, { invitation: pLink, name: "quin" })),
      ]);
      expect(joinedOf(outcomes)).toHaveLength(1);
      expect(refusalsOf(outcomes)[0]).toMatch(
        /You are the administrator of a team with 1 other person in it/,
      );
      await intact(host, [p, q]);
    }
  });

  test("one link pressed by two people alone: one joins and the other is told the link was used", async () => {
    for (let round = 0; round < rounds; round += 1) {
      const s = await organizationOfThree(host.store, 900 + next(), `-x${made}`);
      const p = await aloneWith(s, host, "pia");
      const q = await aloneWith(s, host, "quin");
      const link = await s.invite();
      const outcomes = await Promise.all([
        pressed(joinTeam(s.ports, p, { invitation: link, name: "pia" })),
        pressed(joinTeam(s.ports, q, { invitation: link, name: "quin" })),
      ]);
      expect(joinedOf(outcomes)).toHaveLength(1);
      expect(refusalsOf(outcomes)[0]).toMatch(/This link has already been used/);
      await intact(host, [p, q]);
    }
  });

  test("one person pressing twice is in the team, and told so the second time", async () => {
    for (let round = 0; round < rounds; round += 1) {
      const s = await organizationOfThree(host.store, 1000 + next(), `-x${made}`);
      const p = await aloneWith(s, host, "pia");
      const link = await s.invite();
      const outcomes = await Promise.all([
        pressed(joinTeam(s.ports, p, { invitation: link, name: "pia" })),
        pressed(joinTeam(s.ports, p, { invitation: link, name: "pia" })),
      ]);
      const joined = joinedOf(outcomes);
      expect(joined).toHaveLength(2);
      expect(joined.filter((outcome) => "already" in outcome && outcome.already)).toHaveLength(1);
      await intact(host, [p]);
    }
  });

  test("taken out of one team while accepting another's link, a person ends in one place, with all of their memory", async () => {
    for (let round = 0; round < rounds; round += 1) {
      const s = await organizationOfThree(host.store, 1100 + next(), `-x${made}`);
      const other = await organizationOfThree(host.store, 1200 + made, `-y${made}`);
      await s.calls(s.bob, PROJECT)("publish_fact", {
        claim: "bob private memory",
        citations: "a.ts:1",
      });
      const link = await other.invite();
      const [removed, pressedLink] = await Promise.all([
        removeFromGroup(s.ports, s.ann, "everyone", s.bob.principalId, true).then(
          () => "removed",
          (error: Error) => error.message,
        ),
        pressed(joinTeam(s.ports, s.bob, { invitation: link, name: "bob" })),
      ]);
      expect(removed).toBe("removed");
      expect(joinedOf([pressedLink])).toHaveLength(0);
      await intact(host, [s.bob]);
      // Pressed again from where they are, the link takes them with everything.
      const now = (await host.store.directory.callerOf(...(await where(host, s.bob)))) ?? s.bob;
      const joined = await joinTeam(s.ports, now, { invitation: link, name: "bob" });
      expect(joined.caller.orgId).toBe(other.ann.orgId);
      await intact(host, [s.bob]);
    }
  });

  test("a join against a leave, a hand-over and a deletion of the team's only person", async () => {
    for (let round = 0; round < rounds; round += 1) {
      const s = await organizationOfThree(host.store, 1300 + next(), `-x${made}`);
      const p = await aloneWith(s, host, "pia");
      const q = await aloneWith(s, host, "quin");
      // Both links are made before the race: once the hand-over wins, ann can no longer invite.
      const link = await s.invite();
      const otherLink = await s.invite();
      const leaving = leaveTeam(s.ports, s.bob);
      const handing = handOver(s.ports, s.ann, { person: s.cy.principalId });
      const outcomes = await Promise.all([
        pressed(joinTeam(s.ports, p, { invitation: link, name: "pia" })),
        pressed(joinTeam(s.ports, q, { invitation: otherLink, name: "quin" })),
      ]);
      await Promise.all([leaving, handing]);
      expect(joinedOf(outcomes)).toHaveLength(2);
      await intact(host, [p, q, s.bob, s.cy]);
    }
  });

  test("the team's only person deletes their account as someone with the same repository presses their link", async (context) => {
    if (host.database === null) return context.skip();
    for (let round = 0; round < 20; round += 1) {
      const s = await organizationOfThree(host.store, 3000 + next(), `-d${made}`);
      const lone = await aloneWith(s, host, "lone");
      const guest = await aloneWith(s, host, "guest");
      const loneLink = (await makeInvitation(s.ports, lone, {})).secret;
      const [deleted, joined] = await Promise.all([
        pause(round % 4).then(() =>
          wordsOf(deleteAccount(s.ports, lone, { confirm: DELETE_ACCOUNT_WORDS })),
        ),
        pressed(joinTeam(s.ports, guest, { invitation: loneLink, name: "guest" })),
      ]);
      if (deleted === "done") expect(refusalsOf([joined])[0]).toMatch(/This link does not work/);
      else expect(joinedOf([joined])).toHaveLength(1);
      await intact(host, [guest]);
      // What was refused works when it is sent again: the account goes, or the people in it are named.
      if (deleted !== "done") {
        const again = await wordsOf(
          deleteAccount(s.ports, lone, { confirm: DELETE_ACCOUNT_WORDS }),
        );
        expect(again === "done" || /other people/i.test(again), again).toBe(true);
      }
    }
  });

  test("removals of a project, a person or a note meet a join into, and a leave out of, the same organization", async (context) => {
    if (host.database === null) return context.skip();
    for (let round = 0; round < 12; round += 1) {
      const s = await organizationOfThree(host.store, 3200 + next(), `-x${made}`);
      for (const who of [s.bob, s.cy]) {
        await s.calls(who, PROJECT)("publish_fact", {
          claim: `${who.displayName} said`,
          citations: "a.ts:1",
        });
      }
      const guest = await aloneWith(s, host, "guest");
      const link = await s.invite();
      const ann = (await host.store.directory.callerOf(s.ann.orgId, s.ann.principalId)) ?? s.ann;
      const results = await Promise.all([
        pressed(joinTeam(s.ports, guest, { invitation: link, name: "guest" })),
        pause(round % 3).then(() => wordsOf(deleteProject(s.ports, s.cy, { project: PROJECT }))),
        pause((round >> 1) % 3).then(() =>
          wordsOf(removeFromGroup(s.ports, ann, "everyone", s.cy.principalId, true)),
        ),
        pause(round % 2).then(() => wordsOf(leaveTeam(s.ports, s.bob))),
      ]);
      expect(joinedOf([results[0]]).length + refusalsOf([results[0]]).length).toBe(1);
      await intact(host, [guest, s.bob, s.cy]);
    }
  });
});

/** What a call came to: `done`, or the words it was refused in. Any other failure is a fault of the server. */
async function wordsOf(work: Promise<unknown>): Promise<string> {
  try {
    await work;
    return "done";
  } catch (error) {
    if (error instanceof ToolFailure)
      return `${error.text.what} ${error.text.meaning} ${error.text.next}`;
    throw error;
  }
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The organization and id of the organization a person is live in. */
async function where(host: Host, person: Caller): Promise<[string, string]> {
  const [row] = await host.rows(
    `select org_id as o from principals where id = '${person.principalId}' and removed_at is null`,
  );
  return [String(row?.o), person.principalId];
}
