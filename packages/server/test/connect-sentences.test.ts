/**
 * The sentences of the Connect rows that say what was seen of a harness, held by their bytes in
 * `connect-sentences.json`: what a harness asks, refuses and prints, and on which version it was
 * run. Each was written from a session, so a change to one is a new observation and is made with
 * it; the snapshot is then changed on purpose (`vitest -u`) and its diff is what a reviewer reads.
 * The commands and the slots of a row are held by what they must be (`connect-info.test.ts`), and
 * may change freely.
 */
import { expect, test } from "vitest";
import { HARNESSES } from "../src/connect.ts";

test("what a row says was seen of its harness is, to the byte, what was written from the sessions", async () => {
  const seen = HARNESSES.map(
    ({ id, note, more, tokenNote, known, signIn, signInKnown, plugin }) => ({
      id,
      note,
      more,
      tokenNote,
      known,
      signIn,
      signInKnown,
      signedIn: plugin?.signedIn && {
        signIn: plugin.signedIn.signIn,
        replaces: plugin.signedIn.replaces,
        ifStuck: plugin.signedIn.ifStuck,
      },
    }),
  );
  await expect(`${JSON.stringify(seen, null, 2)}\n`).toMatchFileSnapshot(
    "./connect-sentences.json",
  );
});
