/**
 * A Mac for the tests of set-up: launchd as far as `ukt` asks it things, with a `launchctl` that
 * answers the way the manual says and keeps what it was told. It is as strict as launchd is where
 * `ukt` must not rely on luck: a label that is disabled cannot be loaded, a load into a folder
 * whose log cannot be opened fails, and a load soon after a `bootout` that has not finished is
 * refused (error 5). Every command line is recorded. Nothing of the real machine is reached.
 */
import { readFile, stat } from "node:fs/promises";
import { userInfo } from "node:os";
import { dirname, join } from "node:path";
import { describe, type Io, type Ran } from "../src/report.ts";

const LABEL = "io.github.uketsugi";
const UID = userInfo().uid;

const ok = (stdout = ""): Ran => ({ code: 0, stdout, stderr: "" });
const failed = (stderr: string, code = 1): Ran => ({ code, stdout: "", stderr });

/** How long a `bootout` leaves the label listed after it has returned, in milliseconds. */
const LEAVES_AFTER_MS = 20;

export interface LaunchdOptions {
  /** The home directory of the account the test's verbs run as: its `HOME`. */
  home: string;
}

export class LaunchdMachine {
  /** Every command line that was run, as a person would type it. */
  readonly ran: string[] = [];
  /** How long each command that ran was waited for, as `ukt` said. */
  readonly waits: { line: string; within: number | undefined }[] = [];
  /** Whether the label is enabled: a disabled one cannot be loaded. */
  enabled = true;
  /** Whether launchd lists the label: loaded, with or without a process. */
  loaded = false;
  /** Whether the server is running; a loaded label without it is waiting to be started again. */
  running = false;
  /** How the last run of the server ended. */
  lastExit = 0;
  /** A `launchctl` verb that fails, for a test of a failure. */
  failing: string | null = null;
  /** What launchd does to start the server, handed the file, and to stop it: a test's own server. */
  onStart: ((file: string) => Promise<void>) | undefined;
  onStop: (() => Promise<void>) | undefined;
  /** What the account does before any start of the server: it gives up the port the account held. */
  beforeStart: (() => Promise<void>) | undefined;
  /** Why the last start of the server failed, in a sentence; undefined where none did. */
  startError: string | undefined;
  /** How long a `bootout` leaves the label listed, in milliseconds. */
  leavesAfter = LEAVES_AFTER_MS;
  /** How long launchd takes, after a `bootstrap`, to spawn the server: the label is listed with no process until then. */
  spawnsAfter = 0;
  private leavingUntil = 0;
  private spawning: { plist: string; at: number } | null = null;
  private reachable = true;
  private readonly home: string;

  constructor(options: LaunchdOptions) {
    this.home = options.home;
  }

  /** Where `ukt` writes the agent's file for the account of this home. */
  get serviceFile(): string {
    return join(this.home, "Library", "LaunchAgents", `${LABEL}.plist`);
  }

  /** What to say of a server that is not running: why its start failed, or that set-up never asked for one. */
  whyDown(setUpSaid: readonly string[]): string {
    return (
      this.startError ??
      `the manager was never asked to start the server. Set-up said: ${setUpSaid.join(" | ")}`
    );
  }

  /** The command lines that changed something: everything but the questions `ukt` asks first. */
  get changes(): string[] {
    return this.ran.filter((line) => !/^launchctl (list|managername)$/.test(line));
  }

  /** The server stops cleanly, and launchd no longer has the label. */
  async stopServer(): Promise<void> {
    await this.onStop?.();
    this.running = false;
    this.loaded = false;
  }

  /** The label is loaded and its server keeps failing: launchd starts it again, and it ends with a failure. */
  keepFailing(): void {
    this.loaded = true;
    this.running = false;
    this.lastExit = 1;
  }

  /** The shell the verbs run in is outside the desktop session. */
  cutOff(): void {
    this.reachable = false;
  }

  readonly run: Io["run"] = async (program, args, { within }) => {
    const line = [program, ...args].join(" ");
    this.ran.push(line);
    this.waits.push({ line, within });
    if (program !== "launchctl") return null;
    return this.launchctl(args);
  };

  private async launchctl([verb = "", ...rest]: readonly string[]): Promise<Ran> {
    await this.settle();
    if (verb === "managername") return ok(this.reachable ? "Aqua\n" : "Background\n");
    if (verb === "list")
      return ok(
        `PID\tStatus\tLabel\n-\t0\tcom.apple.Finder\n${
          this.loaded ? `${this.running ? 4242 : "-"}\t${this.lastExit}\t${LABEL}\n` : ""
        }`,
      );
    if (this.failing === verb) return failed(`${verb} failed`);
    if (verb === "enable") {
      this.enabled = true;
      return ok();
    }
    if (verb === "bootout") return this.bootout(rest[0] ?? "");
    if (verb === "bootstrap") return this.bootstrap(rest[0] ?? "", rest[1] ?? "");
    return failed(`launchctl: unknown subcommand ${verb}`, 64);
  }

  /** What is true once the time a `bootout` takes has passed. */
  private async settle(): Promise<void> {
    if (this.spawning !== null && Date.now() >= this.spawning.at) {
      const { plist } = this.spawning;
      this.spawning = null;
      await this.spawn(plist);
    }
    if (this.leavingUntil !== 0 && Date.now() >= this.leavingUntil) {
      this.leavingUntil = 0;
      this.loaded = false;
    }
  }

  private async bootout(target: string): Promise<Ran> {
    if (target !== `gui/${UID}/${LABEL}`) return failed("Boot-out failed: 3: No such process", 3);
    if (!this.loaded) return failed("Boot-out failed: 3: No such process", 3);
    // The server is told to stop at once, and launchd lists the label a while longer.
    await this.onStop?.();
    this.spawning = null;
    this.running = false;
    this.lastExit = 0;
    this.leavingUntil = Date.now() + this.leavesAfter;
    return ok();
  }

  private async bootstrap(domain: string, file: string): Promise<Ran> {
    if (domain !== `gui/${UID}`)
      return failed("Bootstrap failed: 125: Domain does not support specified action", 125);
    const plist = await readFile(file, "utf8").catch(() => null);
    if (plist === null) return failed("Bootstrap failed: 2: No such file or directory", 2);
    if (!this.enabled) return failed("Bootstrap failed: 119: Service is disabled", 119);
    // A label that is still going away, or that is there, cannot be loaded.
    if (this.loaded) return failed("Bootstrap failed: 5: Input/output error", 5);
    // launchd opens the log before it starts the server, and fails the job where it cannot.
    const log = /<key>StandardOutPath<\/key>\s*<string>([^<]*)<\/string>/.exec(plist)?.[1];
    const folder =
      log === undefined
        ? null
        : dirname(log.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&"));
    if (folder !== null && !(await isFolder(folder)))
      return failed("Bootstrap failed: 5: Input/output error", 5);
    this.loaded = true;
    this.lastExit = 0;
    if (this.spawnsAfter > 0) {
      this.spawning = { plist, at: Date.now() + this.spawnsAfter };
      return ok();
    }
    await this.spawn(plist);
    return ok();
  }

  /** launchd starts the server of the file. */
  private async spawn(plist: string): Promise<void> {
    await this.beforeStart?.();
    const started = await this.onStart?.(plist).then(
      () => true,
      (error: unknown) => {
        this.startError = describe(error);
        return false;
      },
    );
    this.running = started ?? true;
    this.lastExit = this.running ? 0 : 1;
  }
}

async function isFolder(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null))?.isDirectory() === true;
}
