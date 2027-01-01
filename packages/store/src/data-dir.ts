/**
 * The data directory of an embedded store: what lies in it, and the lock that gives it one owner.
 * The engine does not guard its directory (two processes on one lose writes silently), so every
 * opener, the restore included, takes this lock first.
 *
 * The lock is `proper-lockfile`'s: a directory whose modification time its holder refreshes every
 * second. A holder that dies stops refreshing, and the lock is taken over once it is `staleMs` old.
 * A holder that finds its lock taken over throws from a timer, which ends the process: it must not
 * write beside the new owner.
 */
import * as nodeFs from "node:fs";
import { constants, existsSync, readFileSync } from "node:fs";
import {
  access,
  mkdir,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import lockfile from "proper-lockfile";
import writeFileAtomic from "write-file-atomic";

/** The engine's own directory, under the data directory. */
export const ENGINE_DIR = "pg";
/** The engine directory a restore has loaded and not yet swapped in. */
export const INCOMING_DIR = "pg.restoring";
/** The engine directory a restore has swapped out and not yet removed. */
export const OUTGOING_DIR = "pg.replaced";

/** Where snapshots are kept, under the data directory. */
export const BACKUPS_DIR = "backups";

/** The name of the snapshot kept before an upgrade: after the first migration the upgrade applied. */
export const upgradeSnapshotName = (migration: string): string => `before-${migration}.tgz`;
const UPGRADE_SNAPSHOT = /^before-\d{4}_\w+\.tgz$/;
/** Whether a file of the backups folder is one the store kept before an upgrade; the copies `ukt restore` and `ukt rollback` make of what they replace are not. */
export const isUpgradeSnapshot = (name: string): boolean => UPGRADE_SNAPSHOT.test(name);
/** How many of them are kept: the newest, by the order of their migrations. */
const UPGRADE_SNAPSHOTS_KEPT = 3;

/** A lock nobody has refreshed for this long belongs to a dead process. */
const LOCK_STALE_MS = 10_000;

/**
 * A lock whose note names this process's own pid was left by an earlier process with that pid: a
 * restarted container is process 1 again. The pid proves nothing either way (a second container
 * on the same volume can also be process 1, alive), so the heartbeat alone decides, and quickly:
 * a living holder refreshes every second, and three seconds without a refresh is a dead one.
 */
const OWN_PID_STALE_MS = 3000;

const REFRESH_EVERY_MS = 1000;
const RETRY_EVERY_MS = 200;

/**
 * How far ahead of the clock the lock's time can be. The lock library stamps the first lock a
 * process takes with the next whole second plus 5 ms, to learn how finely the file system keeps
 * time, and the stamp stays until the first refresh. A holder killed in its first second leaves
 * such a lock, which goes stale this much later than its stale time, so a taker waits this much
 * longer for it.
 */
const STAMP_AHEAD_MS = 1005;

/**
 * Thrown to an opener of a store another process holds: a data directory or a database has one
 * owner. The message says who holds it and what to do.
 */
export class StoreInUseError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "StoreInUseError";
  }
}

/**
 * Thrown when the engine cannot start on a data directory's files. The engine throws things that
 * are not errors (an `ErrnoError` is a plain object), so the cause is put in words here: that the
 * files cannot be read and written by this user, which is the common one, else what it said.
 */
export class StoreUnreadableError extends Error {
  /** Whether the files could not be read and written by this user. */
  readonly permission: boolean;
  constructor(directory: string, cause: unknown, permission: boolean) {
    const said =
      cause instanceof Error
        ? cause.message
        : typeof cause === "object" && cause !== null && "name" in cause
          ? `${String(cause.name)}${"errno" in cause ? ` ${String(cause.errno)}` : ""}`
          : String(cause);
    super(
      permission
        ? `The store in ${directory} cannot be read and written by this user.`
        : `The store in ${directory} could not be opened: ${said}.`,
      { cause },
    );
    this.name = "StoreUnreadableError";
    this.permission = permission;
  }
}

/** Whether this user may read, write and enter the directory; true where it is not there yet. */
export async function usable(directory: string): Promise<boolean> {
  const code = await access(directory, constants.R_OK | constants.W_OK | constants.X_OK).then(
    () => null,
    (error: NodeJS.ErrnoException) => error.code,
  );
  return code !== "EACCES" && code !== "EPERM";
}

/** Whether a data directory holds an embedded store: its engine's directory is there. */
export function holdsEmbeddedStore(dataDir: string): boolean {
  return existsSync(join(dataDir, ENGINE_DIR)) || existsSync(join(dataDir, OUTGOING_DIR));
}

/** The directories this process holds, by real path. */
const held = new Set<string>();

/** A process as a note names it: which one, and on which host. */
export interface Owner {
  readonly pid: number;
  readonly host: string;
  /** Names the run of the process, which a machine's changing host name does not change. */
  readonly run?: string | undefined;
}

/** This run of this process, written in the lock's note: what tells a note of ours from another's when the host name has changed. */
const RUN = randomUUID();

function isLocked(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ELOCKED";
}

/** The process that last took the lock, as it wrote itself down; null when there is no note or it is unreadable. */
function noteIn(dataDir: string): Owner | null {
  try {
    const note = JSON.parse(readFileSync(join(dataDir, "lock.owner"), "utf8")) as Partial<Owner>;
    return typeof note.pid === "number" && typeof note.host === "string"
      ? { pid: note.pid, host: note.host, run: typeof note.run === "string" ? note.run : undefined }
      : null;
  } catch {
    return null;
  }
}

/** The same, as the lock's callers ask for it. */
export async function lockOwner(dataDir: string): Promise<Owner | null> {
  return noteIn(dataDir);
}

/** Whether a note names a run other than this one; a lock with no note is still given back. */
function notOurs(note: Owner | null): boolean {
  return note !== null && note.run !== RUN;
}

function isThisPid(owner: Owner | null): boolean {
  return owner !== null && owner.host === hostname() && owner.pid === process.pid;
}

/**
 * Whether the process a note names runs on this machine: true or false, or null where there is no
 * note, or it names a process of another host, which this machine cannot see. This process
 * counts as running; a caller that must not count itself says so.
 */
export function processRuns(note: Partial<Owner> | null): boolean | null {
  if (note?.pid === undefined || note.host !== hostname()) return null;
  try {
    process.kill(note.pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists and belongs to someone else.
    return error instanceof Error && "code" in error && error.code === "EPERM";
  }
}

/** Whether the owner is another process this machine can see running. Another host's is not. */
function isRunningHere(owner: Owner | null): boolean {
  return owner?.pid !== process.pid && processRuns(owner) === true;
}

/**
 * The refusal of an opener. `owner` is named only where it is known to be the one that holds the
 * lock: the lock's note says who took it last, and that is not who holds it once another has won.
 */
function refusal(dataDir: string, owner: Owner | null, cause: unknown): StoreInUseError {
  const where = owner?.host === hostname() ? "this machine" : (owner?.host ?? "");
  const who = owner === null ? "" : ` (process ${owner.pid} on ${where})`;
  return new StoreInUseError(
    `The data directory ${dataDir} is in use by another uketsugi process${who}. ` +
      `Stop that process, or give this one its own directory with --data-dir or UKT_DATA_DIR.`,
    { cause },
  );
}

/**
 * Makes a lock the library will take over, where its time lies ahead of the clock (a clock set
 * back since a server was killed leaves one, and the library takes a lock over only when it is old
 * by the clock). The lock is watched for `waitMs` by this process's own timer; if its time has not
 * changed, it is set to a time long past, and the library decides who takes it, as it does for any
 * stale lock. A lock that is renewed, or gone, is left to the library. Call only where the lock's
 * owner is not running here.
 */
async function ageLockFromTheFuture(lockPath: string, waitMs: number): Promise<void> {
  const ahead = async (): Promise<number | null> => {
    const mtime = await stat(lockPath).then(
      (stats) => stats.mtimeMs,
      () => null,
    );
    return mtime !== null && mtime > Date.now() + STAMP_AHEAD_MS ? mtime : null;
  };
  const seen = await ahead();
  if (seen === null) return;
  const began = performance.now();
  while (performance.now() - began < waitMs) {
    await sleep(RETRY_EVERY_MS);
    if ((await ahead()) !== seen) return;
  }
  // Only a lock still as it was seen: another taker may have taken it since, and is not to be aged.
  if ((await ahead()) !== seen) return;
  const past = new Date(Date.now() - waitMs - 1000);
  await utimes(lockPath, past, past).catch(() => undefined);
}

/**
 * Takes the data directory for this process and returns the function that gives it back. A second
 * taker is refused at once while this process holds the directory or its owner is seen running on
 * this machine. Otherwise the lock's heartbeat decides: the taker waits for it to go stale, so a
 * lock left by a killed process is recovered without anyone removing a file.
 */
export async function lockDataDir(
  dataDir: string,
  staleMs: number = LOCK_STALE_MS,
  onWait: (seconds: number) => void = () => undefined,
): Promise<() => Promise<void>> {
  await mkdir(dataDir, { recursive: true });
  const key = await realpath(dataDir);
  let giving = false;
  // Until this process has written its own note, a note there is a dead process's, and the lock is ours to give back.
  let noted = false;
  // The library removes the lock directory when it gives the lock back, whoever holds it by then.
  // A holder that was stalled past the stale time and gives its lock back late would remove the
  // lock of the process that took the directory in the meantime: not ours any more, it stays.
  const fs = {
    ...nodeFs,
    rmdir: (path: nodeFs.PathLike, done: (error: NodeJS.ErrnoException | null) => void) =>
      giving && noted && notOurs(noteIn(dataDir)) ? done(null) : nodeFs.rmdir(path, done),
  };
  const options = {
    fs,
    lockfilePath: join(dataDir, "lock"),
    stale: staleMs,
    update: REFRESH_EVERY_MS,
    onCompromised: (error: Error) => {
      // What the library saw says what happened: a lock directory that is gone was removed, and one
      // that was not refreshed in time may have been taken, which is all that is known of it.
      const what = error.message.includes("ENOENT")
        ? `its lock on ${dataDir} was removed`
        : `it could not refresh its lock on ${dataDir} in time, so another process may have taken the directory`;
      throw new Error(
        `uketsugi stops: ${what}. This process stops so that two never write to one store. Start it again. If this happens twice, look for a second server on ${dataDir} (a ukt serve running on it), and for a machine that stalls the server, such as a laptop asleep or a full disk.`,
        { cause: error },
      );
    },
  };
  let release: () => Promise<void>;
  try {
    release = await lockfile.lock(dataDir, options);
  } catch (error) {
    const owner = await lockOwner(dataDir);
    if (!isLocked(error) || held.has(key) || isRunningHere(owner))
      throw refusal(dataDir, owner, error);
    const stale = isThisPid(owner) ? Math.min(staleMs, OWN_PID_STALE_MS) : staleMs;
    onWait(Math.ceil((stale + STAMP_AHEAD_MS) / 1000));
    await ageLockFromTheFuture(options.lockfilePath, stale);
    const retries = Math.ceil((stale + STAMP_AHEAD_MS) / RETRY_EVERY_MS) + 2;
    const patient = { retries, factor: 1, minTimeout: RETRY_EVERY_MS, maxTimeout: RETRY_EVERY_MS };
    const waiting = lockfile.lock(dataDir, { ...options, stale, retries: patient });
    release = await waiting.catch((again: unknown) => {
      // Another process took the directory while this one waited: it is not the one the note names.
      throw refusal(dataDir, null, again);
    });
  }
  held.add(key);
  const giveBack = async (): Promise<void> => {
    held.delete(key);
    giving = true;
    await release();
  };
  const note = JSON.stringify({ pid: process.pid, host: hostname(), run: RUN });
  await writeFile(join(dataDir, "lock.owner"), note).catch(async (error: unknown) => {
    await giveBack();
    throw error;
  });
  noted = true;
  return giveBack;
}

/**
 * Puts the engine directory right after a restore that was cut short. The restore swaps by two
 * renames; cut between them, the store that was being replaced is the one that is whole, and it
 * goes back. Leftovers of a finished or an unfinished restore are removed. Call with the lock held.
 */
export async function settleRestore(dataDir: string): Promise<void> {
  const [engine, outgoing] = [join(dataDir, ENGINE_DIR), join(dataDir, OUTGOING_DIR)];
  if (!existsSync(engine) && existsSync(outgoing)) await rename(outgoing, engine);
  await rm(outgoing, { recursive: true, force: true });
  await rm(join(dataDir, INCOMING_DIR), { recursive: true, force: true });
}

/**
 * Writes a snapshot so that its file is whole or absent: a temporary name, synced, then renamed.
 * A snapshot holds every person's text, so wherever it is written it is its owner's alone to read.
 */
export async function writeSnapshot(file: string, snapshot: Blob): Promise<number> {
  await mkdir(dirname(file), { recursive: true });
  const bytes = Buffer.from(await snapshot.arrayBuffer());
  await writeFileAtomic(file, bytes, { mode: 0o600 });
  return bytes.byteLength;
}

/**
 * Keeps the store as it was before it took `migration`, beside the snapshots of earlier upgrades,
 * of which only the newest stay.
 */
export async function keepUpgradeSnapshot(
  dataDir: string,
  migration: string,
  snapshot: Blob,
): Promise<void> {
  const backups = join(dataDir, BACKUPS_DIR);
  await writeSnapshot(join(backups, upgradeSnapshotName(migration)), snapshot);
  const kept = (await readdir(backups)).filter(isUpgradeSnapshot).sort();
  for (const name of kept.slice(0, -UPGRADE_SNAPSHOTS_KEPT)) await rm(join(backups, name));
}
