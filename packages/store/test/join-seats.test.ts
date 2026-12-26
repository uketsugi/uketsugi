/**
 * A team's seats, as an edition that charges for them says: the answer is asked under the join's
 * locks with the people in the team then, so two who press for one seat do not both get it, and a
 * press that is refused for want of one, or whose edition could not write down what the join ends,
 * leaves the whole store as it was.
 */
import {
  joinTeam,
  lookAtInvitation,
  makeInvitation,
  type Caller,
  type JoinTerms,
} from "@uketsugi/core";
import { beforeAll, expect, test } from "vitest";
import { onEachHost, organizationOfThree, type Host, type People } from "./support/leave-world.ts";
import { wholeStore } from "./support/whole-store.ts";

let made = 0;
async function world(host: Host): Promise<{ s: People; dan: Caller; eve: Caller }> {
  made += 1;
  const s = await organizationOfThree(host.store, 700 + made, `-s${made}`);
  return { s, dan: await s.signIn(`dan-s${made}`), eve: await s.signIn(`eve-s${made}`) };
}

/** An edition that sells four seats, asked what a team of `people` does. */
const FOUR: JoinTerms = { seat: (team) => Promise.resolve(team.people < 4) };

onEachHost("a team's seats", (open) => {
  let host: Host;
  beforeAll(() => {
    host = open();
  });

  test("the last seat goes to one of two who press for it at once, and the other is told, with nothing changed for them", async () => {
    const { s, dan, eve } = await world(host);
    const [danLink, eveLink] = [await s.invite(), await s.invite()];
    const [first, second] = await Promise.allSettled([
      joinTeam(s.ports, dan, { invitation: danLink, name: "dan" }, FOUR),
      joinTeam(s.ports, eve, { invitation: eveLink, name: "eve" }, FOUR),
    ]);
    const joined = [first, second].filter((one) => one.status === "fulfilled");
    const refused = [first, second].filter((one) => one.status === "rejected");
    expect(joined).toHaveLength(1);
    expect(refused).toHaveLength(1);
    expect(String((refused[0] as PromiseRejectedResult).reason)).toMatch(/no free seat/);
    const people = await host.rows(
      `select count(*)::int as n from principals where org_id = '${s.ann.orgId}' and removed_at is null`,
    );
    expect(people).toEqual([{ n: 4 }]);
  });

  test("a team with no seat is told so before the press, and a press changes nothing", async () => {
    const { s, dan } = await world(host);
    const link = await s.invite();
    const asked: unknown[] = [];
    const none: JoinTerms = {
      seat: (team) => {
        asked.push(team);
        return Promise.resolve(false);
      },
    };
    const before = await wholeStore(host);
    const look = await lookAtInvitation(s.ports, dan, { invitation: link }, none);
    expect(look.refusal).toBe(
      `${s.ann.displayName}’s team has no free seat for you. ${s.ann.displayName} can add one on the Plan page, and this link will work then.`,
    );
    expect(asked).toEqual([{ orgId: s.ann.orgId, people: 3 }]);
    await expect(joinTeam(s.ports, dan, { invitation: link, name: "dan" }, none)).rejects.toThrow(
      /no free seat/,
    );
    expect(await wholeStore(host)).toBe(before);
    // The link stays good: with a seat added, the same link brings them in.
    await joinTeam(s.ports, dan, { invitation: link, name: "dan" }, FOUR);
  });

  test("an administrator who makes a link is told with it, there and then, what the edition says of who can use it, and the link is made all the same", async () => {
    const { s } = await world(host);
    const asked: unknown[] = [];
    const full: JoinTerms = {
      invited: (team) => {
        asked.push(team);
        return Promise.resolve("Every seat is taken.");
      },
    };
    const before = await host.rows("select count(*)::int as n from invitations");
    const made = await makeInvitation(s.ports, s.ann, {}, full);
    expect(made.note).toBe("Every seat is taken.");
    expect(made.secret).toMatch(/^ukv_/);
    expect(asked).toEqual([{ orgId: s.ann.orgId, people: 3 }]);
    expect(await host.rows("select count(*)::int as n from invitations")).toEqual([
      { n: (before[0] as { n: number }).n + 1 },
    ]);
    // An edition with a seat to give, or with nothing to say, says nothing.
    const free = await makeInvitation(s.ports, s.ann, {}, { invited: () => Promise.resolve(null) });
    expect("note" in free).toBe(false);
    expect("note" in (await makeInvitation(s.ports, s.ann, {}))).toBe(false);
  });

  test("what the edition writes down when the join happens is written in its transaction: where that fails, nobody joined", async () => {
    const { s, dan } = await world(host);
    const link = await s.invite();
    const seen: unknown[] = [];
    const wrote: JoinTerms = {
      joined: (change) => {
        seen.push({ ...change, at: undefined });
        return Promise.reject(new Error("the ledger is down"));
      },
    };
    const before = await wholeStore(host);
    await expect(
      joinTeam(s.ports, dan, { invitation: link, name: "dan" }, wrote),
    ).rejects.toThrow();
    expect(seen).toEqual([
      { from: dan.orgId, to: s.ann.orgId, principalId: dan.principalId, at: undefined },
    ]);
    expect(await wholeStore(host)).toBe(before);
  });
});
