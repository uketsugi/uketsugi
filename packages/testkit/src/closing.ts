import { afterEach } from "vitest";

/**
 * The list of what a test file opened and must close, which is closed after each test, the last
 * opened first: `closing.push(() => server.close())`. Call it once, at the top of the file.
 */
export function closedAfterEach(): (() => Promise<void>)[] {
  const closing: (() => Promise<void>)[] = [];
  afterEach(async () => {
    for (const close of closing.splice(0).reverse()) await close();
  });
  return closing;
}
