/**
 * An organization's administrator is a person like any other where private records are concerned:
 * what a member keeps to themself (facts, tasks, a session and its note) is not read by the
 * administrator by id, in a list, by search, in their activity, in their export, or by removing it.
 */
import {
  activityReport,
  createApp,
  createTokenIdentity,
  exportMine,
  listFacts,
  listGroups,
  listTasks,
  removeNote,
  scopeOf,
} from "@uketsugi/core";
import { expect, test } from "vitest";
import { CHECKABLE } from "./sharing-world.ts";
import { describeUseCases } from "./use-case-world.ts";
import { CLAIM, groupsWorld, P } from "./groups-world.ts";

const NOTE =
  "Where this session stands: the ledger migration is half done and the billing job waits on it.";

describeUseCases("an administrator reads nothing private", (w) => {
  const s = groupsWorld(w);

  test("a member's private facts, tasks, session and note are not the administrator's", async () => {
    const project = P(7);
    const fact = await s.calls(s.bob, project)("publish_fact", {
      claim: CLAIM,
      citations: CHECKABLE,
    });
    await s.calls(s.bob, project)("publish_task", { title: "Bob's private task" });
    const app = createApp({ ...s.ports, identity: createTokenIdentity(s.ports) });
    const bob = await s.again(s.bob);
    await app.noteSession(bob, { client: "claude-code", id: "bobs-conversation", project }, NOTE);
    const ann = await s.again(s.ann);
    expect((await listGroups(s.ports, ann)).administrator).toBe(true);

    // The control: the person themself reads all of it.
    expect(await s.claimsOf(s.bob, project)).toEqual([CLAIM]);
    const bobsSessions = (await activityReport(s.ports, bob, { days: 7 })).recent;
    expect(JSON.stringify(bobsSessions)).toContain("ledger migration");

    // The administrator reads none of it: by id, in a list, by search, in activity, in the export.
    expect(await s.ports.store.facts.get(scopeOf(ann), fact.id)).toBeNull();
    expect((await listFacts(s.ports, ann, { project, limit: 100 })).facts).toEqual([]);
    expect((await listTasks(s.ports, ann, { project, limit: 100 })).tasks).toEqual([]);
    expect(
      (await s.calls(s.ann, project)("search_facts", { query: "ledger table" })).facts,
    ).toEqual([]);
    const seen = await activityReport(s.ports, ann, { days: 7 });
    // Ann's own search made a session of hers; none of it is Bob's.
    expect(JSON.stringify(seen)).not.toContain("ledger migration");
    const bobs = bobsSessions.find((row) => row.project === project);
    const displayId = bobs?.session ?? "";
    expect(displayId).not.toBe("");
    expect(seen.recent.map((row) => row.session)).not.toContain(displayId);
    // The counts by client are the person's own too: Bob published, Ann did not, and what she is shown is her own count.
    const published = (report: typeof seen) =>
      report.clients.reduce((sum, client) => sum + client.published, 0);
    expect(published(await activityReport(s.ports, bob, { days: 7 }))).toBeGreaterThan(0);
    expect(published(seen)).toBe(0);
    expect(seen.clients.reduce((sum, client) => sum + client.sessions, 0)).toBe(seen.recent.length);
    expect(JSON.stringify(await exportMine(s.ports, ann))).not.toContain("ledger");
    await expect(removeNote(s.ports, ann, bobs?.id ?? "")).rejects.toThrow();
  });
});
