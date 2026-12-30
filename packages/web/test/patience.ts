/**
 * How the page tests wait. A query that waits for a text (`findBy…`, `waitFor`) is given a window,
 * and at its end asks whether the page is still at work: whether it changed or has a request
 * unanswered. If it is, the wait goes on in another window, up to the hang guard, so a busy
 * machine, which only makes the page later, never fails a test that would pass. If it is not, the
 * text will not come, and the query fails as it would have at the guard, naming what it looked
 * for, after the one window instead of five minutes of nothing.
 */
import { configure, getConfig } from "@testing-library/react";
import { HANG_GUARD_MS } from "@uketsugi/testkit";
import type { SetupServer } from "msw/node";

/** The window a query waits in before asking whether the page is at work. */
export const QUIET_MS = 10_000;

/** Makes every query of the test file wait as above, for the page that `api` answers. */
export function waitWhileBusy(api: SetupServer): void {
  let changes = 0;
  let unanswered = 0;
  new MutationObserver(() => (changes += 1)).observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  api.events.on("request:start", () => (unanswered += 1));
  api.events.on("request:end", () => (unanswered -= 1));
  const config = getConfig();
  const asyncWrapper = config.asyncWrapper.bind(config);
  configure({
    asyncUtilTimeout: QUIET_MS,
    asyncWrapper: (wait: () => Promise<unknown>) =>
      asyncWrapper(async () => {
        // The test's own limit is the guard: stop a window short of it, so that the query's own
        // message is what the test ends with.
        const stop = Date.now() + HANG_GUARD_MS - 2 * QUIET_MS;
        for (;;) {
          const before = changes;
          try {
            return await wait();
          } catch (error) {
            const atWork = changes !== before || unanswered > 0;
            if (!atWork || Date.now() >= stop) throw error;
          }
        }
      }),
  });
}
