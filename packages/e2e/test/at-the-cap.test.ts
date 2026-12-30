/**
 * What an edition that has no room for one more of a person's facts and tasks (`CorePorts.room`)
 * refuses: what would add one, whoever writes it, and nothing else. A correction, a repeat and a
 * hand-off pass, and a model reading a finished session writes nothing more. Where the edition
 * asks nothing, nothing is refused.
 */
import { ToolFailure } from "@uketsugi/core";
import { expect, test } from "vitest";
import { candidate, FOUND, scripted, serverWith } from "./digest-world.ts";
import { describeUseCases } from "./use-case-world.ts";

const NO_ROOM = new ToolFailure("forbidden", {
  what: "The plan holds up to 1 facts and tasks.",
  meaning: "No new fact or task is accepted until there is room.",
  next: "Tell the person.",
});

describeUseCases("a person whose edition has no room for more", (w) => {
  const cited = (claim: string) => ({ claim, citations: "src/queue/retry.ts:40-62" });

  const heldFacts = async (): Promise<number> =>
    (
      await w.store.projects.authored(
        { orgId: w.owner.orgId, audienceIds: w.owner.visibleAudienceIds },
        w.owner.principalId,
      )
    ).facts;

  /** A server whose edition says there is room until `fill` is called. */
  function server(runner?: ReturnType<typeof scripted>) {
    let full = false;
    const told: boolean[] = [];
    const made = serverWith(w, runner, {
      room: () => Promise.resolve(full ? NO_ROOM : null),
      turnedAway: (_caller, byCall) => {
        told.push(byCall);
        return Promise.reject(new Error("the note could not be written"));
      },
    });
    return { ...made, told, fill: () => void (full = true), empty: () => void (full = false) };
  }

  test("what would add a fact or a task is refused, and a correction, a repeat and a hand-off pass", async () => {
    const s = server();
    const fact = await s.call("publish_fact", cited("Retries live in the queue"));
    const task = await s.call("publish_task", { title: "Check the retries", claim: true });
    s.fill();

    // The edition is told of each refusal, as of a call; its note failing changes nothing the person reads.
    await expect(s.call("publish_fact", cited("Backoff is capped at 30 seconds"))).rejects.toThrow(
      "No new fact or task is accepted until there is room",
    );
    await expect(s.call("publish_task", { title: "Rotate the secret" })).rejects.toThrow(
      "No new fact or task is accepted until there is room",
    );
    expect(s.told).toEqual([true, true]);
    const corrected = await s.call("publish_fact", {
      ...cited("Retries live in the job queue"),
      supersedes: fact.id,
    });
    expect(corrected).toMatchObject({ id: fact.id, created: false });
    expect(await s.call("publish_fact", cited("Retries live in the job queue"))).toMatchObject({
      id: fact.id,
      created: false,
    });
    expect(await s.call("publish_task", { title: "Check the retries" })).toMatchObject({
      created: false,
      task: { id: task.task.id },
    });
    const handed = await s.call("update_task", {
      id: task.task.id,
      state: "released",
      note: "Left off at the backoff.",
      lease: task.lease,
    });
    expect(handed.changed).toBe(true);
  });

  test("a model reading a finished session writes nothing more at the cap", async () => {
    const runner = scripted({
      extract: () => ({ facts: [candidate("Retries live in the queue", ["src/queue/retry.ts"])] }),
    });
    const s = server(runner);
    const before = await heldFacts();
    await s.call("search_facts", { query: "how are webhooks retried" });
    s.fill();
    await s.end(FOUND);
    await s.drain();
    expect(s.reports).toHaveLength(1);
    expect(s.reports[0]).toMatchObject({ written: 0, refused: { full: 1 } });
    expect(await heldFacts()).toBe(before);
    // The reading is the model step's, not a call the edition counted.
    expect(s.told).toEqual([false]);
  });

  test("one reading stops where the room ends, and what it leaves over is counted as refused for want of room", async () => {
    const claims = [
      "Retries live in the queue",
      "Backoff is capped",
      "Deliveries are deduplicated",
      "The cap was raised",
    ];
    const runner = scripted({
      extract: () => ({ facts: claims.map((claim) => candidate(claim, ["src/queue/retry.ts"])) }),
    });
    const before = await heldFacts();
    // The edition counts what the person holds each time it is asked: one more fits.
    const made = serverWith(w, runner, {
      room: async () => ((await heldFacts()) >= before + 1 ? NO_ROOM : null),
    });
    await made.call("search_facts", { query: "how are webhooks retried" });
    await made.end(FOUND);
    await made.drain();
    expect(made.reports[0]).toMatchObject({ written: 1, refused: { full: 3 } });
    expect(await heldFacts()).toBe(before + 1);
  });

  test("an edition that asks nothing refuses nothing", async () => {
    const s = serverWith(w, undefined);
    for (const claim of ["One thing is so", "Another thing is so", "A third thing is so"]) {
      expect((await s.call("publish_fact", cited(claim))).created).toBe(true);
    }
  });
});
