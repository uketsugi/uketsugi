/**
 * A person's closing notes, all of them, however old: they are listed on the page that speaks of
 * them, removed one by one or all at once, and what is removed is in no brief, no export and no
 * page afterwards. Twenty-five sessions is five more than the twenty Activity lists.
 */
import {
  activityReport,
  createApp,
  createTokenIdentity,
  exportMine,
  listNotes,
  removeAllNotes,
  removeNote,
} from "@uketsugi/core";
import { toolCaller } from "@uketsugi/testkit";
import { DAY_MS } from "@uketsugi/contracts";
import { expect, test } from "vitest";
import { sharedWorld } from "./sharing-world.ts";
import { CLIENT, describeUseCases } from "./use-case-world.ts";

describeUseCases("the closing notes of a person", (w) => {
  const s = sharedWorld(w);
  const project = "github.com/acme/old-notes";
  const app = () => createApp({ ...s.ports, identity: createTokenIdentity(s.ports) });

  /** A session of `who` that left a note, one day after the last. */
  async function leave(who: typeof s.ann, n: number, text: string): Promise<void> {
    const conversation = { client: CLIENT.name, id: `old-${who.displayName}-${n}`, project };
    const client = { ...CLIENT, conversationId: conversation.id };
    await toolCaller(app(), who, client, project)("search_facts", { query: "anything" });
    await app().noteSession(who, conversation, text);
    await app().endSession(who, conversation);
    w.clock.advance(DAY_MS);
  }

  async function notes(who: typeof s.ann): Promise<string[]> {
    return (await listNotes(s.ports, who, { limit: 100 })).notes.map(
      (entry) => entry.note?.text ?? "",
    );
  }

  test("every note is listed, however old, and the Activity page says what its days hold", async () => {
    for (let n = 0; n < 25; n += 1) await leave(s.ann, n, `Ann's note ${n}`);
    for (let n = 0; n < 3; n += 1) await leave(s.bob, n, `Bob's note ${n}`);

    const mine = await notes(s.ann);
    expect(mine).toHaveLength(25);
    expect(mine[0]).toBe("Ann's note 24");
    expect(mine.at(-1)).toBe("Ann's note 0");
    const report = await activityReport(s.ports, s.ann, { days: 7 });
    // Only the sessions of the days chosen: seven days, though twenty-eight sessions are older than that.
    expect(report.recent.length).toBeLessThanOrEqual(8);
    expect(report.recent.every((one) => one.note !== null)).toBe(true);
    const counted = report.clients.reduce((sum, client) => sum + client.sessions, 0);
    expect(counted).toBe(report.recent.length);
    // The days' sessions come in parts of the size asked for, and the clients' counts are of all of them.
    const part = await activityReport(s.ports, s.ann, { days: 90, limit: 3 });
    expect(part.recent).toHaveLength(3);
    // The list says how many it is chosen from, whatever its part: the page asks for more by it.
    expect(part.recent_total).toBeGreaterThan(3);
    expect(report.recent_total).toBe(report.recent.length);
    expect(part.clients.reduce((sum, client) => sum + client.sessions, 0)).toBeGreaterThan(3);
  });

  test("the oldest note can be removed on its own, and is then in no export", async () => {
    const [oldest] = (await listNotes(s.ports, s.ann, { limit: 100 })).notes.slice(-1);
    await removeNote(s.ports, s.ann, oldest?.id ?? "");
    expect(await notes(s.ann)).toHaveLength(24);
    const exported = (await exportMine(s.ports, s.ann)).session_notes.map((note) => note.text);
    expect(exported).not.toContain("Ann's note 0");
    expect(exported).toHaveLength(24);
    // Another person's note is not among one's own.
    const bobs = (await listNotes(s.ports, s.bob, {})).notes[0];
    await expect(removeNote(s.ports, s.ann, bobs?.id ?? "")).rejects.toMatchObject({
      code: "not_found",
    });
  });

  test("all of them go in one act that says how many, and only the person's own", async () => {
    await s.calls(s.ann, project)("publish_fact", {
      claim: "The old notes are kept for the person",
      citations: "docs/your-data.md:1",
    });
    // Bob has a turn waiting for the model, and so has Ann in a session that has no note.
    const [bobs] = await w.store.sessions.noted(s.bob.orgId, s.bob.principalId);
    const turn = (n: number) => ({
      id: w.ids.uuid(),
      at: w.clock.now(),
      request: `q${n}`,
      answer: "a",
    });
    await w.store.sessions.addTurn(s.bob.orgId, bobs?.id ?? "", turn(1));
    const [anns] = await w.store.sessions.noted(s.ann.orgId, s.ann.principalId);
    await w.store.sessions.addTurn(s.ann.orgId, anns?.id ?? "", turn(2));
    expect(await listNotes(s.ports, s.ann, {})).toMatchObject({ total: 24, turns: 1 });
    expect((await listNotes(s.ports, s.ann, { limit: 5 })).notes).toHaveLength(5);
    expect(await removeAllNotes(s.ports, s.ann)).toEqual({ removed: 24, turns: 1 });
    // Bob's turn is still waiting: removing Ann's touches nobody else's.
    expect(await w.store.sessions.turns(s.bob.orgId, bobs?.id ?? "")).toHaveLength(1);
    expect(await listNotes(s.ports, s.bob, {})).toMatchObject({ total: 3, turns: 1 });
    expect(await notes(s.ann)).toEqual([]);
    expect((await exportMine(s.ports, s.ann)).session_notes).toEqual([]);
    // Bob's three stay, and what Ann published stays.
    expect(await notes(s.bob)).toHaveLength(3);
    expect((await exportMine(s.ports, s.ann)).facts.map((fact) => fact.claim)).toContain(
      "The old notes are kept for the person",
    );
    // A turn waiting in a session with no note is something to remove too, and is counted and removed.
    await w.store.sessions.addTurn(s.ann.orgId, anns?.id ?? "", turn(3));
    expect(await listNotes(s.ports, s.ann, {})).toMatchObject({ total: 0, turns: 1 });
    expect(await removeAllNotes(s.ports, s.ann)).toEqual({ removed: 0, turns: 1 });
    expect(await removeAllNotes(s.ports, s.ann)).toEqual({ removed: 0, turns: 0 });
  });

  test("a removed note is in no brief", async () => {
    const conversation = { client: CLIENT.name, id: "gone-1", project };
    const first = { ...CLIENT, conversationId: conversation.id };
    await toolCaller(app(), s.ann, first, project)("search_facts", { query: "anything" });
    await app().noteSession(s.ann, conversation, "The wrapped-up thing nobody should read again");
    await app().endSession(s.ann, conversation);
    w.clock.advance(DAY_MS);
    const client = { name: CLIENT.name, version: null, conversationId: "gone-2" };
    expect(await app().beginSession(s.ann, client, project)).toContain("nobody should read again");
    await removeAllNotes(s.ports, s.ann);
    const next = { ...client, conversationId: "gone-3" };
    expect(await app().beginSession(s.ann, next, project)).not.toContain(
      "nobody should read again",
    );
  });
});
