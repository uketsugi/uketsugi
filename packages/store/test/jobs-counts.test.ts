/** What was given up "in the last day" is counted back from the time the caller names, not from the database's clock. */
import { DAY_MS } from "@uketsugi/contracts";
import {
  fakeUuid,
  SAMPLE_PROJECT,
  sampleEvent,
  sampleFactContent,
  targetOf,
} from "@uketsugi/testkit";
import { afterAll, beforeAll, expect, test } from "vitest";
import { openEmbeddedStore } from "../src/index.ts";
import { sampleOwner } from "./support/sample.ts";

const NOW = new Date("2020-06-01T12:00:00.000Z");
const HOUR = 3_600_000;

let store: Awaited<ReturnType<typeof openEmbeddedStore>>;
beforeAll(async () => {
  store = await openEmbeddedStore();
});
afterAll(() => store.close());

test("a job given up 23 hours before `now` is recent and one given up 25 hours before is not, at any `now`", async () => {
  const owner = await sampleOwner(store);
  const ages = [23, 25];
  for (const [n, hours] of ages.entries()) {
    const id = fakeUuid(2, n);
    const runAfter = new Date(NOW.getTime() - hours * HOUR);
    await store.unit(targetOf(owner, runAfter), async (unit) => {
      await unit.facts.insert({
        id,
        project: SAMPLE_PROJECT,
        author: owner.principalId,
        content: sampleFactContent(`A fact whose reading failed ${n}`),
        vector: null,
      });
      await unit.append(sampleEvent(id, owner.principalId));
      await unit.enqueue({ id: fakeUuid(3, n), kind: "embed", subject: id, runAfter });
    });
  }
  const claimed = await store.jobs.claim(NOW, 60_000, 10);
  expect(claimed).toHaveLength(2);
  for (const job of claimed) await store.jobs.fail(job, null);
  expect(await store.jobs.counts(NOW)).toMatchObject({ dead: 2, deadRecent: 1 });
  // Two hours later the first is more than a day old too; a day earlier, neither is yet dead.
  expect(await store.jobs.counts(new Date(NOW.getTime() + 2 * HOUR))).toMatchObject({
    deadRecent: 0,
  });
  expect(await store.jobs.counts(new Date(NOW.getTime() - DAY_MS))).toMatchObject({
    deadRecent: 2,
  });
});
