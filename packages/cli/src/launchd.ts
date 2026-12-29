/**
 * The server as a launch agent of its person's own (macOS): `ukt serve` on one data directory,
 * loaded into their login session by launchd, started when they log in and started again if it
 * fails. What launchd keeps is a property list in `~/Library/LaunchAgents` and a label in the
 * session's domain, `gui/<uid>`. Every word and command of launchd that a person is shown is in
 * this file.
 *
 * `launchctl list` is read for how the agent stands, because its three columns are what the manual
 * promises; `print` is not (its output is "NOT API in any sense at all").
 */
import { mkdir, rm } from "node:fs/promises";
import { userInfo } from "node:os";
import { join } from "node:path";
import { readLines, type Home } from "./home.ts";
import { lastLine, type Io, type Ran } from "./report.ts";
import type { Lines, Probe, ServiceManager, Standing } from "./service-manager.ts";

const LABEL = "io.github.uketsugi";
const FILE = `${LABEL}.plist`;
const LOG = "server.log";

/** How long launchd lets the server take to stop before it kills it, in seconds; more is read as this. */
const STOP_SECONDS = 60;
const STOP_WITHIN_MS = (STOP_SECONDS + 30) * 1000;
/** How often the list is asked whether a stopped agent is gone, and how often a load that was refused is tried. */
const POLL_MS = 250;
const LOAD_TRIES = 20;
const LOAD_PAUSE_MS = 100;

const domain = (): string => `gui/${userInfo().uid}`;
const target = (): string => `${domain()}/${LABEL}`;

const ESCAPES: readonly (readonly [string, string])[] = [
  ["&", "&amp;"],
  ["<", "&lt;"],
  [">", "&gt;"],
];
/** Text as the property list holds it. */
const escaped = (text: string): string =>
  ESCAPES.reduce((made, [plain, entity]) => made.replaceAll(plain, entity), text);
/** What `escaped` made of a text, as it was. */
const unescaped = (text: string): string =>
  [...ESCAPES].reverse().reduce((plain, [was, entity]) => plain.replaceAll(entity, was), text);

/** The words of the file's command line, in order, as they were written. */
function argumentsOf(text: string): string[] {
  const array = /<key>ProgramArguments<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(text)?.[1] ?? "";
  return [...array.matchAll(/<string>([\s\S]*?)<\/string>/g)].map(([, word]) =>
    unescaped(word ?? ""),
  );
}

/** A word as a person types it into a shell: quoted where the shell would split or read it. */
const typed = (word: string): string =>
  /^[\w@%+=:,./~-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`;

/** Runs `launchctl` with these arguments. The words for a person where it failed, else what it printed. */
async function launchctl(
  io: Io,
  env: NodeJS.ProcessEnv,
  args: readonly string[],
  within?: number,
): Promise<{ ran: Ran } | { failed: string }> {
  const ran = await io.run("launchctl", args, { env, within });
  if (ran === null) return { failed: `\`launchctl ${args.join(" ")}\` is not there to run` };
  if (ran.code !== 0) return { failed: `\`launchctl ${args.join(" ")}\` failed: ${lastLine(ran)}` };
  return { ran };
}

/** The row of `launchctl list` that is this agent's: its process, if it has one, and how its last run ended; null where it is not loaded. */
function rowOf(list: string): { pid: string; status: string } | null {
  for (const line of list.split("\n")) {
    const [pid, status, label] = line.trim().split(/\s+/);
    if (label === LABEL && pid !== undefined && status !== undefined) return { pid, status };
  }
  return null;
}

/** Whether the agent is loaded, as `launchctl list` says; null where it cannot be asked. */
async function loaded(io: Io, env: NodeJS.ProcessEnv): Promise<boolean | null> {
  const listed = await launchctl(io, env, ["list"]);
  return "failed" in listed ? null : rowOf(listed.ran.stdout) !== null;
}

/** Stops the agent and waits until launchd no longer lists it: `bootout` returns before that. */
async function bootout(io: Io, env: NodeJS.ProcessEnv): Promise<string | null> {
  const there = await loaded(io, env);
  if (there !== true) return null;
  const stopped = await launchctl(io, env, ["bootout", target()], STOP_WITHIN_MS);
  if ("failed" in stopped) return stopped.failed;
  const until = Date.now() + STOP_WITHIN_MS;
  while ((await loaded(io, env)) === true) {
    if (Date.now() > until)
      return `launchd did not finish stopping ${LABEL} within ${STOP_SECONDS + 30} seconds`;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  return null;
}

export const launchd: ServiceManager = {
  name: LABEL,
  noun: "agent",
  onAndRunning: "loaded and running",
  turnOn: "start it again",
  removal: "stopped and unloaded",
  stopSeconds: STOP_SECONDS,
  words: [
    "launchctl",
    "launchd",
    "bootstrap",
    "bootout",
    "LaunchAgents",
    "io.github.uketsugi",
    "plist",
    "server.log",
  ],

  fileOf(env) {
    const home = env["HOME"];
    return home === undefined || home === "" ? null : join(home, "Library", "LaunchAgents", FILE);
  },

  /**
   * The property list: `command serve` on one data directory, named in full because launchd does
   * not have its person's shell. A server that ends in a failure is started again, and one that
   * ends cleanly is not; launchd's own pause of ten seconds between two starts is kept. Its output
   * goes to a file in the data directory, which must exist when the agent is loaded.
   */
  render(command, home) {
    const words = [...command, "serve", "--data-dir", home.dataDir];
    const log = escaped(join(home.dataDir, LOG));
    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
      '<plist version="1.0">',
      "<dict>",
      "  <key>Label</key>",
      `  <string>${LABEL}</string>`,
      "  <key>ProgramArguments</key>",
      "  <array>",
      ...words.map((word) => `    <string>${escaped(word)}</string>`),
      "  </array>",
      "  <key>RunAtLoad</key>",
      "  <true/>",
      "  <key>KeepAlive</key>",
      "  <dict>",
      "    <key>SuccessfulExit</key>",
      "    <false/>",
      "  </dict>",
      // Without it launchd kills a server five seconds after asking it to stop.
      "  <key>ExitTimeOut</key>",
      `  <integer>${STOP_SECONDS}</integer>`,
      "  <key>StandardOutPath</key>",
      `  <string>${log}</string>`,
      "  <key>StandardErrorPath</key>",
      `  <string>${log}</string>`,
      "</dict>",
      "</plist>",
      "",
    ].join("\n");
  },

  dataDirOf(text) {
    const words = argumentsOf(text);
    const at = words.indexOf("--data-dir");
    return at < 0 ? null : (words[at + 1] ?? null);
  },

  runs(text, launcher) {
    const [first, second] = argumentsOf(text);
    return first === launcher && second === "serve";
  },

  writePlan: (file) =>
    `write ${file}, load it into your login session with launchd (it starts at once, and whenever you log in) and start it.`,

  commands({ file, loaded: there }: Standing, home: Home): Lines {
    const start = `launchctl bootstrap ${domain()} ${typed(file ?? `~/Library/LaunchAgents/${FILE}`)}`;
    const stop = `launchctl bootout ${target()}`;
    // `bootout` returns before the agent is gone, and a load while launchd lists it is refused: wait for it to go, however long the server takes to close.
    const restart = `${stop}; while launchctl list ${LABEL} >/dev/null 2>&1; do sleep 1; done; ${start}`;
    return {
      stop,
      start,
      restart,
      log: `tail -n 50 ${typed(join(home.dataDir, LOG))}`,
      // An agent that is loaded and not running is waiting to be started again: it is loaded already.
      startNow: there ? restart : start,
      restartNow: restart,
    };
  },

  async probe(io, env): Promise<Probe> {
    const named = await io.run("launchctl", ["managername"], { env });
    if (named === null) return { reach: false, why: "this machine has no launchctl" };
    const session = named.stdout.trim();
    if (named.code !== 0 || session !== "Aqua")
      return {
        reach: false,
        why: `this shell is not in your desktop login session, where launchd runs your agent: \`launchctl managername\` says ${named.code === 0 ? `"${session}"` : "nothing"}, not "Aqua"`,
      };
    const listed = await io.run("launchctl", ["list"], { env });
    if (listed === null || listed.code !== 0)
      return { reach: false, why: "`launchctl list` does not answer in this shell" };
    const row = rowOf(listed.stdout);
    const running = row !== null && /^\d+$/.test(row.pid);
    return {
      reach: true,
      // The file is what starts it at login, and `ukt` always enables the label before loading it.
      enabled: true,
      loaded: row !== null,
      running,
      // Loaded with no process and a clean last exit is what `bootstrap` leaves until launchd has spawned the server.
      starting: row !== null && !running && row.status === "0",
      failing: row !== null && !running && row.status !== "0",
      standing:
        row === null
          ? "not loaded"
          : running
            ? `running (process ${row.pid})`
            : `loaded, last run ended with status ${row.status}`,
    };
  },

  async load(io, env) {
    const enabled = await launchctl(io, env, ["enable", target()]);
    return "failed" in enabled ? enabled.failed : null;
  },

  async begin(io, env, home, how) {
    // The agent's log is a file of the data directory, and launchd cannot open one in a folder that is not there.
    await mkdir(home.dataDir, { recursive: true, mode: 0o700 });
    if (how === "restart") {
      const stopped = await bootout(io, env);
      if (stopped !== null) return stopped;
    } else if ((await loaded(io, env)) === true) return null;
    const file = launchd.fileOf(env) ?? "";
    let failed = "";
    for (let tried = 0; tried < LOAD_TRIES; tried++) {
      const started = await launchctl(io, env, ["bootstrap", domain(), file]);
      if ("ran" in started) return null;
      failed = started.failed;
      await new Promise((resolve) => setTimeout(resolve, LOAD_PAUSE_MS));
    }
    return failed;
  },

  halt: bootout,
  unload: bootout,
  leftovers: () => [],
  forget: () => Promise.resolve(null),

  async abandon(io, env, file) {
    await bootout(io, env);
    await rm(file, { force: true });
  },

  lastLines(_io, _env, home) {
    return readLines(join(home.dataDir, LOG));
  },

  noLines: (home) => `${join(home.dataDir, LOG)} holds nothing the server printed.`,

  // The agent runs while its person is logged in, and that is what is said everywhere it matters.
  atLogout: () => Promise.resolve(null),
};
