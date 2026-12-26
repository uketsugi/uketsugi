import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { lockDataDir } from "../src/data-dir.ts";

const root = await mkdtemp(join(tmpdir(), "uketsugi-lock-"));
afterAll(() => rm(root, { recursive: true, force: true }));

describe("a lock left by a process that had this process's pid, as a restarted container finds", () => {
  /** A held lock whose note names this pid and whose last refresh was `ageMs` ago. */
  async function leave(dataDir: string, ageMs: number): Promise<string> {
    const lock = join(dataDir, "lock");
    await mkdir(lock, { recursive: true });
    const note = JSON.stringify({ pid: process.pid, host: hostname() });
    await writeFile(join(dataDir, "lock.owner"), note);
    const refreshed = new Date(Date.now() - ageMs);
    await utimes(lock, refreshed, refreshed);
    return lock;
  }

  test("is taken over once its holder has missed its refreshes, long before the stale time", async () => {
    const dataDir = join(root, "restarted");
    await leave(dataDir, 2500);
    const release = await lockDataDir(dataDir);
    await release();
  });

  test("is taken over though its time is ahead of the clock, as a holder killed in its first second leaves it", async () => {
    const dataDir = join(root, "killed-early");
    await leave(dataDir, -1000);
    const release = await lockDataDir(dataDir, 2000);
    await release();
  });

  test("is refused while a holder keeps refreshing it", async () => {
    const dataDir = join(root, "shared");
    const lock = await leave(dataDir, 0);
    const refresh = setInterval(() => void utimes(lock, new Date(), new Date()), 200);
    await expect(lockDataDir(dataDir, 2000)).rejects.toThrow(/in use by another uketsugi process/);
    clearInterval(refresh);
  });
});

describe("a lock a killed server left with its time ahead of the clock", () => {
  /** A held lock, as the process `pid` on this machine wrote it, whose time is `aheadMs` ahead. */
  async function leftAhead(dataDir: string, pid: number, aheadMs: number): Promise<string> {
    const lock = join(dataDir, "lock");
    await mkdir(lock, { recursive: true });
    await writeFile(join(dataDir, "lock.owner"), JSON.stringify({ pid, host: hostname() }));
    const time = new Date(Date.now() + aheadMs);
    await utimes(lock, time, time);
    return lock;
  }

  /** A process number nobody has: a child that has ended. */
  async function deadPid(): Promise<number> {
    const child = spawn(process.execPath, ["-e", ""]);
    await new Promise((ended) => child.on("exit", ended));
    return child.pid ?? 0;
  }

  test("is taken over once it is seen not to be renewed, without waiting for the clock to catch up, and the start says it waits", async () => {
    const dataDir = join(root, "clock-back");
    await leftAhead(dataDir, await deadPid(), 3_600_000);
    const told: number[] = [];
    const began = Date.now();
    const release = await lockDataDir(dataDir, 2000, (seconds) => told.push(seconds));
    await release();
    expect(Date.now() - began).toBeLessThan(7000);
    expect(told).toEqual([4]);
  });

  test("is left alone while the process that took it runs, as it always was", async () => {
    const dataDir = join(root, "clock-back-alive");
    await leftAhead(dataDir, process.ppid, 3_600_000);
    await expect(lockDataDir(dataDir, 2000)).rejects.toThrow(
      /in use by another uketsugi process \(process \d+ on this machine\)\. Stop that process/,
    );
  });

  test("is left alone while something renews it", async () => {
    const dataDir = join(root, "clock-back-renewed");
    const lock = await leftAhead(dataDir, await deadPid(), 3_600_000);
    const renew = setInterval(
      () => void utimes(lock, new Date(Date.now() + 3_600_000), new Date(Date.now() + 3_600_000)),
      200,
    );
    try {
      await expect(lockDataDir(dataDir, 2000)).rejects.toThrow(
        /in use by another uketsugi process/,
      );
    } finally {
      clearInterval(renew);
    }
  });
});
