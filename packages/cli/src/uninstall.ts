/**
 * `ukt uninstall`: undoes what `ukt setup` did outside the data directory: it stops and removes the
 * service. A harness the person added the server to is theirs: the last lines say what removes it.
 * The data directory and the release stay; its last lines say how to delete them.
 */
import { dirname } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { BLOCK_END, BLOCK_START, type ConnectHarness } from "@uketsugi/contracts";
import { word } from "@uketsugi/server";
import { knownHarnesses } from "./harness-lines.ts";
import { resolveHome } from "./home.ts";
import type { Program } from "./program.ts";
import { confirmPlan, type Io, type Report } from "./report.ts";
import { linesOf, removeService, serves, serviceState } from "./service.ts";

const run = promisify(execFile);

export interface UninstallOptions {
  readonly dataDir?: string;
  readonly yes?: boolean;
  readonly json?: boolean;
}

/** What is left once set-up is undone, and the line that deletes it. */
function whatIsLeft(env: NodeJS.ProcessEnv, dataDir: string): string[] {
  const launcher = env["UKT_LAUNCHER"];
  // The release, and the one before it that an upgrade keeps beside it (`ukt rollback` uses it).
  const lib = launcher === undefined ? undefined : dirname(dirname(launcher));
  const release = lib === undefined ? [] : [lib, `${lib}.previous`];
  return [
    "Your data and the program are as they were. To delete them as well:",
    `  rm -rf ${[dataDir, ...release].map(word).join(" ")}`,
    ...(release.length === 0
      ? []
      : [
          "and the `ukt` command the install script made: ~/.local/bin/ukt, unless it was told another place.",
        ]),
  ];
}

/**
 * Where the block is in a harness's instruction file: where the harness's own command prints it
 * (its variable moves it), else the usual place the row gives. The usual place is kept as the row
 * writes it where the command says the same.
 */
async function blockFile(harness: ConnectHarness, env: NodeJS.ProcessEnv): Promise<string> {
  const usual = harness.instruction_file ?? "its instruction file";
  if (harness.instruction_file_command === undefined) return usual;
  const home = env["HOME"];
  if (home === undefined || home === "") return usual;
  // A command that does not end in a few seconds is not waited for: the usual place is said.
  const printed = await run("sh", ["-c", harness.instruction_file_command], {
    env,
    timeout: 5000,
  }).then(
    ({ stdout }) => stdout.trim(),
    () => usual,
  );
  return printed === usual.replace(/^~/, home) ? usual : printed;
}

/**
 * What takes the server out of each harness it was added to, its plugin out where it has one, and
 * the block out of its instruction file where it has one: all from the rows, and the same for
 * every row, since nothing here can know by which road a person connected it (a plugin, a
 * set-up command, or the block put in by hand). Each is the person's harness's to run or their own
 * to edit.
 */
async function harnessesKeepIt(env: NodeJS.ProcessEnv): Promise<string[]> {
  const taken: string[] = [];
  for (const harness of knownHarnesses()) {
    const { name, plugin, remove, instruction_file } = harness;
    if (remove !== undefined) taken.push(`  ${name}: ${remove}`);
    if (plugin !== undefined)
      taken.push(`  ${name}'s plugin, if you installed it: ${plugin.remove}`);
    if (instruction_file !== undefined)
      taken.push(
        `  ${name}'s block, if it is in ${await blockFile(harness, env)}: delete the lines from ${BLOCK_START} to ${BLOCK_END}`,
      );
  }
  return [
    "A harness you added the server to keeps it, and set-up never touched it. To take it out:",
    ...taken,
  ];
}

export async function uninstall(
  io: Io,
  options: UninstallOptions,
  env: NodeJS.ProcessEnv,
): Promise<Report> {
  const home = resolveHome(options.dataDir, env);
  const state = await serviceState(io, env);
  const service = state.manager && serves(state, home) ? state : null;
  // The service is there and this shell cannot reach the manager that runs it: said, not passed over.
  const unreached = !state.manager && serves(state, home);
  const left = [...(await harnessesKeepIt(env)), ...whatIsLeft(env, home.dataDir)];
  if (service === null)
    return {
      data: { data_dir: home.dataDir, removed: [] },
      lines: [
        ...(unreached ? [] : ["Nothing to undo: no service runs this data directory."]),
        ...left,
      ],
      ...(!unreached
        ? {}
        : {
            failure: {
              what: "The service is still there.",
              meaning: "This shell cannot reach the manager that runs it, so it was not removed.",
              next: `Run \`ukt uninstall\` from a shell of your own login, where \`${linesOf(state, home).stop}\` works.`,
            },
          }),
    };
  await confirmPlan(
    io,
    [
      "This takes uketsugi out of what `ukt setup` put it in:",
      `  the service: ${service.via.name} is ${service.via.removal}, and ${service.file} is deleted`,
      `The data directory, ${home.dataDir}, and the release are not touched.`,
    ],
    options,
  );
  const failed = await removeService(service, io, env, home);
  return {
    data: { data_dir: home.dataDir, removed: failed === null ? ["the service"] : [] },
    lines: [
      failed === null ? "removed: the service" : `not removed: the service: ${failed}`,
      ...left,
    ],
    ...(failed === null
      ? {}
      : {
          failure: {
            what: "The service could not be removed.",
            meaning: "It is as it was.",
            next: "Fix what the line above names and run `ukt uninstall` again.",
          },
        }),
  };
}

/** Adds `uninstall` to the program. */
export function uninstallVerb({ io, env, verb, run }: Program): void {
  verb("uninstall", "stop and remove the service; your data stays")
    .option("--yes", "do not ask before removing")
    .action((options: UninstallOptions) =>
      run("uninstall", options, () => uninstall(io, options, env)),
    );
}
