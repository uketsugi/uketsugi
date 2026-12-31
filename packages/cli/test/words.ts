/**
 * Everything a person is shown by the commands that meet the service, in every situation they can
 * meet it in, on a machine of each kind. Each situation is a state of the machine and a command;
 * what the command printed (output, errors, questions, a failure's three sentences, `--json`) is
 * kept as text, with what differs from one run to the next (folders, ports, times) put as
 * placeholders. The test over it is `words.test.ts`.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFile, chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { doctor } from "../src/doctor.ts";
import { keepSettings, resolveHome, writeUpgrade } from "../src/home.ts";
import { runVerb, type Report } from "../src/report.ts";
import { serve } from "../src/serve.ts";
import { pauseFor } from "../src/service.ts";
import { setup } from "../src/setup.ts";
import { rollback } from "../src/rollback.ts";
import { upgrade } from "../src/upgrade.ts";
import { uninstall } from "../src/uninstall.ts";
import { account, macAccount } from "./machine.ts";
import { tempDir } from "./support.ts";

const run = promisify(execFile);

export type Kind = "linux" | "darwin";

/** How the service stands on the machine when the command is run. */
export const STATES = [
  "running",
  "stopped",
  "failing again and again",
  "not installed",
  "serving another data folder",
  "out of this shell's reach",
  "running, its store in PostgreSQL",
] as const;
const JSON_STATES: ReadonlySet<State> = new Set([
  "running",
  "failing again and again",
  "out of this shell's reach",
]);
export type State = (typeof STATES)[number];

/** Every command that meets the service, as it is typed. */
export const COMMANDS = [
  "setup",
  "doctor",
  "upgrade",
  "rollback",
  "uninstall",
  "serve",
  "restore",
] as const;
export type Command = (typeof COMMANDS)[number];

/** The situations of the install script. */
export const INSTALLS = [
  "fresh",
  "over an earlier release",
  "a runtime that does not start",
  "neither release able to restart the service",
  "over an earlier release, the store in PostgreSQL",
] as const;

const INSTALLER =
  process.env["UKT_TEST_INSTALLER"] ??
  fileURLToPath(new URL("../../../deploy/install.sh", import.meta.url));

/** A folder shaped like an installed release, whose `ukt` is the one given. */
async function release(dir: string, version: string, ukt = "#!/bin/sh\n"): Promise<void> {
  await mkdir(join(dir, "bin"), { recursive: true });
  await writeFile(join(dir, "VERSION"), `uketsugi ${version}\nnode v24\n`);
  await writeFile(join(dir, "bin", "ukt"), ukt);
  await chmod(join(dir, "bin", "ukt"), 0o755);
}

/** The account of a kind of machine, and the data folder a first set-up of it made. */
const accountOf = (kind: Kind) =>
  kind === "linux" ? account({ manager: true, linger: "no" }) : macAccount();

/**
 * What a first set-up makes that does not depend on where it is made: the store, the token and the
 * host's key. Making a store takes a second, so it is made once and copied to each account whose
 * service is already set up; a scene that is not set up makes its own.
 */
const MADE_BY_SETUP = ["pg", "host.key", "token"];
const firstSetup = new Map<Kind, Promise<string>>();
function madeBySetup(kind: Kind): Promise<string> {
  const known = firstSetup.get(kind);
  if (known !== undefined) return known;
  const made = (async () => {
    const first = await accountOf(kind);
    await setup(first.io(), { ...first.options, yes: true }, first.env);
    await first.machine.stopServer();
    return first.dataDir;
  })();
  firstSetup.set(kind, made);
  return made;
}

/** An account of this kind of machine, with its service in the state, and what a command is given. */
async function scene(kind: Kind, state: State) {
  const made = await accountOf(kind);
  if (state !== "not installed") {
    const from = await madeBySetup(kind);
    await mkdir(made.dataDir, { recursive: true, mode: 0o700 });
    // `cp`, not `fs.cp`: the store is a thousand small files, which `fs.cp` takes seconds over.
    for (const name of MADE_BY_SETUP)
      await run("cp", ["-r", join(from, name), join(made.dataDir, name)]);
  }
  const lib = join(await tempDir(), "uketsugi");
  await release(lib, "0.3.0+abc1234");
  await release(`${lib}.previous`, "0.2.0");
  const env = { ...made.env, UKT_LAUNCHER: join(lib, "bin", "ukt") };
  const options = { ...made.options, yes: true };
  if (state !== "not installed") await setup(made.io(), options, env);
  if (state === "stopped") await made.machine.stopServer();
  if (state === "failing again and again") {
    await made.machine.stopServer();
    made.machine.keepFailing();
  }
  if (state === "out of this shell's reach") made.machine.cutOff();
  // The service is a stand-in that never opens the database, whose address is only what the host's settings say.
  if (state === "running, its store in PostgreSQL")
    await keepSettings(resolveHome(made.dataDir, env), {
      databaseUrl: "postgres://person:secret@db.example:5432/notes",
    });
  await writeUpgrade(resolveHome(made.dataDir, env), {
    from: "0.2.0",
    to: "0.3.0+abc1234",
    at: "2026-11-26T10:00:00.000Z",
    previous: `${lib}.previous`,
    snapshot: null,
  });
  // The service serves this account's data folder; the commands of the other state are about another.
  const target =
    state === "serving another data folder" ? join(made.home, "elsewhere") : made.dataDir;
  return {
    made,
    lib,
    env,
    options: { ...options, dataDir: target },
    home: resolveHome(target, env),
    target,
    state,
  };
}

type Scene = Awaited<ReturnType<typeof scene>>;

/** The commands, each as the verb runs it and reports what it printed. */
const COMMAND_RUNS: Record<Command, (s: Scene, json: boolean) => Promise<string[] | null>> = {
  setup: (s, json) => printed(s, "setup", json, (io) => setup(io, { ...s.options, json }, s.env)),
  doctor: (s, json) =>
    printed(s, "doctor", json, (io) => doctor(io, { dataDir: s.target, json }, s.env)),
  upgrade: (s, json) =>
    printed(s, "upgrade", json, (io) =>
      upgrade(io, { settle: s.lib, dataDir: s.target, json }, s.env),
    ),
  rollback: (s, json) =>
    printed(s, "rollback", json, (io) =>
      rollback(io, { dataDir: s.target, yes: true, json }, s.env),
    ),
  uninstall: (s, json) =>
    printed(s, "uninstall", json, (io) =>
      uninstall(io, { dataDir: s.target, yes: true, json }, s.env),
    ),
  // A second server is only refused where one answers: elsewhere `serve` would start a real one.
  serve: async (s, json) =>
    s.state === "running"
      ? printed(s, "serve", json, async () =>
          serve(s.made.io(), { dataDir: s.target, host: "127.0.0.1", port: "0" }, s.env).then(
            () => {
              throw new Error("a second server started");
            },
          ),
        )
      : null,
  restore: (s, json) =>
    printed(s, "restore", json, async (io) => {
      const pause = await pauseFor(io, s.env, s.home, "restore");
      if (pause !== null) io.out(pause.line);
      await (pause === null ? Promise.resolve() : pause.around(() => Promise.resolve()));
      return {
        data: {},
        lines: [pause === null ? "no server holds the store" : "the work was done"],
      } satisfies Report;
    }),
};

async function printed(
  s: Scene,
  command: string,
  json: boolean,
  verb: (io: ReturnType<Scene["made"]["io"]>) => Promise<Report>,
): Promise<string[]> {
  const io = s.made.io();
  await runVerb(io, command, json, () => verb(io));
  return [
    ...io.outLines,
    ...io.errLines.map((line) => `(stderr) ${line}`),
    ...io.questions.map((q) => `(asked) ${q}`),
  ];
}

/** How many situations of one kind of machine are run at once: each is an account of its own. */
const AT_ONCE = 6;

/** Runs the jobs, `AT_ONCE` at a time, and returns what they returned in the order they were given. */
async function inTurns<T>(jobs: readonly (() => Promise<T>)[]): Promise<T[]> {
  const done: T[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    for (let mine = next++; mine < jobs.length; mine = next++) done[mine] = await jobs[mine]!();
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return done;
}

/** What one command printed in one state, on a machine of this kind, as a line of the transcript; null where the command has none. */
async function situation(kind: Kind, state: State, command: Command, json: boolean) {
  const began = Date.now();
  const s = await scene(kind, state);
  const lines = await COMMAND_RUNS[command](s, json);
  if (process.env["UKT_TEST_TIMES"] !== undefined)
    await appendFile(
      process.env["UKT_TEST_TIMES"],
      `${Date.now() - began} ms: ${command} ${json} ${state}\n`,
    );
  if (lines === null) return null;
  return [
    `${command}${json ? " --json" : ""} while ${state}`,
    tidy(lines.join("\n"), [
      [s.lib, "<lib>"],
      [s.made.dataDir, "<data>"],
      [s.made.home, "<home>"],
    ]),
  ] as const;
}

/** What a person is shown by each command in each state, on a machine of this kind. */
export async function transcribe(kind: Kind): Promise<Record<string, string>> {
  const jobs: (() => Promise<readonly [string, string] | null>)[] = [];
  for (const state of STATES)
    for (const command of COMMANDS)
      for (const json of [false, true]) {
        // A command's data is the same in every state: it is read as `--json` in three of them.
        if (json && !JSON_STATES.has(state)) continue;
        jobs.push(() => situation(kind, state, command, json));
      }
  const transcript: Record<string, string> = {};
  for (const line of await inTurns(jobs)) if (line !== null) transcript[line[0]] = line[1];
  for (const install of INSTALLS)
    transcript[`install, ${install}`] = await installed(kind, install);
  return transcript;
}

/** What differs from one run to the next, as a placeholder. */
function tidy(text: string, places: readonly (readonly [string, string])[]): string {
  let out = text;
  for (const [place, name] of places) out = out.replaceAll(place, name);
  return out
    .replaceAll(/gui\/\d+/g, "gui/<uid>")
    .replaceAll(/127\.0\.0\.1:\d+/g, "127.0.0.1:<port>")
    .replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<time>")
    .replaceAll(/\b\d+ (ms|s|seconds?|minutes?|hours?|days?) ago/g, "<ago>")
    .replaceAll(/[0-9a-f]{64}/g, "<digest>");
}

/** The install script on a machine of this kind, in a situation: all it printed. */
async function installed(kind: Kind, situation: (typeof INSTALLS)[number]): Promise<string> {
  const dir = await tempDir();
  const home = join(dir, "home");
  await mkdir(home);
  const bin = join(dir, "standins");
  await mkdir(bin);
  const program = async (name: string, body: string): Promise<void> => {
    await writeFile(join(bin, name), `#!/bin/sh\n${body}\n`);
    await chmod(join(bin, name), 0o755);
  };
  const [os, arch] = kind === "linux" ? ["Linux", "x86_64"] : ["Darwin", "arm64"];
  await program(
    "uname",
    `case "$1" in -s) echo ${os} ;; -m) echo ${arch} ;; *) exec /usr/bin/uname "$@" ;; esac`,
  );
  if (kind === "darwin") {
    await program("sw_vers", "echo 15.2");
    await program("sysctl", 'case "$2" in hw.optional.arm64) echo 1 ;; *) echo 0 ;; esac');
  }
  const scripted = (label: string, starts: boolean, verb: boolean): string => `#!/bin/sh
case "$1 $2" in
  "--help ") ${verb ? 'echo "  upgrade [options]  fetch the newest release"' : 'echo "  serve  run the server"'}; exit 0 ;;
  "upgrade --settle") echo "${label} settles the service"; exit 0 ;;
  "--version ") ${starts ? `echo ${label}` : 'echo "dyld: Library not loaded" >&2; exit 1'}; exit 0 ;;
esac
echo ${label}
`;
  const tarballOf = async (name: string, ukt: string, version: string) => {
    const folder = join(dir, name);
    await release(join(folder, "uketsugi-0.0.0"), version, ukt);
    const file = join(dir, `${name}.tar.gz`);
    await run("tar", ["-czf", file, "-C", folder, "uketsugi-0.0.0"]);
    return {
      file,
      sha256: createHash("sha256")
        .update(await readFile(file))
        .digest("hex"),
    };
  };
  const install = async (tarball: { file: string; sha256: string }): Promise<string> => {
    const done = await run(
      "sh",
      [INSTALLER, "--tarball", tarball.file, "--sha256", tarball.sha256],
      {
        env: { HOME: home, PATH: `${bin}:/usr/bin:/bin`, SHELL: "/bin/zsh" },
      },
    ).catch((error: { stdout: string; stderr: string }) => error);
    return `${done.stdout}${done.stderr.replaceAll(/^/gm, "(stderr) ")}`;
  };
  const withVerb = situation !== "neither release able to restart the service";
  if (situation === "over an earlier release, the store in PostgreSQL") {
    const data = join(home, ".local", "share", "uketsugi");
    await mkdir(data, { recursive: true });
    await writeFile(
      join(data, "settings.json"),
      '{"databaseUrl":"postgres://person:secret@db.example:5432/notes"}\n',
    );
  }
  if (situation.startsWith("over an earlier release") || !withVerb)
    await install(await tarballOf("old", scripted("0.1.0", true, withVerb), "0.1.0"));
  const printed = await install(
    await tarballOf(
      "new",
      scripted("0.2.0", situation !== "a runtime that does not start", withVerb),
      "0.2.0",
    ),
  );
  return tidy(printed, [
    [home, "<home>"],
    [dir, "<scratch>"],
  ]);
}
