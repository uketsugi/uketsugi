/** The order a task listing runs in, in the database: every state against every other, and tasks that tie. */
import { scopeOf, type TaskState } from "@uketsugi/core";
import { fakeUuid, SAMPLE_PROJECT, targetOf } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import { onEachHost } from "./support/leave-world.ts";
import { sampleOwner } from "./support/sample.ts";

const NOW = new Date("2026-03-01T12:00:00.000Z");
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

/** One task: made at `made`, put in `state` at `changed`; a claim runs out at `expires`. */
interface Row {
  readonly name: string;
  readonly state: TaskState;
  readonly made: number;
  readonly changed: number;
  readonly expires?: number;
}

const ROWS: readonly Row[] = [
  { name: "done", state: "done", made: 0, changed: 9 },
  { name: "held", state: "claimed", made: 0, changed: 8, expires: 60 },
  { name: "open-newer", state: "open", made: 7, changed: 7 },
  { name: "open-older", state: "open", made: 1, changed: 7 },
  { name: "open-twin-a", state: "open", made: 3, changed: 3 },
  { name: "open-twin-b", state: "open", made: 3, changed: 3 },
  { name: "lapsed", state: "claimed", made: 0, changed: 5, expires: -1 },
  { name: "lapsed-at-now", state: "claimed", made: 0, changed: 5, expires: 0 },
  { name: "handed-older", state: "handed_off", made: 0, changed: 2 },
  { name: "handed-newer", state: "handed_off", made: 0, changed: 6 },
  { name: "handed-twin-a", state: "handed_off", made: 0, changed: 4 },
  { name: "handed-twin-b", state: "handed_off", made: 0, changed: 4 },
];

onEachHost("the order of a task listing", (host) => {
  test("a listing runs from what can be picked up to what cannot, and ties break by id", async () => {
    const { store } = host();
    const owner = await sampleOwner(store);
    const names = new Map<string, string>();
    for (const [n, row] of ROWS.entries()) {
      const id = fakeUuid(4, n);
      names.set(id, row.name);
      await store.unit(targetOf(owner, at(row.made)), (unit) =>
        unit.tasks.insert({
          id,
          project: SAMPLE_PROJECT,
          title: row.name,
          description: null,
          tracked: false,
          publisher: owner.principalId,
          lease: null,
        }),
      );
      if (row.state === "open") continue;
      const lease =
        row.state === "claimed"
          ? {
              tokenHash: "00".repeat(32),
              holder: owner.principalId,
              session: fakeUuid(5, n),
              expiresAt: at(row.expires ?? 0),
            }
          : null;
      await store.unit(targetOf(owner, at(row.changed)), (unit) =>
        unit.tasks.change(id, 1, { state: row.state, lease }),
      );
    }
    const listed = await store.tasks.list(scopeOf(owner), {
      project: SAMPLE_PROJECT,
      pickUpAt: NOW,
      limit: 100,
    });
    expect(listed.map((task) => names.get(task.id))).toEqual([
      "handed-newer",
      "handed-twin-a",
      "handed-twin-b",
      "handed-older",
      "lapsed",
      "lapsed-at-now",
      "open-older",
      "open-twin-a",
      "open-twin-b",
      "open-newer",
      "held",
      "done",
    ]);
  });
});
