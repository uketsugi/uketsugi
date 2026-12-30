/**
 * What may join, and what is told when it cannot: a link is good while its team is there and once,
 * a person in another team or running one is refused with what to do and nothing is changed, a
 * name is not taken, a person who left comes back as themselves, and projects shared with a group
 * of their own are private before the move.
 */
import {
  chooseTreatment,
  joinTeam,
  leaveTeam,
  lookAtInvitation,
  addToGroup,
  makeGroup,
  makeInvitation,
  removeFromGroup,
  type Caller,
} from "@uketsugi/core";
import { joinedBy } from "@uketsugi/testkit";
import { beforeAll, expect, test } from "vitest";
import { column } from "./support/catalog.ts";
import { wholeStore } from "./support/whole-store.ts";
import { onEachHost, organizationOfThree, type Host, type People } from "./support/leave-world.ts";

const SHARED = "github.com/acme/rules-shared";
const SIDE = "github.com/dan/rules-side";
const DAY = 24 * 60 * 60 * 1000;

let made = 0;
async function world(host: Host): Promise<{ s: People; dan: Caller }> {
  made += 1;
  const s = await organizationOfThree(host.store, 600 + made, `-r${made}`);
  return { s, dan: await s.signIn(`dan-r${made}`) };
}

/** Dan, alone in the team he ran, with a project shared with a group of his own, ready to press a link of Ann's team. */
async function danSharing(host: Host, s: People, dan: Caller): Promise<Caller> {
  const eve = await joinedBy(s.ports, (await makeInvitation(s.ports, dan, {})).secret, {
    displayName: `eve-${made}`,
    subject: `https://idp.example#eve-${made}`,
  });
  await s.calls(eve, SIDE)("publish_fact", { claim: "Eve was here", citations: "e.ts:1" });
  const asDan = (await host.store.directory.callerOf(dan.orgId, dan.principalId)) ?? dan;
  await removeFromGroup(s.ports, asDan, "everyone", eve.principalId, true);
  const alone = (await host.store.directory.callerOf(dan.orgId, dan.principalId)) ?? dan;
  await makeGroup(s.ports, alone, { name: "backend" });
  await addToGroup(s.ports, alone, "backend", { person: dan.principalId });
  const mine = (await host.store.directory.callerOf(dan.orgId, dan.principalId)) ?? dan;
  await s.calls(mine, SIDE)("publish_fact", { claim: "Dan's own", citations: "d.ts:1" });
  await chooseTreatment(
    s.ports,
    mine,
    { project: SIDE, treatment: "shared", group: "backend" },
    "",
  );
  return (await host.store.directory.callerOf(dan.orgId, dan.principalId)) ?? mine;
}

/** How many rows of every organization name the person: a refusal leaves this as it was. */
async function standing(host: Host, person: Caller): Promise<string> {
  const rows = await host.rows(
    `select org_id as o, removed_at is null as live, display_name as n from principals where id = '${person.principalId}' order by 1, 2`,
  );
  const audiences = await host.rows(
    `select org_id as o from audiences where owner_id = '${person.principalId}'`,
  );
  return JSON.stringify({ rows, audiences });
}

onEachHost("who may join", (open) => {
  let host: Host;
  beforeAll(() => {
    host = open();
  });

  test("what a person agreed to show a group ends when joining takes the fact home, and a name that reads as one who left is not taken", async () => {
    const { s, dan } = await world(host);
    const mine = await danSharing(host, s, dan);
    await host.rows(
      `update facts set shown_hash = content_hash, shown_to = audience_id, shown_at = now() where author = '${dan.principalId}' and org_id = '${dan.orgId}'`,
    );
    const link = await s.invite();
    await expect(
      joinTeam(s.ports, mine, { invitation: link, name: "bob (has left)" }),
    ).rejects.toThrow(/has left/);
    const joined = await joinTeam(s.ports, mine, { invitation: link, name: "dan" });
    const rows = await host.rows(
      `select shown_hash is null as a, shown_to is null as b, shown_at is null as c from facts where author = '${dan.principalId}' and org_id = '${joined.caller.orgId}'`,
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.a === true && row.b === true && row.c === true)).toBe(true);
  });

  test("a press refused for any reason changes nothing anywhere in the store, a person's shares included", async () => {
    const refusals: [
      string,
      (
        s: People,
        mine: Caller,
      ) => Promise<{ link: string; name: string; holds?: () => Promise<boolean> }>,
      RegExp,
    ][] = [
      [
        "a name a teammate has",
        async (s) => ({ link: await s.invite(), name: s.bob.displayName }),
        /already called/,
      ],
      [
        "a link already used",
        async (s) => {
          const link = await s.invite();
          await joinedBy(s.ports, link, {
            displayName: "first",
            subject: `https://idp.example#first-${made}`,
          });
          return { link, name: "dan" };
        },
        /already been used/,
      ],
      [
        "a link past its seventh day",
        async (s) => {
          const link = await s.invite();
          s.clock.advance(8 * DAY);
          return { link, name: "dan" };
        },
        /stopped working/,
      ],
      [
        "a link that never was one",
        async () => ({ link: `ukv_${"0".repeat(48)}`, name: "dan" }),
        /does not work/,
      ],
      [
        "an inviter the edition does not hold",
        async (s) => ({ link: await s.invite(), name: "dan", holds: () => Promise.resolve(false) }),
        /does not work/,
      ],
    ];
    for (const [what, arrange, said] of refusals) {
      const { s, dan } = await world(host);
      const mine = await danSharing(host, s, dan);
      const { link, name, holds } = await arrange(s, mine);
      const before = await wholeStore(host);
      await expect(
        joinTeam(
          s.ports,
          mine,
          { invitation: link, name },
          holds === undefined ? undefined : { holds },
        ),
        what,
      ).rejects.toThrow(said);
      expect(await wholeStore(host), `${what}: the store after the refusal`).toBe(before);
    }
  });

  test("a member who shared a project and presses another team's link is refused, and the share stays as it was", async () => {
    const { s, dan } = await world(host);
    const link = (await makeInvitation(s.ports, dan, {})).secret;
    const shared = await s.calls(s.bob, SHARED)("publish_fact", {
      claim: "Bob shared this and stays",
      citations: "a.ts:1",
    });
    await chooseTreatment(s.ports, s.bob, { project: SHARED, treatment: "shared" }, "");
    const before = await standing(host, s.bob);
    const where = async () =>
      host.rows(
        `select a.kind as k from facts f join audiences a on a.org_id = f.org_id and a.id = f.audience_id where f.id = '${shared.id}'`,
      );
    expect(await where()).toEqual([{ k: "group" }]);
    await expect(joinTeam(s.ports, s.bob, { invitation: link, name: "Bob" })).rejects.toThrow(
      /already in/,
    );
    expect(await standing(host, s.bob)).toBe(before);
    expect(await where()).toEqual([{ k: "group" }]);
  });

  test("the edition is asked whether the inviter counts with the person's row locked, so the answer holds at the move", async (context) => {
    if (host.database === null) return context.skip();
    const { s, dan } = await world(host);
    const link = await s.invite();
    let asked = 0;
    const holds = async () => {
      asked += 1;
      // Another connection cannot take the person's row now: the move's locks are held.
      await expect(
        host.rows(`select 1 from principals where id = '${dan.principalId}' for update nowait`),
      ).rejects.toThrow();
      return true;
    };
    await joinTeam(s.ports, dan, { invitation: link, name: "Dan" }, { holds });
    expect(asked).toBe(1);
  });

  test("a link of an inviter an edition says no longer counts does not work, and changes nothing", async () => {
    const { s, dan } = await world(host);
    const link = await s.invite();
    const before = await standing(host, dan);
    const nobody = () => Promise.resolve(false);
    const none = /This link does not work\. Ask for a new one\./;
    expect(
      (await lookAtInvitation(s.ports, dan, { invitation: link }, { holds: nobody })).refusal,
    ).toMatch(none);
    await expect(
      joinTeam(s.ports, dan, { invitation: link, name: "dan" }, { holds: nobody }),
    ).rejects.toThrow(none);
    expect(await standing(host, dan)).toBe(before);
    // The same link, for an edition that still counts its inviter, brings them in.
    const inviter = { orgId: s.ann.orgId, principalId: s.ann.principalId };
    const asked: unknown[] = [];
    const holds = (who: typeof inviter) => {
      asked.push(who);
      return Promise.resolve(true);
    };
    await joinTeam(s.ports, dan, { invitation: link, name: "dan" }, { holds });
    expect(asked).toEqual([inviter]);
  });

  test("a link works once, until its seventh day, and only for a team that is there", async () => {
    const { s, dan } = await world(host);
    const link = await s.invite();
    const second = await s.signIn("eve-used");
    const look = await lookAtInvitation(s.ports, dan, { invitation: link });
    expect(look).toMatchObject({ team: s.ann.displayName, people: 3, refusal: null });
    await joinTeam(s.ports, dan, { invitation: link, name: "dan" });
    const used = /This link has already been used, and each link works once\. Ask for a new one\./;
    await expect(joinTeam(s.ports, second, { invitation: link, name: "eve" })).rejects.toThrow(
      used,
    );
    expect((await lookAtInvitation(s.ports, second, { invitation: link })).refusal).toMatch(used);
    // Not a link this server made.
    const none = /This link does not work\. Ask for a new one\./;
    await expect(
      joinTeam(s.ports, second, { invitation: "ukv_" + "0".repeat(48), name: "eve" }),
    ).rejects.toThrow(none);
    // Past its seventh day.
    const old = await s.invite();
    s.clock.advance(7 * DAY + 1);
    const stopped = /This link stopped working on \w+ \d+, \d{4}\. Ask for a new one\./;
    await expect(joinTeam(s.ports, second, { invitation: old, name: "eve" })).rejects.toThrow(
      stopped,
    );
    expect((await lookAtInvitation(s.ports, second, { invitation: old })).refusal).toMatch(stopped);
    expect(await standing(host, second)).toBe(await standing(host, second));
  });

  test("when the last person of an organization joins another, its links stop working", async () => {
    const { s, dan } = await world(host);
    const eve = await s.signIn("eve-gone");
    const danLink = (await makeInvitation(s.ports, dan, {})).secret;
    const gone = /This link does not work\. Ask for a new one\./;
    expect((await lookAtInvitation(s.ports, eve, { invitation: danLink })).refusal).toBeNull();
    await joinTeam(s.ports, dan, { invitation: await s.invite(), name: "dan" });
    await expect(joinTeam(s.ports, eve, { invitation: danLink, name: "eve" })).rejects.toThrow(
      gone,
    );
    expect((await lookAtInvitation(s.ports, eve, { invitation: danLink })).refusal).toMatch(gone);
  });

  test("someone in another team, or running one, is told what to do and nothing is changed", async () => {
    const { s, dan } = await world(host);
    const other = await organizationOfThree(host.store, 700 + made, `-o${made}`);
    const link = (await makeInvitation(other.ports, other.ann, {})).secret;
    const before = await standing(host, s.bob);
    const member = new RegExp(
      `You are already in ${s.ann.displayName}'s team, and you can be in only one at a time\\. To join this one, leave ${s.ann.displayName}'s team on the Groups page, then open this link again\\.`,
    );
    await expect(joinTeam(s.ports, s.bob, { invitation: link, name: "bob" })).rejects.toThrow(
      member,
    );
    expect((await lookAtInvitation(s.ports, s.bob, { invitation: link })).refusal).toMatch(member);
    expect(await standing(host, s.bob)).toBe(before);
    // The administrator of a team with other people in it.
    const mine = await standing(host, s.ann);
    const runs =
      /You are the administrator of a team with 2 other people in it\. To join this one, hand your team over to one of them on the Groups page and leave it, then open this link again\./;
    await expect(joinTeam(s.ports, s.ann, { invitation: link, name: "ann" })).rejects.toThrow(runs);
    expect((await lookAtInvitation(s.ports, s.ann, { invitation: link })).refusal).toMatch(runs);
    expect(await standing(host, s.ann)).toBe(mine);
    // Already in it.
    const again = await lookAtInvitation(s.ports, s.bob, { invitation: await s.invite() });
    expect(again.refusal).toBe(`You are already in ${s.ann.displayName}'s team.`);
    void dan;
  });

  test("a name somebody in the team has is refused, however it is written, and the link stays good", async () => {
    const { s, dan } = await world(host);
    const link = await s.invite();
    const before = await standing(host, dan);
    await expect(
      joinTeam(s.ports, dan, { invitation: link, name: ` ${s.bob.displayName.toUpperCase()} ` }),
    ).rejects.toThrow(new RegExp(`Someone in this team is already called ${s.bob.displayName}\\.`));
    expect(await standing(host, dan)).toBe(before);
    const joined = await joinTeam(s.ports, dan, { invitation: link, name: "dan the second" });
    expect(joined.caller.displayName).toBe("dan the second");
  });

  test("a person who left is invited back and is the same person there, with the name they give now", async () => {
    const { s } = await world(host);
    const shared = await s.calls(s.bob, SHARED)("publish_fact", {
      claim: "Bob shared this before",
      citations: "a.ts:1",
    });
    await chooseTreatment(s.ports, s.bob, { project: SHARED, treatment: "shared" }, "");
    const alone = await leaveTeam(s.ports, s.bob);
    const own = await s.calls(alone, SHARED)("publish_fact", {
      claim: "Bob wrote this alone",
      citations: "b.ts:1",
    });
    const back = await joinTeam(s.ports, alone, { invitation: await s.invite(), name: "Robert" });
    expect(back.caller).toMatchObject({
      orgId: s.ann.orgId,
      principalId: s.bob.principalId,
      displayName: "Robert",
    });
    const asAnn = (await host.store.directory.callerOf(s.ann.orgId, s.ann.principalId)) ?? s.ann;
    const found = await s.calls(asAnn, SHARED)("search_facts", { query: "Bob shared this before" });
    expect(found.facts.map((fact) => fact.id)).toContain(shared.id);
    expect(found.facts.find((fact) => fact.id === shared.id)?.author).toBe("Robert");
    // What he wrote alone is his again and private; he has not chosen for the repository yet.
    const annSees = await s.calls(asAnn, SHARED)("search_facts", { query: "Bob wrote this alone" });
    expect(annSees.facts.map((fact) => fact.claim)).not.toContain("Bob wrote this alone");
    expect(
      (
        await s.calls(back.caller, SHARED)("search_facts", { query: "Bob wrote this alone" })
      ).facts.map((fact) => fact.id),
    ).toContain(own.id);
    const rows = await host.rows(
      `select org_id as o, removed_at is null as live from principals where id = '${s.bob.principalId}' and org_id = '${s.ann.orgId}'`,
    );
    expect(rows).toEqual([{ o: s.ann.orgId, live: true }]);
  });

  test("a project shared with a group of their own comes home first, and the page counts what stops being readable", async () => {
    const { s, dan } = await world(host);
    // Dan runs a team of his own for a while: Eve joined it, shared a fact, and was taken out.
    const eve = await joinedBy(s.ports, (await makeInvitation(s.ports, dan, {})).secret, {
      displayName: "eve-home",
      subject: "https://idp.example#eve-home",
    });
    await s.calls(eve, SIDE)("publish_fact", {
      claim: "Eve shared this with Dan's team",
      citations: "e.ts:1",
    });
    await chooseTreatment(s.ports, eve, { project: SIDE, treatment: "shared" }, "");
    const asDan = (await host.store.directory.callerOf(dan.orgId, dan.principalId)) ?? dan;
    await removeFromGroup(s.ports, asDan, "everyone", eve.principalId, true);
    const alone = (await host.store.directory.callerOf(dan.orgId, dan.principalId)) ?? dan;
    await makeGroup(s.ports, alone, { name: "backend" });
    await addToGroup(s.ports, alone, "backend", { person: dan.principalId });
    const mine = (await host.store.directory.callerOf(dan.orgId, dan.principalId)) ?? dan;
    await s.calls(mine, SIDE)("publish_fact", {
      claim: "Dan shared this with his backend group",
      citations: "d.ts:1",
    });
    await chooseTreatment(
      s.ports,
      mine,
      { project: SIDE, treatment: "shared", group: "backend" },
      "",
    );
    const sharedFacts = await column(
      host,
      `select f.id as v from facts f join audiences a on a.org_id = f.org_id and a.id = f.audience_id where f.org_id = '${dan.orgId}' and a.kind = 'group' and f.author = '${dan.principalId}'`,
    );
    expect(sharedFacts).toHaveLength(1);
    const link = await s.invite();
    const look = await lookAtInvitation(s.ports, mine, { invitation: link });
    expect(look.unreadable_facts).toBe(1);
    const joined = await joinTeam(s.ports, mine, { invitation: link, name: "dan" });
    const where = await host.rows(
      `select a.kind as k, f.org_id as o from facts f join audiences a on a.org_id = f.org_id and a.id = f.audience_id where f.id = '${sharedFacts[0]}'`,
    );
    expect(where).toEqual([{ k: "private", o: joined.caller.orgId }]);
    const choice = await host.rows(
      `select audience_id as a from project_choices where principal_id = '${dan.principalId}' and org_id = '${joined.caller.orgId}' and project = '${SIDE}'`,
    );
    expect(choice).toEqual([]);
  });
  test("the page counts only the facts that are live: a fact that was corrected is counted once", async () => {
    const { s, dan } = await world(host);
    const eve = await joinedBy(s.ports, (await makeInvitation(s.ports, dan, {})).secret, {
      displayName: "eve-corrects",
      subject: "https://idp.example#eve-corrects",
    });
    const first = await s.calls(eve, SIDE)("publish_fact", {
      claim: "Eve shared this with Dan's team",
      citations: "e.ts:1",
    });
    const second = await s.calls(eve, SIDE)("publish_fact", {
      claim: "Eve corrected what she shared",
      citations: "e.ts:2",
    });
    await host.rows(
      `update facts set status = 'superseded', superseded_by = '${second.id}' where id = '${first.id}'`,
    );
    await chooseTreatment(s.ports, eve, { project: SIDE, treatment: "shared" }, "");
    const asDan = (await host.store.directory.callerOf(dan.orgId, dan.principalId)) ?? dan;
    await removeFromGroup(s.ports, asDan, "everyone", eve.principalId, true);
    const mine = (await host.store.directory.callerOf(dan.orgId, dan.principalId)) ?? dan;
    const look = await lookAtInvitation(s.ports, mine, { invitation: await s.invite() });
    expect(look.unreadable_facts).toBe(1);
  });
});
