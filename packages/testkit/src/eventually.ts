import { TestRunner, vi } from "vitest";
import { HANG_GUARD_MS } from "./guard.ts";

/** The time a test keeps for what follows a wait that never came true: its own cleanup and its report. */
const KEPT_MS = 2000;
/** Where nothing says how much of its limit a hook has used, a wait ends at this share of the guard, which is the limit of every hook. */
const IN_A_HOOK = 0.8;

/** What a wait reads of a running test: its limit and when it began. */
type Running = { timeout: number; result?: { startTime?: number } };

/**
 * How long a wait may last from now. In a test: its limit (the guard where it has none nearer),
 * less what it has used and what its cleanup needs. In a hook, which has no test to read it from,
 * a share of the guard. A wait must give up before the test or hook does, or that dies as "timed
 * out" and says nothing of what it waited for. In concurrent tests the test read is the latest to
 * begin, whose time used differs from another's by how far apart they began.
 */
export function patience(test: Running | null = TestRunner.getCurrentTest() ?? null): number {
  if (test === null) return HANG_GUARD_MS * IN_A_HOOK;
  const limit = test.timeout ? Math.min(test.timeout, HANG_GUARD_MS) : HANG_GUARD_MS;
  const used = test.result?.startTime === undefined ? 0 : Date.now() - test.result.startTime;
  return Math.max(1, limit - used - Math.min(KEPT_MS, limit / 10));
}

/**
 * Runs `check` until it stops throwing, and gives back what it returned: a wait for a state, which
 * a busy machine only makes later. It gives up before the limit of the test or hook it runs in
 * (`patience`), with the last thing `check` threw.
 */
export function eventually<T>(check: () => T | Promise<T>, interval = 50): Promise<T> {
  return vi.waitFor(check, { timeout: patience(), interval });
}
