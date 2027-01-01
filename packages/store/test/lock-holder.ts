/**
 * A process that holds a data directory's lock: the other side of lock-late-release.test.ts. Told
 * `freeze`, it blocks its thread for a while, as a long synchronous close does, and gives the lock
 * back as soon as the thread is free, before any timer has run.
 */
import { createInterface } from "node:readline";
import { lockDataDir } from "../src/data-dir.ts";

const give = await lockDataDir(process.argv[2] ?? "", 2000);
console.log("held");
for await (const line of createInterface({ input: process.stdin })) {
  if (line === "freeze") {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 4500);
    await give();
    console.log("released");
    break;
  }
}
process.exit(0);
