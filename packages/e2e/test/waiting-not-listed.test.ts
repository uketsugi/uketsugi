/**
 * Activity says how many sessions whose reading by the model waits or failed it does not list,
 * whatever the newest sessions are: with twenty-five newer unread sessions the old ones are not
 * among the newest twenty, and the person is still told that they are there.
 */
import { randomUUID } from "node:crypto";
import { activityReport } from "@uketsugi/core";
import { DAY_MS } from "@uketsugi/contracts";
import { expect, test } from "vitest";
import { sharedWorld } from "./sharing-world.ts";
import { describeUseCases } from "./use-case-world.ts";

describeUseCases("sessions that wait to be read", (w) => {
  const s = sharedWorld(w);
  const unread = {
    digestedAt: null,
    modelTokens: { input: 0, output: 0 },
    digestFailure: null,
    digestWaiting: null,
  };

  /** A session of Ann's that made a call `daysAgo` days ago. */
  async function open(name: string, daysAgo: number) {
    const at = new Date(w.clock.now().getTime() - daysAgo * DAY_MS);
    const id = randomUUID();
    const project = { kind: "repository", key: "github.com/acme/waiting" } as const;
    await s.ports.store.projects.ensure(s.ann.orgId, s.ann.principalId, project);
    await s.ports.store.sessions.open({
      orgId: s.ann.orgId,
      principalId: s.ann.principalId,
      clientName: "claude-code",
      conversationId: name,
      project: project.key,
      id,
      displayId: `s-${name}`,
      clientVersion: null,
      firstCallAt: at,
      lastCallAt: at,
      lastSearchAt: at,
      lastPublishAt: null,
      refusedCalls: 0,
      calls: 1,
      briefedAt: null,
      ranCheck: false,
      note: null,
      ...unread,
    });
    return id;
  }

  test("the old ones are counted where the newest twenty hold none of them", async () => {
    const old = await Promise.all([40, 41, 42].map((days) => open(`old${days}`, days)));
    await s.ports.store.sessions.digestWaits(s.ann.orgId, old[0] ?? "", "Waiting: a limit");
    await s.ports.store.sessions.digestFailed(s.ann.orgId, old[1] ?? "", {
      at: w.clock.now(),
      reason: "no key",
    });
    await s.ports.store.sessions.digestWaits(s.ann.orgId, old[2] ?? "", "Waiting: a limit");
    for (let n = 0; n < 25; n += 1) await open(`new${n}`, 0);
    const newest = await activityReport(s.ports, s.ann, { days: 7, limit: 20 });
    expect(newest.recent).toHaveLength(20);
    expect(newest.recent.every((one) => one.digest === null)).toBe(true);
    expect(newest.waiting_not_listed).toBe(3);
    // Asked for them all, the list holds them and there are none left out.
    const all = await activityReport(s.ports, s.ann, { days: 7, limit: 100 });
    expect(all.recent).toHaveLength(28);
    expect(all.waiting_not_listed).toBe(0);
    // Another person is told nothing of them.
    expect((await activityReport(s.ports, s.bob, { days: 7, limit: 20 })).waiting_not_listed).toBe(
      0,
    );
  });
});
