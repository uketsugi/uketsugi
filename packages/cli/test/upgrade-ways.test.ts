/** The two steps of the way back that lose data or break an install when they go wrong. */
import { mkdir, readFile, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isUpgradeSnapshot, upgradeSnapshotName } from "@uketsugi/store";
import { describe, expect, test } from "vitest";
import { resolveHome, type UpgradeRecord } from "../src/home.ts";
import { snapshotOf, swap } from "../src/upgrade.ts";
import { tempDir } from "./support.ts";

const SECOND = 1000;

describe("the copy of the store a rollback goes back to", () => {
  /** A home whose backups folder holds the named files, each made at the given time. */
  async function homeWith(made: Record<string, Date>) {
    const home = resolveHome(join(await tempDir(), "data"), {});
    await mkdir(home.backupsDir, { recursive: true });
    for (const [name, at] of Object.entries(made)) {
      await writeFile(join(home.backupsDir, name), "x");
      await utimes(join(home.backupsDir, name), at, at);
    }
    return home;
  }
  const upgraded = new Date("2026-11-26T10:00:00.000Z");
  const record = (at: Date): UpgradeRecord => ({
    from: "0.2.0",
    to: "0.3.0",
    at: at.toISOString(),
    previous: "/somewhere/previous",
    snapshot: null,
  });

  test("is the one made since the upgrade, not an older upgrade's, and none where only an older one exists", async () => {
    const older = new Date(upgraded.getTime() - 60 * SECOND);
    const newer = new Date(upgraded.getTime() + 5 * SECOND);
    const both = await homeWith({
      [upgradeSnapshotName("0002_older")]: older,
      [upgradeSnapshotName("0003_newer")]: newer,
    });
    const onlyOlder = await homeWith({ [upgradeSnapshotName("0002_older")]: older });

    expect(await snapshotOf(both, record(upgraded))).toBe(
      join(both.backupsDir, upgradeSnapshotName("0003_newer")),
    );
    expect(await snapshotOf(onlyOlder, record(upgraded))).toBeNull();
  });
});

describe("the name of a copy the store keeps before an upgrade", () => {
  test("is the one rollback looks for, and not the name of a copy a restore or a rollback keeps of what it replaces", () => {
    expect(isUpgradeSnapshot(upgradeSnapshotName("0003_digest_failure"))).toBe(true);
    expect(isUpgradeSnapshot("before-restore-20261113T152233Z.tgz")).toBe(false);
    expect(isUpgradeSnapshot("before-rollback-20261113T152233Z.tgz")).toBe(false);
  });
});

describe("putting a release back in place", () => {
  test("leaves the release in place whole where the one to put there cannot be moved", async () => {
    const base = await tempDir();
    const lib = join(base, "uketsugi");
    await mkdir(join(lib, "bin"), { recursive: true });
    await writeFile(join(lib, "VERSION"), "uketsugi 0.3.0\n");

    await expect(swap(lib, join(base, "uketsugi.previous"))).rejects.toThrow();

    expect(await readFile(join(lib, "VERSION"), "utf8")).toBe("uketsugi 0.3.0\n");
  });
});
