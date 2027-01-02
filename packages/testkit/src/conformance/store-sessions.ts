import type { Caller, Store } from "@uketsugi/core";
import { expect, test } from "vitest";
import type { FakeClock, FakeIdGen } from "../fakes.ts";
import { PROJECT, UNREAD } from "./support.ts";

/** What the Store suite lends its session cases: the store under test, a person, and its clock and ids. */
export interface SessionFixture {
  store(): Store;
  person(): Caller;
  readonly clock: FakeClock;
  readonly ids: FakeIdGen;
}

/** How a Store keeps sessions: what inference, a brief and a harness's hooks read of them. */
export function sessionCases(fixture: SessionFixture): void {
  const { clock, ids } = fixture;
  test("a session is read back with its stamps and its note, and a project is created once", async () => {
    const person = fixture.person();
    const { sessions, projects } = fixture.store();
    const key = {
      orgId: person.orgId,
      principalId: person.principalId,
      clientName: "claude-code",
      conversationId: null,
      project: PROJECT,
    };
    const opened = clock.now();
    const stamps = {
      firstCallAt: opened,
      lastCallAt: opened,
      lastSearchAt: null,
      lastPublishAt: null,
    };
    const session = {
      ...key,
      id: ids.uuid(),
      displayId: "s-0001",
      clientVersion: "2.1",
      ...stamps,
      refusedCalls: 0,
      calls: 1,
      briefedAt: null,
      ranCheck: false,
      note: null,
      ...UNREAD,
    };
    const ref = { kind: "repository" as const, key: PROJECT };
    const first = await projects.ensure(person.orgId, person.principalId, ref);
    expect(await projects.ensure(person.orgId, person.principalId, ref)).toEqual(first);
    await sessions.open(session);
    expect(await sessions.latestOf(key)).toEqual(session);
    clock.advance(60_000);
    // A session keeps the version it opened with: a call's own is taken only where it has none.
    await sessions.touch(person.orgId, session.id, clock.now(), "search", "2.2");
    const note = { text: "Stopped after the queue tests.", final: true, at: clock.now() };
    await sessions.setNote(person.orgId, session.id, note);
    const touched = { lastCallAt: clock.now(), lastSearchAt: clock.now(), calls: 2, note };
    expect(await sessions.latestOf(key)).toEqual({ ...session, ...touched });
    expect(await sessions.latestOf({ ...key, project: "github.com/acme/other" })).toBeNull();
    expect(await sessions.latestOf({ ...key, conversationId: "c-1" })).toBeNull();
    const who = [person.orgId, person.principalId, PROJECT] as const;
    expect((await sessions.latest(...who))?.note).toEqual(note);

    // A session its harness began, which has called nothing and left no word: it is its
    // conversation's and its project's latest, no brief tells of it and Activity counts none of it.
    clock.advance(60_000);
    const begun = {
      ...session,
      ...stamps,
      id: ids.uuid(),
      conversationId: "c-1",
      clientVersion: null,
      firstCallAt: clock.now(),
      lastCallAt: clock.now(),
      calls: 0,
    };
    await sessions.open(begun);
    const mine = [person.orgId, person.principalId] as const;
    expect(await sessions.latest(...who)).toEqual(begun);
    expect(await sessions.latestIn(...mine, "claude-code", "c-1")).toEqual(begun);
    expect(await sessions.latestIn(...mine, "claude-code", "c-2")).toBeNull();
    expect(await sessions.latestIn(...mine, "antigravity", "c-1")).toBeNull();
    const next = ids.uuid();
    expect((await sessions.previous(...who, next))?.id).toBe(session.id);
    expect(await sessions.previous(...who, session.id)).toBeNull();
    expect((await sessions.recent(...mine, 5)).map((recent) => recent.id)).toEqual([session.id]);
    expect(await sessions.activity(...mine, opened)).toMatchObject([{ sessions: 1 }]);
    await sessions.touch(person.orgId, begun.id, clock.now(), "other", "2.2");
    expect(await sessions.previous(...who, next)).toMatchObject({
      id: begun.id,
      calls: 1,
      clientVersion: "2.2",
    });
    const activity = await sessions.activity(...mine, opened);
    expect(activity).toEqual([
      {
        clientName: "claude-code",
        clientVersion: "2.1",
        sessions: 1,
        searched: 1,
        published: 0,
        refused: 0,
      },
      {
        clientName: "claude-code",
        clientVersion: "2.2",
        sessions: 1,
        searched: 0,
        published: 0,
        refused: 0,
      },
    ]);
    // The previous session is the one that spoke last: a note is written long after the last call.
    clock.advance(60_000);
    const later = { text: "The queue tests pass.", final: false, at: clock.now() };
    await sessions.setNote(person.orgId, session.id, later);
    expect(await sessions.previous(...who, next)).toMatchObject({ id: session.id, note: later });
    const known = await sessions.byIds(person.orgId, [session.id, ids.uuid()]);
    expect(known.map((entry) => entry.clientName)).toEqual(["claude-code"]);
  });

  test("every note is listed and removed, however old and however many sessions there are, and only the person's own", async () => {
    const person = fixture.person();
    const { sessions } = fixture.store();
    const DAY = 86_400_000;
    const start = clock.now();
    // The person may hold notes from the cases before.
    const held = (await sessions.noted(person.orgId, person.principalId)).length;
    // Twenty-five sessions, one a day, each with a note and a turn kept for the model step.
    const opened: string[] = [];
    for (let day = 0; day < 25; day += 1) {
      const at = new Date(start.getTime() + day * DAY);
      const id = ids.uuid();
      opened.push(id);
      await sessions.open({
        orgId: person.orgId,
        principalId: person.principalId,
        clientName: "claude-code",
        conversationId: `old-${day}`,
        project: PROJECT,
        id,
        displayId: `s-${String(day).padStart(4, "0")}`,
        clientVersion: null,
        firstCallAt: at,
        lastCallAt: at,
        lastSearchAt: null,
        lastPublishAt: null,
        refusedCalls: 0,
        calls: 1,
        briefedAt: null,
        ranCheck: false,
        note: { text: `Note ${day}`, final: false, at },
        ...UNREAD,
      });
      await sessions.addTurn(person.orgId, id, { id: ids.uuid(), at, request: "q", answer: "a" });
    }
    clock.advance(25 * DAY);
    const mine = [person.orgId, person.principalId] as const;
    // The twenty a page shows are the newest; the list of notes is all of them.
    expect(await sessions.recent(...mine, 20)).toHaveLength(20);
    expect(await sessions.recent(...mine, 100, start)).toHaveLength(25);
    expect((await sessions.noted(...mine)).map((entry) => entry.id).slice(0, 25)).toEqual(
      [...opened].reverse(),
    );
    const week = new Date(start.getTime() + 18 * DAY);
    expect(await sessions.recent(...mine, 100, week)).toHaveLength(7);
    expect(await sessions.kept(...mine)).toEqual({ notes: 25 + held, turns: 25 });
    expect((await sessions.noted(...mine, 4)).map((entry) => entry.id)).toEqual(
      [...opened].reverse().slice(0, 4),
    );
    // Only the turns go: the notes stay, and a second call finds none.
    expect(await sessions.clearTurns(...mine)).toBe(25);
    expect(await sessions.clearTurns(...mine)).toBe(0);
    expect(await sessions.kept(...mine)).toEqual({ notes: 25 + held, turns: 0 });
    expect(await sessions.clearNotes(...mine)).toEqual({ notes: 25 + held, turns: 0 });
    expect(await sessions.noted(...mine)).toEqual([]);
    for (const id of opened) expect(await sessions.turns(person.orgId, id)).toEqual([]);
    expect(await sessions.clearNotes(...mine)).toEqual({ notes: 0, turns: 0 });
  });

  test("a session whose reading waits or failed stays in the recent list whatever its age, one read or not yet read does not", async () => {
    const person = fixture.person();
    const { sessions } = fixture.store();
    const DAY = 86_400_000;
    const old = new Date(clock.now().getTime() - 30 * DAY);
    const open = async (name: string) => {
      const id = ids.uuid();
      await sessions.open({
        orgId: person.orgId,
        principalId: person.principalId,
        clientName: "claude-code",
        conversationId: name,
        project: PROJECT,
        id,
        displayId: `s-${name}`,
        clientVersion: null,
        firstCallAt: old,
        lastCallAt: old,
        lastSearchAt: old,
        lastPublishAt: null,
        refusedCalls: 0,
        calls: 1,
        briefedAt: null,
        ranCheck: false,
        note: null,
        ...UNREAD,
      });
      return id;
    };
    const waiting = await open("waiting");
    await sessions.digestWaits(person.orgId, waiting, "Waiting: a limit is used up");
    const failed = await open("failed");
    await sessions.digestFailed(person.orgId, failed, { at: old, reason: "no key" });
    const plain = await open("plain");
    const since = new Date(clock.now().getTime() - 7 * DAY);
    const mine = [person.orgId, person.principalId] as const;
    const listed = (await sessions.recent(...mine, 100, since)).map((entry) => entry.id);
    expect(listed).toEqual(expect.arrayContaining([waiting, failed]));
    expect(listed).not.toContain(plain);
    // What the list is chosen from is counted by the same condition, before the limit cuts it.
    expect(await sessions.recentCount(...mine, since)).toBe(listed.length);
    expect(await sessions.recent(...mine, 1, since)).toHaveLength(1);
    // Those whose reading waits or failed are counted by themselves, whatever the days asked for.
    expect(await sessions.waitingCount(...mine)).toBe(2);
  });
}
