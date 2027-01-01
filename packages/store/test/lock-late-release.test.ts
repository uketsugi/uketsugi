/**
 * A holder whose thread was blocked so long that its lock went stale (its thread blocked in a long close, a
 * machine under load) loses the directory to a taker, as designed. When it comes back and gives its
 * lock back, that must not remove the lock the taker now holds: the taker would then be told that
 * another process took the directory, by a lock that nobody took.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, expect, test } from "vitest";
import { lockDataDir } from "../src/data-dir.ts";

const root = await mkdtemp(join(tmpdir(), "uketsugi-late-release-"));
afterAll(() => rm(root, { recursive: true, force: true }));

test("a frozen holder that gives its lock back after a taker took it leaves the taker's lock where it is", async () => {
  const dir = join(root, "data");
  const holder = spawn(
    process.execPath,
    [
      "--conditions",
      "@uketsugi/source",
      "--experimental-strip-types",
      join(import.meta.dirname, "lock-holder.ts"),
      dir,
    ],
    { stdio: ["pipe", "pipe", "inherit"] },
  );
  const said = (word: string) =>
    new Promise<void>((found, failed) => {
      holder.stdout.on("data", (chunk: Buffer) => chunk.toString().includes(word) && found());
      holder.once("exit", (code) => failed(new Error(`the holder ended (${code}) before ${word}`)));
    });
  await said("held");
  const released = said("released");
  holder.stdin.write("freeze\n");
  await sleep(3200);

  const giveBack = await lockDataDir(dir, 2000);
  await released;

  expect(existsSync(join(dir, "lock"))).toBe(true);
  await sleep(1500);
  expect(existsSync(join(dir, "lock"))).toBe(true);
  await giveBack();
});

test("a server whose machine changed its host name while it ran gives its lock back all the same", async () => {
  const dir = join(root, "renamed");
  const release = await lockDataDir(dir);
  const note = JSON.parse(await readFile(join(dir, "lock.owner"), "utf8")) as object;
  await writeFile(join(dir, "lock.owner"), JSON.stringify({ ...note, host: "a-new-network" }));

  await release();

  expect(existsSync(join(dir, "lock"))).toBe(false);
});

test("a server that cannot write its note after a kill gives its lock back, not leaves it for the stale wait", async () => {
  const dir = join(root, "unwritable");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "lock.owner"), JSON.stringify({ pid: 1, host: "gone", run: "dead" }));
  await chmod(join(dir, "lock.owner"), 0o444);

  await expect(lockDataDir(dir)).rejects.toThrow();

  expect(existsSync(join(dir, "lock"))).toBe(false);
});
