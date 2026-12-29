/**
 * What a service manager is to `ukt`: the one shape behind which systemd (Linux) and launchd (macOS)
 * run the server as a service of its person's own. Each manager says its commands and its words as
 * data, how to read its file back and how it stands, and how to start, stop and take away the
 * service. `service.ts` does what is the same for both, `systemd.ts` and `launchd.ts` are the two.
 */
import type { Home } from "./home.ts";
import type { Io } from "./report.ts";

/** How the service stands, as the manager says it. */
export interface Reached {
  /** Whether it starts when its person logs in. */
  readonly enabled: boolean;
  /** Whether the manager has the service in what it runs, which a stopped one may not. */
  readonly loaded: boolean;
  /** Whether the manager has the server running now. */
  readonly running: boolean;
  /** Whether the manager has the service and has not yet started its server, nor seen it end badly: it is on its way up, not down. */
  readonly starting: boolean;
  /** Whether the manager keeps starting the server and it keeps failing, or has stopped trying. */
  readonly failing: boolean;
  /** The manager's own words for how it stands, such as `failed` or `loaded, last run ended with status 1`. */
  readonly standing: string;
}

/** Whether the server is started, or started again where it is running. */
export type How = "start" | "restart";

/** What the manager says of the service, from where this shell stands: how it stands, or why this shell cannot reach the manager. */
export type Probe =
  ({ readonly reach: true } & Reached) | { readonly reach: false; readonly why: string };

/** What the line a person is given depends on. */
export interface Standing {
  readonly file: string | null;
  readonly loaded: boolean;
  readonly standing: string;
}

/** The commands a person types to run the service, and what they type to bring it back from where it stands. */
export interface Lines {
  readonly stop: string;
  readonly start: string;
  readonly restart: string;
  readonly log: string;
  /** What starts the server from where it stands: the start, after what the manager needs cleared first. */
  readonly startNow: string;
  /** The same for starting it again. */
  readonly restartNow: string;
}

export interface ServiceManager {
  /** The service's name in words a person reads: its own name for the thing it runs. */
  readonly name: string;
  /** What this manager calls what it holds, as in the plan's "The agent:" before the text of its file. */
  readonly noun: string;
  /** What a service that starts at login and runs is said to be: "enabled and running". */
  readonly onAndRunning: string;
  /** What a person is told to do to a service that is there and not running: "enable it and start it again". */
  readonly turnOn: string;
  /** What uninstall does to it: "stopped and disabled". */
  readonly removal: string;
  /** How long the manager lets the server take to stop, in seconds: the file says it, and `ukt` waits for a stop that long. */
  readonly stopSeconds: number;
  /** The words only this manager uses, which no sentence for a machine of the other kind may hold. */
  readonly words: readonly string[];

  /** Where the person's own file for it is; null without a home. */
  fileOf(env: NodeJS.ProcessEnv): string | null;
  /** The file: `command serve` on one data directory. */
  render(command: readonly string[], home: Home): string;
  /** The data directory a file serves, read back; null where it names none. */
  dataDirOf(text: string): string | null;
  /** Whether the file runs this launcher. */
  runs(text: string, launcher: string): boolean;
  /** What the plan says before the file is first written. */
  writePlan(file: string): string;

  commands(standing: Standing, home: Home): Lines;
  probe(io: Io, env: NodeJS.ProcessEnv): Promise<Probe>;
  /** Has the manager read the file and turn the service on for login. What went wrong, or null. */
  load(io: Io, env: NodeJS.ProcessEnv): Promise<string | null>;
  /** Starts the server or starts it again, and returns when the manager has done it. What went wrong, or null. */
  begin(io: Io, env: NodeJS.ProcessEnv, home: Home, how: How): Promise<string | null>;
  /** Stops the server and returns when it is stopped. What went wrong, or null. */
  halt(io: Io, env: NodeJS.ProcessEnv): Promise<string | null>;
  /** Stops it and takes it out of what starts at login, ahead of its file being deleted. */
  unload(io: Io, env: NodeJS.ProcessEnv): Promise<string | null>;
  /** The folders the manager leaves beside the file once it is deleted, to remove if empty. */
  leftovers(file: string): readonly string[];
  /** Tells the manager the file is gone. What went wrong, or null. */
  forget(io: Io, env: NodeJS.ProcessEnv): Promise<string | null>;
  /** Undoes a start that did not come up: the service is left neither running nor started at login. */
  abandon(io: Io, env: NodeJS.ProcessEnv, file: string): Promise<void>;
  /** The last lines the server printed, as far as the account can read them. */
  lastLines(io: Io, env: NodeJS.ProcessEnv, home: Home): Promise<readonly string[]>;
  /** What is said where `lastLines` is empty, before the advice to run the server by hand. */
  noLines(home: Home): string;
  /** What a person is told where the manager stops the service when they log out; empty where it does not. */
  atLogout(
    io: Io,
    env: NodeJS.ProcessEnv,
  ): Promise<{ short: string; long: readonly string[] } | null>;
}
