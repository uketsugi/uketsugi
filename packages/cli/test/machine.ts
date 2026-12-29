/**
 * A machine for the tests of set-up: a systemd user manager, as far as `ukt` runs it. It answers
 * the commands `ukt` gives the way the real manager answered in a container (systemd 249), keeps
 * what it was told, and records every command line, so a test can say what ran. Nothing of the
 * real machine is reached.
 */
import { readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as createNetServer, type AddressInfo } from "node:net";
import { join } from "node:path";
import { connectInfo, hostProof } from "@uketsugi/server";
import { afterEach } from "vitest";
import { describe, type Io, type Ran } from "../src/report.ts";
import { serve } from "../src/serve.ts";
import type { SetupOptions } from "../src/setup-parts.ts";
import { LaunchdMachine } from "./launchd-machine.ts";
import { fakeIo, tempDir, type FakeIoOptions } from "./support.ts";

/** How long `ukt` waits for a program that it was not told to wait longer for. */
const RUN_WITHIN_MS = 120_000;

/** The job counts a server with nothing to do reports. */
const NO_JOBS = {
  waiting: 0,
  dead: 0,
  deadRecent: 0,
  deadEmbeds: 0,
  readingsWaiting: 0,
  readingsGivenUp: 0,
  lastReadingFailure: null,
};

const ok = (stdout = ""): Ran => ({ code: 0, stdout, stderr: "" });
const failed = (stderr: string): Ran => ({ code: 1, stdout: "", stderr });

export interface MachineOptions {
  /** The home directory of the account the test's verbs run as: its `HOME`. */
  home: string;
  /** Whether a systemd user manager answers `systemctl`, which is there and cannot connect where none does. Left out, the machine has no systemd. */
  manager?: boolean;
  /** What logind says of lingering; left out, there is no `loginctl`. */
  linger?: "yes" | "no";
}

export class Machine {
  /** Every command line that was run, as a person would type it. */
  readonly ran: string[] = [];
  enabled = false;
  running = false;
  /** Whether the manager has given up on the unit after repeated failures. */
  gaveUp = false;
  /** A `systemctl` verb that fails, for a test of a failure. */
  failing: string | null = null;
  /** What the manager does to start the unit's server, handed the unit, and to stop it: a test's own server. */
  onStart: ((unit: string) => Promise<void>) | undefined;
  onStop: (() => Promise<void>) | undefined;
  /** What the account does before any start of the server, which a test's own `onStart` does not replace: it gives up the port the account held. */
  beforeStart: (() => Promise<void>) | undefined;
  /** Why the last start of the unit's server failed, in a sentence; undefined where none did. */
  startError: string | undefined;
  /** How long a stop of the unit takes, in milliseconds; null where it is instant. */
  stopTakes: number | null = null;
  /** How long each command that ran was waited for, as `ukt` said: left out where it said nothing. */
  readonly waits: { line: string; within: number | undefined }[] = [];
  private readonly options: MachineOptions;
  /** Whether the manager answers: false once `cutOff`, which is what a shell that is not its person's own meets. */
  private reachable: boolean | undefined;

  constructor(options: MachineOptions) {
    this.options = options;
    this.reachable = options.manager;
  }

  /** The server stops, as it does when its person or the manager stops it. */
  async stopServer(): Promise<void> {
    await this.onStop?.();
    this.running = false;
  }

  /** The manager has the server failing again and again. */
  keepFailing(): void {
    this.gaveUp = true;
  }

  /** The shell the verbs run in can no longer reach the manager. */
  cutOff(): void {
    this.reachable = false;
  }

  /** The file that is the service, whatever the manager calls it. */
  get serviceFile(): string {
    return this.unitFile;
  }

  /** Where `ukt` writes the unit for the account of this home. */
  get unitFile(): string {
    return join(this.options.home, ".config", "systemd", "user", "uketsugi.service");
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
    return this.ran.filter((line) => !/ show |show-user|^journalctl /.test(line));
  }

  readonly run: Io["run"] = async (program, args, { within }) => {
    const line = [program, ...args].join(" ");
    this.ran.push(line);
    this.waits.push({ line, within });
    if (program === "systemctl")
      return this.reachable === undefined ? null : this.systemctl(args.slice(1), within);
    if (program === "loginctl")
      return this.options.linger === undefined ? null : ok(`${this.options.linger}\n`);
    return null;
  };

  private async systemctl(
    [verb = "", ...rest]: readonly string[],
    within = RUN_WITHIN_MS,
  ): Promise<Ran> {
    if (this.reachable !== true) return failed("Failed to connect to bus: No medium found");
    const unit = await readFile(this.unitFile, "utf8").catch(() => null);
    if (verb === "show") return ok(this.shown(unit !== null));
    if (verb === "daemon-reload") return ok();
    if (unit === null) return failed("Unit uketsugi.service not found.");
    if (this.failing === verb) return failed("Job for uketsugi.service failed.");
    const stopping = this.running && (rest.includes("--now") || ["stop", "restart"].includes(verb));
    await this.obey(verb, rest.includes("--now"), unit);
    // A command that is not waited for as long as the stop takes is ended, and counts as failed; the
    // manager goes on with the stop all the same.
    if (stopping && this.stopTakes !== null && within < this.stopTakes)
      return failed("the command was ended before the manager had stopped the unit");
    return ok();
  }

  /** Stops, enables, disables and starts the unit as the verb says. */
  private async obey(verb: string, now: boolean, unit: string): Promise<void> {
    if (this.running && (now || verb === "stop" || verb === "restart")) {
      await this.onStop?.();
      this.running = false;
    }
    if (verb === "enable" || verb === "disable") this.enabled = verb === "enable";
    if (verb === "start" || verb === "restart") {
      // A server that fails to start exits at once: the manager has it not running.
      await this.beforeStart?.();
      this.running =
        (await this.onStart?.(unit).then(
          () => true,
          (error: unknown) => {
            this.startError = describe(error);
            return false;
          },
        )) ?? true;
    }
  }

  private shown(installed: boolean): string {
    const [active, sub] = this.running
      ? ["active", "running"]
      : this.gaveUp
        ? ["failed", "failed"]
        : ["inactive", "dead"];
    const file = installed ? (this.enabled ? "enabled" : "disabled") : "";
    return `ActiveState=${active}\nSubState=${sub}\nUnitFileState=${file}\n`;
  }
}

/**
 * A port for a server that is started later, held until then: a port that was only free when it
 * was picked can be taken by anything on the machine before the server binds it. What holds it
 * takes a connection and drops it, which is as good as no server to whoever asks, and `release`
 * gives it up when the server is about to bind it.
 */
async function reservedPort(): Promise<{ port: number; release: () => Promise<void> }> {
  const holder = createNetServer((socket) => socket.destroy());
  await new Promise<void>((resolve) => holder.listen(0, "127.0.0.1", resolve));
  const { port } = holder.address() as AddressInfo;
  let held = true;
  return {
    port,
    async release() {
      if (!held) return;
      held = false;
      await new Promise((resolve) => holder.close(resolve));
    },
  };
}

const servers: { close(): Promise<void> }[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((serving) => serving.close().catch(() => undefined)));
});

/**
 * What set-up needs of a running server, without the store behind it: something at the data
 * directory's address that proves it holds the host's secret, describes what a harness sends,
 * and lists its tools. It leaves the record a server leaves. A test of what the real server
 * does starts the real one (`real`).
 */
async function standIn(dataDir: string, port: number): Promise<{ close(): Promise<void> }> {
  const url = `http://127.0.0.1:${port}`;
  const listener = createServer((request, response) => {
    const asked = new URL(request.url ?? "/", url);
    void readFile(join(dataDir, "host.key"), "utf8").then((key) => {
      const challenge = asked.searchParams.get("challenge") ?? "";
      const answer =
        asked.pathname === "/api/host-proof"
          ? { proof: hostProof(key.trim(), challenge) }
          : asked.pathname === "/api/capabilities"
            ? {
                edition: "personal",
                contract_version: "1",
                tools: [{ name: "search_facts" }],
                features: { vector: false },
                degraded: [],
              }
            : asked.pathname === "/api/projects"
              ? { projects: [] }
              : asked.pathname === "/healthz"
                ? { jobs: NO_JOBS }
                : asked.pathname === "/api/connect"
                  ? connectInfo(url, null, false)
                  : { jsonrpc: "2.0", id: 1, result: { tools: [{ name: "search_facts" }] } };
      response.setHeader("content-type", "application/json").end(JSON.stringify(answer));
    });
  });
  await new Promise<void>((resolve) => listener.listen(port, "127.0.0.1", resolve));
  await writeFile(join(dataDir, "server.json"), JSON.stringify({ url }));
  return {
    async close() {
      await rm(join(dataDir, "server.json"), { force: true });
      listener.closeAllConnections();
      await new Promise((resolve) => listener.close(resolve));
    },
  };
}

/**
 * A person's account on a machine of the test's own: a home, a data directory in it, a free port,
 * and what the machine has. What its manager starts, or the person "by hand" (`byHand`), is a
 * server that proves it is that data directory's: a stand-in for it, or with `real` the server
 * itself, in this process.
 */
export function account(has: Omit<MachineOptions, "home"> & { real?: boolean } = {}) {
  return accountOn((home) => new Machine({ home, ...has }), "linux", has.real === true);
}

/** The same account on a Mac, whose service manager is launchd. */
export function macAccount(has: { real?: boolean; folder?: string } = {}) {
  return accountOn((home) => new LaunchdMachine({ home }), "darwin", has.real === true, has.folder);
}

async function accountOn<M extends Machine | LaunchdMachine>(
  made: (home: string) => M,
  platform: NodeJS.Platform,
  real: boolean,
  folder = "data",
) {
  const home = await tempDir();
  const dataDir = join(home, folder);
  const machine = made(home);
  const { port, release } = await reservedPort();
  let serving: { close(): Promise<void> } | undefined;
  const start = async (): Promise<void> => {
    serving = real
      ? await serve(fakeIo(), { dataDir, host: "127.0.0.1", port: String(port) }, {})
      : await standIn(dataDir, port);
    servers.push(serving);
  };
  machine.beforeStart = release;
  machine.onStart = start;
  machine.onStop = async () => {
    await serving?.close();
    serving = undefined;
  };
  return {
    home,
    dataDir,
    machine,
    origin: `http://127.0.0.1:${port}`,
    env: { HOME: home, UKT_LAUNCHER: "/opt/uketsugi/bin/ukt" } as NodeJS.ProcessEnv,
    io: (options: FakeIoOptions = {}) => fakeIo({ run: machine.run, platform, ...options }),
    /** What set-up is told: this data directory, this port, no model. */
    options: {
      dataDir,
      model: false,
      host: "127.0.0.1",
      port: String(port),
    } satisfies SetupOptions,
    /** Starts the server as a person does who runs `ukt serve` themselves. */
    byHand: async () => {
      await release();
      await start();
    },
    /** Gives up the port, for a test that puts a listener of its own there. */
    free: release,
  };
}
