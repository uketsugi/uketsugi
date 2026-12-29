/**
 * The server as a unit of its person's own systemd user manager (Linux): `ukt serve` on one data
 * directory, started when they log in and started again if it stops. The unit holds no secret and
 * one setting, the data directory: everything else `ukt serve` reads there (`Settings`), so no
 * upgrade rewrites it. Every word and command of systemd that a person is shown is in this file.
 */
import { userInfo } from "node:os";
import { dirname, join } from "node:path";
import { lastLine, type Io } from "./report.ts";
import type { Lines, Probe, ServiceManager, Standing } from "./service-manager.ts";

const NAME = "uketsugi";
const UNIT = `${NAME}.service`;

/**
 * How long the manager lets the server take to stop, in seconds: the unit says it, and `ukt` waits
 * for a stop that long, and a little more for the manager to report what came of it.
 */
const STOP_SECONDS = 600;
const STOP_WITHIN_MS = (STOP_SECONDS + 30) * 1000;
/** The verbs of `systemctl` that stop the server, and so may take as long as a stop does. */
const STOPPING = new Set(["stop", "restart", "disable"]);

/** What clears a unit the manager stopped starting after repeated failures. */
const RESET_FAILED = `systemctl --user reset-failed ${NAME}`;

/** A word of a unit's command line as systemd reads it back: quoted where it would be split, with `%` and `$` kept literal. */
function unitWord(text: string): string {
  const literal = text
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("%", "%%")
    .replaceAll("$", () => "$$");
  return /[\s"'\\;]/.test(text) ? `"${literal}"` : literal;
}

/** Runs `systemctl --user` commands in turn. The first that fails, in words for a person; null when all ran. */
async function systemctl(
  io: Io,
  env: NodeJS.ProcessEnv,
  ...commands: (readonly string[])[]
): Promise<string | null> {
  for (const args of commands) {
    const within = args.some((arg) => STOPPING.has(arg)) ? STOP_WITHIN_MS : undefined;
    const ran = await io.run("systemctl", ["--user", ...args], { env, within });
    if (ran === null || ran.code !== 0)
      return `\`systemctl --user ${args.join(" ")}\` failed${ran === null ? "" : `: ${lastLine(ran)}`}`;
  }
  return null;
}

export const systemd: ServiceManager = {
  name: UNIT,
  noun: "unit",
  onAndRunning: "enabled and running",
  turnOn: "enable it and start it again",
  removal: "stopped and disabled",
  stopSeconds: STOP_SECONDS,
  words: [
    "systemctl",
    "journalctl",
    "loginctl",
    "reset-failed",
    "enable-linger",
    "systemd",
    "uketsugi.service",
    "unit",
    "journal",
  ],

  /** Where a person's own units are kept, as systemd works it out from their environment. */
  fileOf(env) {
    const [config, home] = [env["XDG_CONFIG_HOME"], env["HOME"]];
    if (config !== undefined && config !== "") return join(config, "systemd", "user", UNIT);
    return home === undefined || home === ""
      ? null
      : join(home, ".config", "systemd", "user", UNIT);
  },

  /**
   * The unit: `command serve` on one data directory, named in full because a service does not have
   * its person's shell and would work the default out differently where the shell sets
   * `XDG_DATA_HOME`. A server that ends in a failure is started again, up to five times in five
   * minutes; one that is stopped stays so.
   */
  render(command, home) {
    return [
      "# Written by `ukt setup`, which writes it again where it differs. `ukt uninstall` removes it.",
      "[Unit]",
      "Description=uketsugi, memory and task handoff for AI coding agents",
      "Documentation=https://github.com/uketsugi/uketsugi",
      // A server that fails five times in a row stops being started, so that a port or a store that
      // is gone does not have the manager start it every few seconds for good.
      "StartLimitIntervalSec=300",
      "StartLimitBurst=5",
      "",
      "[Service]",
      `ExecStart=${[...command, "serve"].map(unitWord).join(" ")} --data-dir ${unitWord(home.dataDir)}`,
      "Restart=on-failure",
      "RestartSec=5",
      // `ukt serve` ends once its store is closed, a run of syncs that took 187 s on a disk under
      // other writes. The manager's default of 90 s would kill it mid-close, and the next start
      // would then recover a store that was cut off. Ten minutes still ends a server that hangs.
      // This covers `systemctl --user stop`, `restart` and an upgrade, and `ukt` waits as long for
      // those (`systemctl`). It does not cover the machine's shutdown or the last logout, where the
      // user manager itself is stopped after its own 120 s (`user@.service`) whatever this unit says.
      `TimeoutStopSec=${STOP_SECONDS}`,
      "",
      "[Install]",
      "WantedBy=default.target",
      "",
    ].join("\n");
  },

  /** The data directory a unit serves, read back from its command line as `unitWord` wrote it. */
  dataDirOf(text) {
    const found = /--data-dir (?:"((?:[^"\\]|\\.)*)"|(\S+))\n/.exec(text);
    const dir = found?.[1] ?? found?.[2];
    return dir === undefined
      ? null
      : dir.replaceAll(/\\(.)/g, "$1").replaceAll("%%", "%").replaceAll("$$", "$");
  },

  runs: (text, launcher) => text.includes(`ExecStart=${unitWord(launcher)} serve `),

  writePlan: (file) =>
    `write ${file}, enable it (the manager adds a link to it in ${join(dirname(file), "default.target.wants")}) and start it.`,

  commands({ standing }: Standing): Lines {
    const plain = {
      stop: `systemctl --user stop ${NAME}`,
      start: `systemctl --user start ${NAME}`,
      restart: `systemctl --user restart ${NAME}`,
      log: `journalctl --user -u ${NAME}`,
    };
    // A unit that gave up after repeated failures is cleared first, or the start does nothing.
    const gaveUp = /failed|auto-restart/.test(standing);
    return {
      ...plain,
      startNow: gaveUp ? `${RESET_FAILED} && ${plain.start}` : plain.start,
      restartNow: gaveUp ? `${RESET_FAILED} && ${plain.restart}` : plain.restart,
    };
  },

  async probe(io, env): Promise<Probe> {
    const properties = "--property=ActiveState,SubState,UnitFileState";
    const shown = await io.run("systemctl", ["--user", "show", UNIT, properties], { env });
    if (shown === null) return { reach: false, why: "this machine has no systemd" };
    // A shell entered with `su` or `sudo` has systemd and no way to its person's manager.
    if (shown.code !== 0)
      return {
        reach: false,
        why: "no systemd user manager answers in this shell (one entered with `su` or `sudo` cannot reach yours)",
      };
    const said = (key: string): string =>
      new RegExp(`^${key}=(.*)$`, "m").exec(shown.stdout)?.[1]?.trim() ?? "";
    return {
      reach: true,
      enabled: said("UnitFileState") === "enabled",
      loaded: said("UnitFileState") !== "",
      running: said("ActiveState") === "active",
      // An `activating` service is read as failing below, as it always was; it is never "on its way up" here.
      starting: false,
      // A service the manager keeps starting, and that keeps failing, or that it gave up on.
      failing: /activating|failed|auto-restart/.test(
        `${said("ActiveState")} (${said("SubState")})`,
      ),
      standing: `${said("ActiveState")} (${said("SubState")})`,
    };
  },

  load: (io, env) => systemctl(io, env, ["daemon-reload"], ["enable", UNIT]),

  async begin(io, env, _home, how) {
    // A unit that stopped being started after repeated failures must be cleared before it is started.
    await systemctl(io, env, ["reset-failed", UNIT]);
    return systemctl(io, env, [how, UNIT]);
  },

  halt: (io, env) => systemctl(io, env, ["stop", UNIT]),
  unload: (io, env) => systemctl(io, env, ["disable", "--now", UNIT]),
  // What `enable` made.
  leftovers: (file) => [join(dirname(file), "default.target.wants")],
  forget: (io, env) => systemctl(io, env, ["daemon-reload"]),

  async abandon(io, env) {
    await systemctl(io, env, ["disable", "--now", UNIT]);
  },

  async lastLines(io, env) {
    const asked = ["--user", "-u", NAME, "-n", "30", "--no-pager", "-o", "cat"];
    const ran = await io.run("journalctl", asked, { env });
    // The manager's own lines about the unit say it failed, not why: only the server's count.
    const own = /^(uketsugi\.service: |Started |Starting |Stopped |Stopping |Failed to start )/;
    return (ran?.code === 0 ? ran.stdout : "")
      .split("\n")
      .filter((line) => line.trim() !== "" && !own.test(line));
  },

  noLines: () => "The journal holds nothing the server printed that this account can read.",

  /**
   * Whether the manager keeps this account's services running while its person is logged out
   * (lingering). Without it the server stops at the last logout and starts at the next login.
   */
  async atLogout(io, env) {
    const asked = ["show-user", userInfo().username, "--property=Linger", "--value"];
    const ran = await io.run("loginctl", asked, { env });
    if (ran?.code !== 0 || ran.stdout.trim() !== "no") return null;
    return {
      short:
        "it stops when you log out of this machine; to keep it running: loginctl enable-linger",
      long: [
        "It stops when you log out of this machine and starts at your next login. To keep it",
        "running while you are logged out: loginctl enable-linger (set-up does not change that).",
      ],
    };
  },
};
