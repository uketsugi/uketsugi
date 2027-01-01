import { vi } from "vitest";
import { getCurrentTest } from "vitest/suite";
import { HANG_GUARD_MS } from "./guard.ts";

/** The time a test keeps for what follows a wait that never came true: its own cleanup and its report. */
const KEPT_MS = 2000;

/**
 * How long a wait may last from now: the hang guard, or less where the test or hook it runs in has
 * a limit nearer, less what it has used and what its cleanup needs. A wait must give up before the
 * test does, or the test dies as "timed out" and says nothing of what it waited for.
 */
function patience(): number {
  const test = getCurrentTest();
  const limit = test?.timeout ? Math.min(test.timeout, HANG_GUARD_MS) : HANG_GUARD_MS;
  const used = test?.result?.startTime === undefined ? 0 : Date.now() - test.result.startTime;
  return Math.max(1, limit - used - Math.min(KEPT_MS, limit / 10));
}

/**
 * Runs `check` until it stops throwing, and gives back what it returned: a wait for a state, which
 * a busy machine only makes later. It gives up at the hang guard, or before the limit of the test
 * it runs in where that is nearer, with the last thing `check` threw.
 */
export function eventually<T>(check: () => T | Promise<T>, interval = 50): Promise<T> {
  return vi.waitFor(check, { timeout: patience(), interval });
}
