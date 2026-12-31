/**
 * The server as a service of its person's own: one of their service manager's (systemd on Linux,
 * launchd on macOS), that runs `ukt serve` on one data directory, starts it when they
 * log in and starts it again if it fails. `ukt setup` writes and starts it, `ukt uninstall` takes
 * it away, and the verbs that need the store to themselves stop it for their work. The file holds
 * no secret and one setting, the data directory: everything else `ukt serve` reads there
 * (`Settings`), so no upgrade rewrites it. What differs between the managers is in `systemd.ts` and
 * `launchd.ts`; this is what is the same.
 */
import { minute } from "@uketsugi/contracts";
import { mkdir, readFile, rm, rmdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import writeFileAtomic from "write-file-atomic";
import { readLines, readRecord, readStartFailure, type Home } from "./home.ts";
import { launchd } from "./launchd.ts";
import { dirFlag } from "./program.ts";
import { CliFailure, describe, type Io } from "./report.ts";
import { servingNow, whoAnswers } from "./server-client.ts";
import type { How, Lines, Reached, ServiceManager } from "./service-manager.ts";
import { systemd } from "./systemd.ts";

/** The manager of the system `ukt` runs on. */
export const managerOf = (io: Io): ServiceManager => (io.platform === "darwin" ? launchd : systemd);

/** How many of the server's last lines a person is shown. */
const LAST_LINES = 8;

/** How long a server the manager has just started may take to answer. */
const ANSWERS_WITHIN_MS = 30_000;

/**
 * The command this `ukt` was started by, which is what the service runs: the release's own
 * launcher, which tells of itself (`deploy/ukt`) and stays where it is from one release to the
 * next; run from source, this Node with this file.
 */
export function ownCommand(env: NodeJS.ProcessEnv): readonly string[] {
  const launcher = env["UKT_LAUNCHER"];
  if (launcher !== undefined && launcher !== "") return [launcher];
  return [process.execPath, ...process.execArgv, ...process.argv.slice(1, 2)];
}

/** How the service stands for this account: no manager to run one, or what the manager says of the service. */
export type ServiceState =
  | {
      readonly manager: false;
      readonly via: ServiceManager;
      readonly why: string;
      /** Where the file is; null where this account has no home. */
      readonly file: string | null;
      /** The file as it is on disk, which a shell that cannot reach the manager can still read; null where there is none. */
      readonly text: string | null;
    }
  | ({
      readonly manager: true;
      readonly via: ServiceManager;
      readonly file: string;
      /** The file as it is on disk; null where there is none. */
      readonly text: string | null;
    } & Reached);

type Managed = Extract<ServiceState, { manager: true }>;

/** Asks the manager how the service stands. It changes nothing. */
export async function serviceState(io: Io, env: NodeJS.ProcessEnv): Promise<ServiceState> {
  const via = managerOf(io);
  const file = via.fileOf(env);
  if (file === null)
    return { manager: false, via, why: "this account has no home directory", file, text: null };
  const text = await readFile(file, "utf8").catch(() => null);
  const probe = await via.probe(io, env);
  if (!probe.reach) return { manager: false, via, why: probe.why, file, text };
  return { ...probe, manager: true, via, file, text };
}

/** The commands a person types to run the service, and what brings it back from where it stands. */
export function linesOf(state: ServiceState, home: Home): Lines {
  return state.via.commands(
    {
      file: state.file,
      loaded: state.manager && state.loaded,
      standing: state.manager ? state.standing : "",
    },
    home,
  );
}

/** Whether the file is there and serves this data directory. */
export function serves(state: ServiceState, home: Home): boolean {
  return state.text !== null && state.via.dataDirOf(state.text) === home.dataDir;
}

/**
 * The data directory the file serves, read back from its command line. A service names it in full,
 * so this is the one the service holds, whatever the shell asking has set; null where it names none.
 */
export function servedDataDir(state: ServiceState): string | null {
  return state.text === null ? null : state.via.dataDirOf(state.text);
}

/** Whether the service runs this launcher: the one an install's release has, which stays where it is from one release to the next. */
export function runsLauncher(state: ServiceState, launcher: string): boolean {
  return state.text !== null && state.via.runs(state.text, launcher);
}

/**
 * What starts the server of this data directory, or starts it again where it has taken up
 * something new: its service's line where it has one, else the verb.
 */
export function commandFor(state: ServiceState, home: Home, how: How): string {
  if (!serves(state, home)) return how === "start" ? "ukt serve" : "restart `ukt serve`";
  const lines = linesOf(state, home);
  return how === "start" ? lines.startNow : lines.restartNow;
}

/**
 * What brings a server that is down back: what `startCommand` says, except for a service that
 * will not start as it stands. One set-up turned off, or the manager gave up on, is put right
 * first: the service finding and the server finding both say so, in these words.
 */
export function startFix(service: ServiceState, home: Home): string {
  const start = commandFor(service, home, "start");
  if (!service.manager || !serves(service, home) || service.running) return start;
  if (!service.enabled) return "put right what the service's lines say, then run `ukt setup`";
  const lines = linesOf(service, home);
  return service.failing && lines.startNow !== lines.start
    ? `${start}, once what the service's lines say is put right`
    : start;
}

/**
 * Waits for the server of a data directory to answer and prove it is that one: something else on
 * its port does not pass for it. False when it has not within the time a start may take, or the
 * manager says it is no longer running.
 */
async function answers(io: Io, env: NodeJS.ProcessEnv, home: Home): Promise<boolean> {
  const until = Date.now() + ANSWERS_WITHIN_MS;
  for (;;) {
    const record = await readRecord(home);
    if (record !== null && (await whoAnswers(home, record.url)) === "own") return true;
    // A server that has exited does not answer later: the manager no longer has it running. One
    // the manager has loaded and not yet started is on its way up, and gets the time a start may take.
    const state = await serviceState(io, env);
    if (Date.now() > until || (state.manager && !state.running && !state.starting)) return false;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/**
 * Why the service's server did not come up, as a person is shown it after a start that failed:
 * the reason the last start failed, which `ukt serve` keeps in the data directory, and the last
 * lines the server printed. Where neither holds anything it says so and names what to run instead.
 */
export async function lastWords(io: Io, env: NodeJS.ProcessEnv, home: Home): Promise<string> {
  const failure = await readStartFailure(home);
  const via = managerOf(io);
  const said = (await via.lastLines(io, env, home)).slice(-LAST_LINES).join("\n");
  const parts = [
    ...(failure === null
      ? []
      : [`The last start failed (${minute(failure.at)}):\n${failure.text}`]),
    ...(said === "" ? [] : [`Its last lines:\n${said}`]),
  ];
  if (parts.length > 0) return `\n${parts.join("\n")}`;
  return `\n${via.noLines(home)} Run \`ukt serve${dirFlag(home)}\` in a terminal: it prints why.`;
}

/** Starts the service and waits for its server. What went wrong, or null when the server answers and has proven itself. */
export async function start(
  io: Io,
  env: NodeJS.ProcessEnv,
  home: Home,
  how: How,
): Promise<string | null> {
  const failed = await managerOf(io).begin(io, env, home, how);
  if (failed !== null) return failed;
  if (await answers(io, env, home)) return null;
  const log = linesOf(await serviceState(io, env), home).log;
  return `the service was started, but its server does not answer. \`${log}\` shows why.${await lastWords(io, env, home)}`;
}

/**
 * Writes the file where it differs, has the manager read it and enable it, and starts the server
 * on it, or starts it again so that it runs what is now set up. What went wrong, or null. A service
 * whose server does not come up is stopped and turned off again: left on, the manager would start
 * it every few seconds for good.
 */
export async function installService(
  io: Io,
  env: NodeJS.ProcessEnv,
  home: Home,
  state: Managed,
): Promise<string | null> {
  const text = state.via.render(ownCommand(env), home);
  if (state.text !== text) {
    await rememberMade(home, await mkdir(dirname(state.file), { recursive: true }), state);
    await writeFileAtomic(state.file, text, { mode: 0o644 });
  }
  const failed = (await state.via.load(io, env)) ?? (await start(io, env, home, "restart"));
  if (failed !== null) await state.via.abandon(io, env, state.file);
  return failed;
}

/** Where set-up notes the folders it had to make for the file, so that uninstall removes those and no others. */
const madeFile = (home: Home): string => join(home.dataDir, "made-folders");

/** Notes the folders `mkdir` made, from the first it made down to the file's own; it made none where it returns nothing. */
async function rememberMade(home: Home, first: string | undefined, state: Managed): Promise<void> {
  if (first === undefined) return;
  const made: string[] = [];
  for (let dir = dirname(state.file); dir.length >= first.length; dir = dirname(dir))
    made.push(dir);
  await mkdir(home.dataDir, { recursive: true, mode: 0o700 });
  await writeFileAtomic(madeFile(home), `${[...made, ...(await madeBefore(home))].join("\n")}\n`);
}

/** The folders set-up noted, deepest first. */
const madeBefore = (home: Home): Promise<string[]> => readLines(madeFile(home));

/** Stops the service, takes it out of the manager and deletes its file. What went wrong, or null. */
export async function removeService(
  state: Managed,
  io: Io,
  env: NodeJS.ProcessEnv,
  home: Home,
): Promise<string | null> {
  const failed = await state.via.unload(io, env);
  if (failed !== null) return failed;
  await rm(state.file, { force: true });
  // What the manager made, and the folders set-up made for the file, once nothing else of the person's is in them.
  for (const dir of [...state.via.leftovers(state.file), ...(await madeBefore(home))])
    await rmdir(dir).catch(() => undefined);
  await rm(madeFile(home), { force: true });
  return state.via.forget(io, env);
}

/** A server stopped for a verb's work: the line that says so in the verb's plan, and the work done around it. */
export interface Pause {
  readonly line: string;
  /** Stops the service, does the work, and starts the service again whether the work succeeded or not. */
  around<T>(work: () => Promise<T>): Promise<T>;
}

/**
 * For a verb that needs the store to itself: null when no server holds it. A server that runs as
 * the service is stopped for the work and started again afterwards. One a person started by hand
 * is theirs to stop, and the verb is refused: the store's own lock would refuse it too, and this
 * says so before the verb asks anything.
 */
export async function pauseFor(
  io: Io,
  env: NodeJS.ProcessEnv,
  home: Home,
  verb: string,
): Promise<Pause | null> {
  const running = await servingNow(home);
  const state = await serviceState(io, env);
  // A service that is starting or that the manager keeps starting again is no server yet and holds
  // the store the moment it is: it is stopped for the work and started afterwards all the same.
  const restarting = state.manager && serves(state, home) && state.failing;
  if (running === null && !restarting) return null;
  const lines = linesOf(state, home);
  const alone = `Only one process may hold the store, so \`ukt ${verb}\` did nothing.`;
  const what =
    running === null
      ? `The server of your service (${state.via.name}) is not up and the manager keeps starting it.`
      : `The server is running on this data directory (at ${running.url}).`;
  // The service is there and this shell cannot reach its manager: nothing here could start it again.
  if (!state.manager && serves(state, home))
    throw new CliFailure({
      what,
      meaning: `It runs as your service (${state.via.name}), and ${state.why}. ${alone}`,
      next: `Run \`ukt ${verb}\` from a shell of your own login, where \`${lines.stop}\` works.`,
    });
  if (!(state.manager && serves(state, home) && (state.running || restarting)))
    throw new CliFailure({
      what,
      meaning: alone,
      next: `Stop \`ukt serve\`, run \`ukt ${verb}\` again, then start the server.`,
    });
  return {
    line: `The server runs as your service (${state.via.name}): it is stopped for this and started again afterwards.`,
    async around(work) {
      const stuck = await state.via.halt(io, env);
      if (stuck !== null)
        throw new CliFailure({
          what: `The service could not be stopped: ${stuck}.`,
          meaning: alone,
          next: `Stop it with \`${lines.stop}\`, then run \`ukt ${verb}\` again.`,
        });
      const done = await work().catch(async (error: unknown) => {
        const down = await start(io, env, home, "start");
        if (down === null) throw error;
        // The work's own failure is the first thing to say; that the server is not back is as much to know.
        const failure =
          error instanceof CliFailure
            ? error.failure
            : {
                what: describe(error),
                meaning: alone,
                next: "Run it again once that is put right.",
              };
        throw new CliFailure(
          {
            what: failure.what,
            meaning: `${failure.meaning} The service could not be started again either: ${down}. No agent reaches its memory until the server runs.`,
            next: `${failure.next} Start the service with \`${lines.start}\`; \`${lines.log}\` shows what it printed.`,
          },
          error instanceof CliFailure ? error.data : undefined,
        );
      });
      const down = await start(io, env, home, "start");
      if (down === null) return done;
      throw new CliFailure({
        what: `\`ukt ${verb}\` did its work, but the server is not back: ${down}.`,
        meaning: "No agent reaches its memory until the server runs again.",
        next: `Start it with \`${lines.start}\`. \`${lines.log}\` shows what it printed.`,
      });
    },
  };
}

/** What a person is told where the manager stops their service when they log out; null where it does not. */
export const atLogout = (io: Io, env: NodeJS.ProcessEnv) => managerOf(io).atLogout(io, env);
