/**
 * What was begun before a person's memory moved and is finished after: a tool call, a hook of a
 * harness, a dashboard request and a worker's job. None writes in the place it was begun for and
 * none is lost without a word: it is refused with words that say to send it again, or its work goes
 * with the person. And the race of a publish against the departure, over and over on a server.
 */
import { DELETE_ACCOUNT_WORDS } from "@uketsugi/contracts";
import {
  chooseTreatment,
  createNamedProject,
  createWorker,
  deleteAccount,
  handOver,
  leaveTeam,
  type Caller,
} from "@uketsugi/core";
import { FakeEmbedder } from "@uketsugi/testkit";
import { beforeAll, expect, test } from "vitest";
import {
  ADD_PERSON,
  onEachHost,
  organizationOfThree,
  type Host,
  type People,
} from "./support/leave-world.ts";

const PROJECT = "github.com/acme/moved";
const WHAT = /Your person's memory moved to another organization while this call was running\./;
const WORDS = new RegExp(`${WHAT.source} Nothing was written\\. Send the call again\\.`);
const CONVERSATION = { client: "leave-test", id: "late-conversation", project: PROJECT };

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let made = 0;
async function team(host: Host): Promise<People> {
  made += 1;
  return organizationOfThree(host.store, 200 + made, `-v${made}`);
}

/** What the old organization holds of a person's private audience, in the tables a write goes to. */
async function leftBehind(host: Host, who: Caller): Promise<number> {
  let found = 0;
  for (const table of ["facts", "tasks", "events"]) {
    const [row] = await host.rows(
      `select count(*)::int as n from ${table} where org_id = '${who.orgId}' and audience_id = '${who.privateAudienceId}'`,
    );
    found += Number(row?.n);
  }
  const [sessions] = await host.rows(
    `select count(*)::int as n from sessions where org_id = '${who.orgId}' and principal_id = '${who.principalId}'`,
  );
  return found + Number(sessions?.n);
}

onEachHost("a write begun before the move", (open) => {
  let host: Host;
  beforeAll(() => {
    host = open();
  });

  test("a tool call is refused with the words and writes nothing, and sent again to where the person is it succeeds", async () => {
    const s = await team(host);
    await s.calls(s.bob, PROJECT)("publish_fact", {
      claim: "Before the move",
      citations: "a.ts:1",
    });
    const now = await leaveTeam(s.ports, s.bob);
    await expect(
      s.calls(s.bob, PROJECT)("publish_fact", { claim: "Late call", citations: "b.ts:1" }),
    ).rejects.toThrow(WORDS);
    expect(await leftBehind(host, s.bob)).toBe(0);
    const again = await s.calls(now, PROJECT)("publish_fact", {
      claim: "Late call",
      citations: "b.ts:1",
    });
    expect(again.created).toBe(true);
  });

  test("a harness hook is refused the same way and keeps nothing in the old place", async () => {
    const s = await team(host);
    await s.app.noteSession(
      s.bob,
      CONVERSATION,
      "I traced the retry path in src/queue/retry.ts:40.",
    );
    const now = await leaveTeam(s.ports, s.bob);
    await expect(
      s.app.noteSession(
        s.bob,
        { ...CONVERSATION, id: "another" },
        "A note after the move, in src/x.ts:1.",
      ),
    ).rejects.toThrow(WHAT);
    await expect(
      s.app.noteSession(s.bob, CONVERSATION, "A note on the session that moved, in src/x.ts:1."),
    ).rejects.toThrow(WHAT);
    expect(await leftBehind(host, s.bob)).toBe(0);
    const kept = await s.app.noteSession(
      now,
      CONVERSATION,
      "A note on the session that moved, in src/x.ts:1.",
    );
    expect(kept?.orgId).toBe(now.orgId);
  });

  test("a dashboard request is refused the same way", async () => {
    const s = await team(host);
    await s.calls(s.bob, PROJECT)("publish_fact", {
      claim: "Before the move",
      citations: "a.ts:1",
    });
    await leaveTeam(s.ports, s.bob);
    await expect(
      chooseTreatment(s.ports, s.bob, { project: PROJECT, treatment: "shared" }, ADD_PERSON),
    ).rejects.toThrow(WHAT);
    await expect(
      createNamedProject(s.ports, s.bob, { slug: "late", name: "Late" }),
    ).rejects.toThrow(WHAT);
    expect(await leftBehind(host, s.bob)).toBe(0);
  });

  test("a worker's job in flight does not write in the old place, and is finished where the person is", async () => {
    const s = await team(host);
    await s.calls(s.bob, PROJECT)("publish_fact", {
      claim: "Embedded after the move",
      citations: "a.ts:1",
    });
    let release: () => void = () => undefined;
    let reached: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const arrived = new Promise<void>((resolve) => (reached = resolve));
    const slow = new FakeEmbedder();
    const embedder = {
      model: slow.model,
      dims: slow.dims,
      embed: async (...args: Parameters<FakeEmbedder["embed"]>) => {
        reached();
        await gate;
        return slow.embed(...args);
      },
    };
    const worker = createWorker({ ...s.ports, embedder });
    const draining = worker.drain();
    await arrived;
    const now = await leaveTeam(s.ports, s.bob);
    release();
    await draining;
    const row = async (org: string) =>
      host.rows(
        `select vector is not null as embedded from facts where org_id = '${org}' and audience_id = '${now.privateAudienceId}'`,
      );
    expect(await leftBehind(host, s.bob)).toBe(0);
    // The job moved with the person while claimed: it is free to be claimed again when its claim runs out,
    // and then it is finished where the person is.
    s.clock.advance(60 * 60 * 1000);
    const again = createWorker({ ...s.ports, store: worker.store });
    while ((await again.drain()) > 0);
    expect(await row(now.orgId)).toEqual([{ embedded: true }]);
    expect(await row(s.bob.orgId)).toEqual([]);
  });
});

onEachHost("a publish against a departure", (open) => {
  let host: Host;
  beforeAll(() => {
    host = open();
  });

  test("over and over, each ends with the fact moved or the call refused, and never a fact left behind", async () => {
    const s = await team(host);
    const rounds = 40;
    const ends = { moved: 0, refused: 0 };
    for (let n = 0; n < rounds; n += 1) {
      const person = await s.join(`racer${n}`);
      const claim = `Racing fact ${n}`;
      const [published, left] = await Promise.allSettled([
        s.calls(person, PROJECT)("publish_fact", { claim, citations: "r.ts:1" }),
        pause(n % 8).then(() => leaveTeam(s.ports, person)),
      ]);
      expect(left.status).toBe("fulfilled");
      const now = left.status === "fulfilled" ? left.value : person;
      expect(await leftBehind(host, person)).toBe(0);
      const there = await host.rows(
        `select org_id as o from facts where claim = '${claim}' and audience_id = '${person.privateAudienceId}'`,
      );
      if (published.status === "fulfilled") {
        expect(there).toEqual([{ o: now.orgId }]);
        ends.moved += 1;
      } else {
        expect(String((published.reason as Error).message)).toMatch(WORDS);
        expect(there).toEqual([]);
        const sent = await s.calls(now, PROJECT)("publish_fact", { claim, citations: "r.ts:1" });
        expect(sent.created).toBe(true);
        ends.refused += 1;
      }
    }
    expect(ends.moved + ends.refused).toBe(rounds);
  });
});

onEachHost("a departure, a hand-over and an account's deletion at once", (open) => {
  let host: Host;
  beforeAll(() => {
    host = open();
  });

  test("leave a team that has people with exactly one administrator, whichever order they land in", async () => {
    // Rounds go on until two different endings were seen, up to a bound; under load the three
    // calls may end alike every time, which is no failure. The safety checks run in every round.
    const outcomes = new Set<string>();
    for (let n = 0; n < 40 && (n < 15 || outcomes.size < 2); n += 1) {
      const s = await team(host);
      const [handed, leaving, deleted] = await Promise.allSettled([
        handOver(s.ports, s.ann, { person: s.bob.principalId }),
        pause(n % 4).then(() => leaveTeam(s.ports, s.bob)),
        pause((n >> 1) % 4).then(() =>
          deleteAccount(s.ports, s.ann, { confirm: DELETE_ACCOUNT_WORDS }),
        ),
      ]);
      outcomes.add([handed, leaving, deleted].map((r) => r.status[0]).join(""));
      const people = await host.rows(
        `select id, administrator as a from principals where org_id = '${s.ann.orgId}' and removed_at is null`,
      );
      // A team that has people has one administrator; one that has none has nobody to run.
      expect(
        people.filter((p) => p.a === true),
        `round ${n}`,
      ).toHaveLength(people.length === 0 ? 0 : 1);
      // Nobody is live in two places.
      const live = await host.rows(
        `select id from principals where removed_at is null and id in ('${s.ann.principalId}','${s.bob.principalId}','${s.cy.principalId}')
         group by id having count(*) > 1`,
      );
      expect(live).toEqual([]);
    }
  });
});
