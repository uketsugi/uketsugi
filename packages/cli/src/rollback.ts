/** `ukt rollback`, and the verbs `upgrade` and `rollback` as the program has them. */
import { stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { minute } from "@uketsugi/contracts";
import {
  appliedMigrations,
  assertSnapshotReadable,
  restoreEmbeddedStore,
  SnapshotDamagedError,
} from "@uketsugi/store";
import { Option } from "commander";
import { readUpgrade, removeUpgrade, resolveHome, type Home, type UpgradeRecord } from "./home.ts";
import { embeddedHostOf } from "./host-store.ts";
import { isDir, migrationNumber, newestMigrationOf, versionIn } from "./release-folders.ts";
import { dirFlag, type Program } from "./program.ts";
import { CliFailure, confirmPlan, size, type Io, type Report } from "./report.ts";
import { pauseFor, servedDataDir, serviceState, type ServiceState } from "./service.ts";
import { snapshotTo, stamp } from "./store-verbs.ts";
import {
  installOf,
  meantHome,
  otherFolderServed,
  snapshotMadeSince,
  snapshotOf,
  swap,
  upgrade,
  type UpgradeOptions,
} from "./upgrade.ts";

export interface RollbackOptions {
  readonly dataDir?: string;
  readonly yes?: boolean;
  readonly json?: boolean;
}

/** The upgrade's record this rollback goes by, and the folder it was found in. */
interface Found {
  readonly record: UpgradeRecord;
  readonly folder: Home;
}

/**
 * The record of the upgrade of this install: the one in the folder meant, else the one in the
 * folder the service serves or the usual one if it is of this install's release before (an
 * install script run by itself, or an upgrade run for another folder, wrote it there). Also every
 * folder looked in, for the failure.
 */
async function recordFor(
  home: Home,
  state: ServiceState,
  env: NodeJS.ProcessEnv,
  previous: string,
) {
  const served = servedDataDir(state);
  const folders = [home, ...[served ?? undefined, undefined].map((dir) => usualOrNull(dir, env))]
    .filter((folder): folder is Home => folder !== null)
    .filter((folder, at, all) => all.findIndex((other) => other.dataDir === folder.dataDir) === at);
  let found: Found | null = null;
  for (const folder of folders) {
    const record = await readUpgrade(folder);
    const ofThisInstall =
      record !== null &&
      record.previous !== null &&
      (folder === home || resolve(record.previous) === resolve(previous));
    if (found === null && ofThisInstall) found = { record, folder };
  }
  return { found, looked: folders };
}

function usualOrNull(dir: string | undefined, env: NodeJS.ProcessEnv): Home | null {
  try {
    return resolveHome(dir, env);
  } catch {
    return null; // an account with no home directory has no usual folder
  }
}

/** What is known of the store in the folder meant against the release going back: from the folder itself. */
type Store =
  | { kind: "none" }
  | { kind: "unknown" }
  | { kind: "reads"; last: string }
  | { kind: "beyond"; names: string[] };

async function storeIn(home: Home, previous: string): Promise<Store> {
  const reads = await newestMigrationOf(previous);
  const applied = await appliedMigrations(home.dataDir).catch(() => undefined);
  if (applied === null) return { kind: "none" };
  if (applied === undefined || reads === null) return { kind: "unknown" };
  const names = applied.filter((name) => migrationNumber(name) > reads);
  return names.length > 0
    ? { kind: "beyond", names }
    : { kind: "reads", last: applied.at(-1) ?? "" };
}

/** Said where the store of the folder cannot be left as it is, and nothing was changed. */
function storeRefusal(home: Home, from: string, store: Store): CliFailure | null {
  if (store.kind === "none")
    return new CliFailure({
      what: `There is no store in ${home.dataDir}.`,
      meaning: `The upgrade is of this install, but the server that was upgraded keeps its store in another folder (a server run by hand on one), so there is nothing here to go back with. Nothing was changed.`,
      next: "Name the folder the server serves: ukt rollback --data-dir <folder>.",
    });
  if (store.kind === "beyond")
    return new CliFailure({
      what: `The store in ${home.dataDir} was changed after the upgrade, and no copy of it from before is there.`,
      meaning: `It has applied ${store.names.join(", ")}, which ${from} cannot read, and the folder's backups hold no copy made before it. Going back would leave ${from} on a store it cannot open. Nothing was changed.`,
      next: "If you have a copy of the store from before, put it back with `ukt restore <file>` and run this again; or run the newer release.",
    });
  return null;
}

/** What the plan says of the store in the folder meant, where no copy of it from before the upgrade is to go back to. */
function untouched(home: Home, from: string, store: Store): string {
  return store.kind === "reads"
    ? `The store in ${home.dataDir} is at ${store.last}, which ${from} reads, so the store is not touched.`
    : `Whether the store in ${home.dataDir} was changed since the upgrade could not be read now; it is not touched, and it is read again before anything is put back.`;
}

/** What follows for the folder named, after the service's folder has gone back: said in the refusal to go back for the folder named. */
async function followingLine(home: Home, record: UpgradeRecord, previous: string): Promise<string> {
  const copy = await snapshotMadeSince(home, new Date(record.at));
  if (copy !== null)
    return `Then put the store of ${home.dataDir} back from its own copy. The release you go back to cannot copy a store the newer one migrated, so keep the folder as it is somewhere first if you want what was stored in it since, then: ukt restore --discard-current --data-dir "${home.dataDir}" "${copy}"`;
  const store = await storeIn(home, previous);
  if (store.kind === "reads")
    return `${home.dataDir} needs nothing after that: ${record.from} reads its store as it is (at ${store.last}).`;
  if (store.kind === "none") return `There is no store in ${home.dataDir} to follow.`;
  if (store.kind === "beyond")
    return `The store in ${home.dataDir} was changed after the upgrade and no copy of it from before is there, so ${record.from} cannot read it: put back a copy you have with ukt restore --data-dir "${home.dataDir}" <file>, or keep that folder on the newer release.`;
  return `Whether ${record.from} reads the store in ${home.dataDir} could not be read now; check it with \`ukt doctor --data-dir "${home.dataDir}"\` after.`;
}

/** What a rollback goes back to: the record, where it was found, and the copy of the store in the folder meant that goes with it. */
async function whatToGoBackTo(
  home: Home,
  state: ServiceState,
  env: NodeJS.ProcessEnv,
  lib: string,
) {
  const previous = `${lib}.previous`;
  const { found: foundRecord, looked } = await recordFor(home, state, env, previous);
  // A rollback cut off after the release went back and before the record went: the record is all that is left of it.
  if (
    foundRecord !== null &&
    !(await isDir(previous)) &&
    (await versionIn(lib)) === foundRecord.record.from
  ) {
    await removeUpgrade(home);
    await removeUpgrade(foundRecord.folder);
    return { already: foundRecord.record.from };
  }
  if (!(await isDir(previous)) || foundRecord === null)
    throw new CliFailure({
      what: "There is no upgrade to go back from.",
      meaning: `${previous} is not there, or no upgrade of this install left a release behind (looked for the record in ${looked.map((folder) => folder.upgradeFile).join(", ")}). Nothing was changed.`,
      next: "To return to an earlier release, install it again with the install script; `ukt restore` puts back a snapshot. If the upgrade was for another folder, name it: ukt rollback --data-dir <folder>.",
    });
  const { record, folder } = foundRecord;
  const other = otherFolderServed(state, home, join(lib, "bin", "ukt"), env);
  if (other !== null)
    throw new CliFailure({
      what: `This release also runs your service, which serves ${other.dataDir}, so it is not put back from ${home.dataDir}.`,
      meaning: `Going back moves the release the service runs, and the service of ${other.dataDir} would run on files it was not stopped for. Nothing was changed. Only one folder goes back at a time.`,
      next: `Go back there: ukt rollback --data-dir "${other.dataDir}" (or ukt rollback with no folder). ${await followingLine(home, record, previous)}`,
    });
  // The store is the folder meant's own: a record that is another folder's says nothing of it, so its copy is not taken.
  // A server started by hand migrates at its first start after the upgrade, which `settle` did not see.
  const snapshot =
    folder === home
      ? await snapshotOf(home, record)
      : await snapshotMadeSince(home, new Date(record.at));
  const found = snapshot === null ? null : await stat(snapshot).catch(() => null);
  if (snapshot !== null && found === null)
    throw new CliFailure({
      what: `The copy of the store from before the upgrade, ${snapshot}, is gone.`,
      meaning: `Going back would leave ${record.from} on a store it may not read. Nothing was changed.`,
      next: "Put the file back, or restore another snapshot with `ukt restore <file>` and install the release you want.",
    });
  if (snapshot !== null)
    await assertSnapshotReadable(snapshot).catch((error: unknown) => {
      if (!(error instanceof SnapshotDamagedError)) throw error;
      throw new CliFailure({
        what: `The copy of the store from before the upgrade, ${snapshot}, is damaged.`,
        meaning: "It cannot be read whole. The store is as it was, and nothing was changed.",
        next: "Put a whole copy of the file back, or restore another snapshot with `ukt restore <file>`.",
      });
    });
  const store = snapshot === null ? await storeIn(home, previous) : null;
  const refused = store === null ? null : storeRefusal(home, record.from, store);
  if (refused !== null) throw refused;
  return { previous, record, folder, snapshot, found, store };
}

/** `ukt rollback`: the release before the last upgrade and, where it migrated the store, the store as it was before. */
export async function rollback(
  io: Io,
  options: RollbackOptions,
  env: NodeJS.ProcessEnv,
): Promise<Report> {
  const lib = installOf(env, "rollback");
  const state = await serviceState(io, env);
  const meant = meantHome(options.dataDir, state, env).dataDir;
  const { home } = await embeddedHostOf({ ...options, dataDir: meant }, env, "rollback");
  const going = await whatToGoBackTo(home, state, env, lib);
  if ("already" in going)
    return {
      data: { from: going.already, to: going.already, snapshot: null, kept: null },
      lines: [
        `This is ${going.already} already: an earlier rollback went back and did not finish removing its record, which is removed now. Nothing else was changed.`,
      ],
    };
  const { previous, record, folder, snapshot, found, store } = going;
  const pause = await pauseFor(io, env, home, "rollback");
  const kept = join(home.backupsDir, `before-rollback-${stamp(new Date())}.tgz`);
  await confirmPlan(
    io,
    [
      `This puts back ${record.from}, the release before the upgrade to ${record.to} on ${minute(record.at)}.`,
      ...(snapshot === null || found === null
        ? [untouched(home, record.from, store ?? { kind: "unknown" })]
        : [
            `The store goes back to ${snapshot} (${size(found.size)}, made ${minute(found.mtime)}, before the migration).`,
            `Everything stored after that is lost from the store, and kept in ${kept}.`,
            "People, their tokens and their choices go back to what they were then.",
          ]),
      ...(pause === null ? [] : [pause.line]),
    ],
    options,
  );
  const work = async (): Promise<void> => {
    if (snapshot === null && store?.kind === "unknown") {
      // The service is stopped now: the store can be read.
      const refusal = storeRefusal(home, record.from, await storeIn(home, previous));
      if (refusal !== null) throw refusal;
    }
    if (snapshot !== null) {
      await snapshotTo(home, kept);
      await restoreEmbeddedStore({
        dataDir: home.dataDir,
        file: snapshot,
        keepSchema: true,
      });
    }
    await swap(lib, previous);
    await removeUpgrade(home);
    if (folder !== home) await removeUpgrade(folder);
  };
  await (pause === null ? work() : pause.around(work));
  return {
    data: {
      from: record.to,
      to: record.from,
      snapshot,
      kept: snapshot === null ? null : kept,
    },
    lines: [
      `Back on ${record.from}.${snapshot === null ? "" : ` The store is as ${snapshot} had it; the store as it was is kept at ${kept}.`}`,
      pause === null
        ? `Start the server again with: ukt serve${dirFlag(options)}`
        : "The service is running again, on that release.",
    ],
  };
}

/** Adds `upgrade` and `rollback` to the program. */
export function upgradeVerbs({ io, env, verb, run }: Program): void {
  verb("upgrade", "fetch the newest release and put it in place, with a way back")
    .option(
      "--from <address>",
      "where the release is served, when it is not where this one was built to look",
    )
    .option(
      "--tarball <file or URL>",
      "install this release file instead of the one the script names; its SHA-256 is its .sha256 file beside it, or --sha256",
    )
    .option("--sha256 <hex>", "the SHA-256 the release file must have")
    .addOption(new Option("--settle <folder>").hideHelp())
    .action((options: UpgradeOptions) => run("upgrade", options, () => upgrade(io, options, env)));
  verb("rollback", "go back to the release before the last upgrade, and the store it had")
    .option("--yes", "do not ask before going back")
    .action((options: RollbackOptions) =>
      run("rollback", options, () => rollback(io, options, env)),
    );
}
