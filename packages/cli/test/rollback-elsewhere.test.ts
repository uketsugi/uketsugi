/**
 * A rollback is about the release that is installed and the store in the folder meant. The record
 * may stand in another folder (an install script run by itself, an upgrade for another folder);
 * what was done to the store is read from the folder itself.
 */
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, rm, truncate, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openEmbeddedStore } from "@uketsugi/store";
import { describe, expect, test, vi } from "vitest";
import { readUpgrade, resolveHome, writeUpgrade } from "../src/home.ts";
import { rollback } from "../src/rollback.ts";
import { upgrade } from "../src/upgrade.ts";
import { backup } from "../src/store-verbs.ts";
import { installed, planned } from "./installed.ts";
import { account } from "./machine.ts";
import { tempDir } from "./support.ts";

const { usual } = vi.hoisted(() => ({ usual: `/tmp/ukt-usual-${process.pid}` }));
vi.mock("xdg-basedir", () => ({ xdgData: usual, xdgConfig: usual }));

const UPGRADED = "2026-12-30T10:00:00.000Z";

/**
 * A release at `lib` with the one before it at `lib.previous`, which reads migrations up to
 * `reads` (none: its files do not say), and an account whose folder holds a store, as an upgrade of
 * the usual folder left it: the record is in the usual folder, which holds no store.
 */
async function upgradedElsewhere(reads: number | null) {
  const { dataDir, env: made, io } = await account();
  const lib = join(await tempDir(), "uketsugi");
  await mkdir(join(lib, "bin"), { recursive: true });
  const previous = `${lib}.previous`;
  await mkdir(join(previous, "bin"), { recursive: true });
  await writeFile(join(previous, "VERSION"), "uketsugi 0.4.0\n");
  if (reads !== null) {
    const dir = join(
      previous,
      "app/node_modules/.pnpm/@uketsugi+store@x/node_modules/@uketsugi/store/dist/migrations",
    );
    await mkdir(dir, { recursive: true });
    for (let n = 1; n <= reads; n++)
      await writeFile(join(dir, `${String(n).padStart(4, "0")}_m.js`), "");
  }
  const env = { ...made, UKT_LAUNCHER: join(lib, "bin", "ukt") };
  const there = resolveHome(undefined, env);
  await mkdir(there.dataDir, { recursive: true });
  await writeUpgrade(there, { from: "0.4.0", to: "0.5.1", at: UPGRADED, previous, snapshot: null });
  const store = await openEmbeddedStore({ dataDir });
  await store.close();
  return { dataDir, env, io, lib, previous, there };
}

describe("going back for a folder whose record stands in the usual one", () => {
  test("goes by the folder's own copy of before the migration, not by what the other record says of the store", async () => {
    const { dataDir, env, io } = await upgradedElsewhere(null);
    const copy = join(resolveHome(dataDir, env).backupsDir, "before-0011_deferrable_keys.tgz");
    await copyFile(String((await backup({ dataDir }, env)).data["file"]), copy);
    const said = await planned(io, dataDir, env);

    expect(said).toContain(`The store goes back to ${copy} (`);
    expect(said).not.toContain("is not touched");
  });

  test("changes nothing and says so where the store in the folder was migrated past what the release going back reads and no copy is found", async () => {
    const { dataDir, env, io, lib } = await upgradedElsewhere(3);

    const failure = JSON.stringify(
      await rollback(io(), { dataDir, yes: true }, env).catch((e: unknown) => e),
    );

    expect(failure).toContain(
      `The store in ${resolveHome(dataDir, env).dataDir} was changed after the upgrade`,
    );
    expect(failure).toContain("0004_");
    expect(await readFile(join(lib, "bin", "ukt"), "utf8").catch(() => "")).toBe("");
    expect(await readFile(join(`${lib}.previous`, "VERSION"), "utf8")).toBe("uketsugi 0.4.0\n");
  });

  test("says the store is not touched, with the folder's name, only where it reads it as the release going back can", async () => {
    const { dataDir, env, io } = await upgradedElsewhere(99);
    const said = await planned(io, dataDir, env);

    expect(said).toContain(`The store in ${resolveHome(dataDir, env).dataDir} is at `);
    expect(said).toContain("so the store is not touched.");
  });

  test("does not say it of a store it cannot read the release going back by, and says what it does not know", async () => {
    const { dataDir, env, io } = await upgradedElsewhere(null);
    const said = await planned(io, dataDir, env);

    expect(said).toContain("could not be read now");
  });

  test("with no folder named goes to the usual one, which has no store: nothing is broken and it says what to name", async () => {
    const { env, io, lib } = await upgradedElsewhere(99);
    const failure = JSON.stringify(
      await rollback(io(), { yes: true }, env).catch((e: unknown) => e),
    );

    expect(failure).toContain("There is no store in ");
    expect(failure).toContain("ukt rollback --data-dir <folder>");
    expect(await readFile(join(`${lib}.previous`, "VERSION"), "utf8")).toBe("uketsugi 0.4.0\n");
  });
});

describe("what a rollback ends with where no service runs", () => {
  test("is the command that starts the server on the folder it was given", async () => {
    const { dataDir, env, io } = await upgradedElsewhere(99);

    const report = await rollback(io(), { dataDir, yes: true }, env);

    expect(report.lines.at(-1)).toBe(
      `Start the server again with: ukt serve --data-dir ${dataDir}`,
    );
  });
});

describe("a rollback that is not whole or not for the folder the service serves", () => {
  test("never takes the copy another folder's record names for the store in the folder meant", async () => {
    const { dataDir, env, io, there } = await upgradedElsewhere(99);
    const theirs = join(await tempDir(), "other-folders-copy.tgz");
    await writeFile(theirs, "x");
    await writeUpgrade(there, { ...(await readUpgrade(there))!, snapshot: theirs });

    const said = await planned(io, dataDir, env);

    expect(said).not.toContain(theirs);
    expect(said).toContain("so the store is not touched.");
  });

  test("a copy that is cut short is one refusal that names it, leaves the store and the release as they were and leaves no pg.restoring", async () => {
    const { dataDir, env, io, lib } = await upgradedElsewhere(99);
    const copy = join(resolveHome(dataDir, env).backupsDir, "before-0011_deferrable_keys.tgz");
    await copyFile(String((await backup({ dataDir }, env)).data["file"]), copy);
    await truncate(copy, 1000);

    const failure = await rollback(io(), { dataDir, yes: true }, env).catch((e: unknown) => e);

    const said = JSON.stringify(failure);
    expect(said).toContain(`${copy}, is damaged`);
    expect(said).toContain("The store is as it was, and nothing was changed");
    expect(said).not.toContain("Z_BUF_ERROR");
    expect(existsSync(join(dataDir, "pg.restoring"))).toBe(false);
    expect(await readFile(join(`${lib}.previous`, "VERSION"), "utf8")).toBe("uketsugi 0.4.0\n");
  });

  test("a rollback cut off after the release went back is finished by running it again: the record goes, nothing else", async () => {
    const { dataDir, env, io, lib, previous, there } = await upgradedElsewhere(99);
    await rm(join(lib, "bin"), { recursive: true });
    await rm(lib, { recursive: true });
    await rm(previous, { recursive: true });
    await mkdir(join(lib, "bin"), { recursive: true });
    await writeFile(join(lib, "VERSION"), "uketsugi 0.4.0\n");

    const report = await rollback(io(), { dataDir, yes: true }, env);

    expect(report.lines.join(" ")).toContain("This is 0.4.0 already");
    expect(await readUpgrade(there)).toBeNull();
  });

  test("for a folder other than the one the service serves it changes nothing, says where going back is done and how the folder follows", async () => {
    const { lib, dataDir, env, io } = await installed();
    const other = join(await tempDir(), "other");
    const home = resolveHome(other, env);
    const store = await openEmbeddedStore({ dataDir: other });
    await store.close();
    await writeUpgrade(home, {
      from: "0.2.0",
      to: "0.3.0",
      at: UPGRADED,
      previous: `${lib}.previous`,
      snapshot: null,
    });
    const copy = join(home.backupsDir, "before-0003_digest_failure.tgz");
    await mkdir(home.backupsDir, { recursive: true });
    await writeFile(copy, "x");

    const failure = JSON.stringify(
      await rollback(io(), { dataDir: other, yes: true }, env).catch((e: unknown) => e),
    );

    expect(failure).toContain(`serves ${dataDir}`);
    expect(failure).toContain(`ukt rollback --data-dir \\"${dataDir}\\"`);
    expect(failure).toContain(
      `ukt restore --discard-current --data-dir \\"${other}\\" \\"${copy}\\"`,
    );
    expect(await readFile(join(lib, "VERSION"), "utf8")).toContain("0.3.0");
    expect(existsSync(`${lib}.previous`)).toBe(true);
  });
});

describe("an upgrade for a folder the service does not serve", () => {
  test("says which folder the restart moved, keeps the record in both", async () => {
    const { lib, dataDir, env, io } = await installed();
    const other = join(await tempDir(), "other");

    const report = await upgrade(io(), { settle: lib, dataDir: other }, env);

    const said = report.lines.join("\n");
    expect(said).toContain(`serves ${dataDir}, not ${other}`);
    expect(said).toContain(`ukt rollback --data-dir ${dataDir}`);
    expect((await readUpgrade(resolveHome(other, env)))?.to).toBe(
      (await readUpgrade(resolveHome(dataDir, env)))?.to,
    );
  });
});
