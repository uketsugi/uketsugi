/**
 * How long a wait inside a test, and a test or hook itself, may last before it counts as a hang:
 * five minutes. A guard decides nothing: a test passes when the state it waits for is there, and a
 * busy machine only makes that later. `vitest.config.ts` sets it as the time limit of every test
 * and hook, and the web tests wait that long for a page that is still at work (`web/test/patience.ts`):
 * a page that is not at work has nothing coming, and its query ends sooner, naming what it looked for.
 */
export const HANG_GUARD_MS = 300_000;
