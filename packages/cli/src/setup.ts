/**
 * `ukt setup`: from an installed release to a server that keeps running, in one command that can
 * be run again. In the data directory it makes what `ukt serve` needs: the store, the token, the
 * settings and the embedding model. Beyond it, it installs the server as a service of the
 * person's own, the one file it writes there, which it shows first and asks about once. It ends
 * by printing the server's address and, for each harness, what to type, and touches no harness but
 * to install a plugin its person has just said yes to (`plugin-offer.ts`). Run again, it changes
 * nothing that is in place and repairs what is not. `ukt uninstall` undoes it.
 */
import { stat } from "node:fs/promises";
import { TOKEN_ENV, tokenCommand, type ConnectInfo } from "@uketsugi/contracts";
import { issueToken } from "@uketsugi/core";
import { CATALOG } from "@uketsugi/embed";
import { localUrl } from "@uketsugi/server";
import {
  ensureDataDir,
  ensureHostKey,
  keepSettings,
  looseModes,
  readToken,
  readTrimmed,
  readRecord,
  settingsWith,
  tightenModes,
  writeToken,
  type Home,
  type LooseMode,
} from "./home.ts";
import { hostOf, storePlace, withStore, type HostStore } from "./host-store.ts";
import { dirFlag, onStore, serving, servingOf, toldOf, type Program } from "./program.ts";
import { CliFailure, type Io, type Report } from "./report.ts";
import { llmOptions } from "./llm.ts";
import { leaseMs, numberOf } from "./serve.ts";
import { connectLines, knownHarnesses } from "./harness-lines.ts";
import { offerPlugins, type Offered } from "./plugin-offer.ts";
import {
  capabilities,
  connect,
  connectInfo,
  projects,
  signInWords,
  toolsListed,
  waitWhileStarting,
  whoAnswers,
} from "./server-client.ts";
import {
  LEFT_OUT,
  llmPart,
  modelPart,
  RUNNING,
  servicePart,
  SKIPPED,
  type Done,
  type Part,
  type SetupOptions,
} from "./setup-parts.ts";
import { commandFor, serviceState } from "./service.ts";
import { uninstallVerb } from "./uninstall.ts";

/** Label and lines as two columns: the label once, the lines under each other. A label too long for its column has a line of its own. */
function column(label: string, lines: readonly string[]): string[] {
  const under = lines.map((line, index) => `${(index === 0 ? label : "").padEnd(16)}${line}`);
  return label.length < 16 ? under : [label, ...lines.map((line) => `${" ".repeat(16)}${line}`)];
}

/**
 * Which of the parts that change something are done. The service changes a file outside the data
 * directory, so it is done only on the person's word: `--yes`, or their answer to the plan. Where
 * nobody can be asked it is left, and what set-up always did in the data directory is done.
 */
async function agreed(
  io: Io,
  options: SetupOptions,
  parts: readonly Part[],
  plan: readonly string[],
): Promise<Set<string>> {
  const pending = parts.filter((part) => part.pending);
  const all = new Set(pending.map((part) => part.id));
  if (!pending.some((part) => part.outside)) return all;
  if (options.json !== true && (options.yes === true || io.interactive))
    for (const line of plan) io.err(line);
  if (options.yes === true) return all;
  if (options.json === true || !io.interactive)
    return new Set(pending.filter((part) => !part.outside).map((part) => part.id));
  if (await io.confirm("Go ahead?")) return all;
  throw new CliFailure({
    what: "You backed out of set-up.",
    meaning: "Nothing was changed.",
    next: "Run `ukt setup` again when you want it. `ukt setup --plan` shows what it would do and changes nothing.",
  });
}

/**
 * Makes the host's store and the person's first token, whichever is not there yet: the store is
 * opened, which creates it and records where it is, and a token is issued unless one is held.
 * Returns whether it issued one.
 */
async function ensureStoreAndToken(home: Home, store: HostStore): Promise<boolean> {
  const held = (await readToken(home)) !== null;
  if (held && store.made) return false;
  return withStore(home, store, async (local) => {
    if (held) return false;
    await writeToken(home, await issueToken(local.ports, local.owner, "made by ukt setup"));
    return true;
  });
}

/** The commands the person types next. Only the data directory must be told again: the rest is kept in it. */
export function nextCommands(options: { readonly dataDir?: string }): {
  serve: string;
  token: string;
  ui: string;
} {
  const dir = dirFlag(options);
  return {
    serve: `ukt serve${dir}`,
    token: tokenCommand(dir),
    ui: `ukt ui${dir}`,
  };
}

/**
 * What is left for the person to do: start the server where no service runs it, then add it to
 * each harness. The lines for a harness are the server's own rows, so they are printed only once
 * it runs and has said what a harness of this machine must send.
 */
function nextLines(
  options: SetupOptions,
  served: "yes" | "no" | "refused",
  info: ConnectInfo | null,
  signsInThemselves: string | undefined,
  offered: Offered | null,
): string[] {
  const next = nextCommands(options);
  return [
    "",
    ...(served === "no" ? [`Start the server:  ${next.serve}`, ""] : []),
    ...(served === "refused"
      ? []
      : info === null || offered === null
        ? [
            `Once it runs${info === null ? "" : " with the settings kept here"}, \`ukt doctor${dirFlag(options)}\` prints what to type for each harness.`,
          ]
        : [
            ...offered.lines,
            "Add the server to each harness you use, then type its command in a session:",
            ...connectLines(info, next.token, signsInThemselves, offered.installed).map(
              (line) => `  ${line}`,
            ),
            "",
            "A session that is open now does not have it. Tell a new one something to remember, or ask it",
            `something it may have been told: it searches memory first. \`${next.ui}\` opens the dashboard.`,
          ]),
    "",
    "An agent names its project by the repository's origin remote, or by the folder it started in",
    "where there is none, or `me` where it has no folder. A search from a folder or from `me` reads",
    "all of your folders; to keep some work apart, give it a name on the dashboard's Projects page.",
  ];
}

/** How the service stands for what the person does next: it runs, it was left for them to start, or it was tried and refused. */
function serviceStanding(service: Done): "yes" | "no" | "refused" {
  if (service.state === RUNNING) return "yes";
  return service.state === "failed" ? "refused" : "no";
}

/** Does the parts in turn: one that changes nothing always, one that changes something where it was agreed. */
async function carryOut(
  io: Io,
  options: SetupOptions,
  parts: readonly Part[],
  chosen: ReadonlySet<string>,
): Promise<Map<string, Done>> {
  const unasked = options.json === true || !io.interactive;
  const done = new Map<string, Done>();
  for (const part of parts) {
    if (part.apply === null) done.set(part.id, { lines: part.plan, state: part.state });
    else if (!part.pending || chosen.has(part.id)) done.set(part.id, await part.apply());
    else if (!part.outside) done.set(part.id, { lines: [LEFT_OUT], state: SKIPPED });
    else
      done.set(part.id, {
        lines: [
          unasked
            ? `not done: nobody was at the terminal to ask. \`ukt setup --yes${dirFlag(options)}\` does it, and \`--plan\` shows it first.`
            : "left as it is: you declined",
        ],
        state: SKIPPED,
      });
  }
  return done;
}

/**
 * Set-up's last check, which writes nothing: whether this data directory's server answers at its
 * address, proves it is that one, lists its tools as a harness here would ask and reads its store.
 * The line that says so, what the server says a harness must send, and the failure of a server
 * that runs and does not work.
 */
async function lastCheck(
  io: Io,
  home: Home,
  origin: string,
): Promise<{
  done: Done;
  info: ConnectInfo | null;
  degraded: readonly string[];
  signsInThemselves?: string;
}> {
  // A server that has just been started may still be opening its store, which can take long.
  await waitWhileStarting(home, origin, (line) => io.err(line));
  if ((await whoAnswers(home, origin)) !== "own")
    return { done: { lines: ["not running"], state: SKIPPED }, info: null, degraded: [] };
  try {
    const server = await connect(home);
    const info = await connectInfo(server);
    const described = await capabilities(server);
    const signsInThemselves = signInWords(described);
    // Harnesses that sign in themselves are refused by `/mcp` as it is asked here: no listing to check.
    if (signsInThemselves === undefined) await toolsListed(server, info);
    await projects(server);
    return {
      done: {
        lines: [
          signsInThemselves === undefined
            ? "answers, lists its tools as a harness sees them, and reads its store"
            : "answers and reads its store; its harnesses sign in themselves, so its tools are not listed from here",
        ],
        state: RUNNING,
      },
      info,
      degraded: described.degraded,
      signsInThemselves,
    };
  } catch (error) {
    if (!(error instanceof CliFailure)) throw error;
    const done = { lines: [`answers, but: ${error.failure.what}`], state: "failed" };
    return { done: { ...done, failure: error.failure }, info: null, degraded: [] };
  }
}

/** The parts, each with how it stands. Nothing is changed by looking. */
async function survey(
  io: Io,
  env: NodeJS.ProcessEnv,
  home: Home,
  options: SetupOptions,
  origin: string,
): Promise<Part[]> {
  const { changed } = await settingsWith(home, toldOf(options));
  const llm = await llmPart(io, env, home, options);
  const model = await modelPart(io, home, options.model);
  // A service in place runs the settings, the language model and the embedding model it started with.
  const restartFor = [
    ...(changed ? ["the settings given here"] : []),
    ...(llm.pending ? ["the language model"] : []),
    ...(model.pending || (await runsWithoutModel(home, origin, model))
      ? ["the embedding model"]
      : []),
  ];
  return [model, llm, await servicePart(io, env, home, options, origin, restartFor)];
}

/**
 * Whether this data directory's server runs without a model that is installed, and a restart
 * would change that: it says it has none, and it started (its record was written) before the
 * model directory last changed, so it has not yet had the chance to find the model. A server that
 * started after the model was in place and still has none is not helped by another start: set-up
 * leaves it, and its last lines say what is wrong. A model directory the service cannot see (the
 * shell's `UKT_MODEL_DIR`) is the same.
 */
async function runsWithoutModel(home: Home, origin: string, model: Part): Promise<boolean> {
  if (model.state !== "present" || !home.modelIsOurs) return false;
  if ((await whoAnswers(home, origin)) !== "own") return false;
  const degraded = await capabilities({ url: origin }).then(
    (described) => described.degraded,
    (): string[] => [],
  );
  const started = await stat(home.recordFile).catch(() => null);
  const installed = await stat(home.modelDir).catch(() => null);
  return (
    degraded.includes("no_model") &&
    started !== null &&
    installed !== null &&
    started.mtimeMs <= installed.ctimeMs
  );
}

/** Keeps what the verb was told, unless a part refused it. */
async function keepTold(home: Home, options: SetupOptions, refused: boolean): Promise<void> {
  if (!refused) await keepSettings(home, toldOf(options));
}

/**
 * What a server that started before the settings last changed is told: it still runs the old
 * ones, on this run and on every run until it is started again. A server a person started by hand is one.
 */
async function settingsUnused(
  io: Io,
  env: NodeJS.ProcessEnv,
  home: Home,
  answers: boolean,
): Promise<string[]> {
  if (!(await startedBefore(home, answers))) return [];
  return restartNote(
    io,
    env,
    home,
    "is running with the settings it started with, not the ones given here",
  );
}

/** What a server that must start again to take something up is told: why, and the command that starts it. */
async function restartNote(
  io: Io,
  env: NodeJS.ProcessEnv,
  home: Home,
  why: string,
): Promise<string[]> {
  return [`${why}: ${commandFor(await serviceState(io, env), home, "restart")}`];
}

/** Whether a server answers that wrote its record before the settings file was last written. */
async function startedBefore(home: Home, answers: boolean): Promise<boolean> {
  const [record, settings] = await Promise.all([
    stat(home.recordFile).catch(() => null),
    stat(home.settingsFile).catch(() => null),
  ]);
  return answers && record !== null && settings !== null && record.mtimeMs <= settings.mtimeMs;
}

/** What set-up does about a data directory or secret file that other accounts can reach: before it is done, and after. */
function modeLines(loose: readonly LooseMode[], done: boolean): string[] {
  return loose.map(({ path, mode, allowed }) =>
    done
      ? `${path} had mode ${mode}, which other accounts on this machine can read: now ${allowed}`
      : `${path} has mode ${mode}, so other accounts can read it. Set-up runs: chmod ${allowed} ${path}`,
  );
}

/** The address the data directory's server had before this run's settings: where a server that runs says it is, else where the settings put it. */
async function addressKept(home: Home): Promise<string> {
  const running = (await readRecord(home))?.url;
  if (running !== undefined) return running;
  const before = await servingOf(home, {});
  return localUrl(before.host, numberOf(before.port, "--port", 0, 65535));
}

/** What a server moved to another address leaves behind: a harness added before still has the old one, and `add` refuses a name that is there. */
function movedFrom(wasAt: string, origin: string, firstTime: boolean): string[] {
  if (firstTime || wasAt === origin) return [];
  const removals = knownHarnesses()
    .flatMap(({ remove }) => (remove === undefined ? [] : [`\`${remove}\``]))
    .join(", ");
  return [
    `moved from ${wasAt}/mcp to ${origin}/mcp: an agent added before still points at the old address.`,
    `  Take it out (${removals}) and add it again with the line \`ukt doctor\` prints for it once the server runs.`,
  ];
}

/** A server that started before the model was installed has none until it starts again. */
async function modelUnusedLines(
  io: Io,
  env: NodeJS.ProcessEnv,
  home: Home,
  modelState: string,
  degraded: readonly string[],
): Promise<string[]> {
  if (!["installed", "present"].includes(modelState) || !degraded.includes("no_model")) return [];
  return restartNote(
    io,
    env,
    home,
    "is running without the model it now has, so search matches words only",
  );
}

/** What a server says a harness is to type, as the data of a set-up: none for a server not asked or not to be believed. */
function harnessesOf(info: ConnectInfo | null) {
  return (
    info?.harnesses.map(({ id, add, setup, activate }) => ({ id, add, setup, activate })) ?? []
  );
}

/** `ukt setup`. */
export async function setup(
  io: Io,
  options: SetupOptions,
  env: NodeJS.ProcessEnv,
): Promise<Report> {
  const { home, store } = await hostOf(options, env);
  const runs = await servingOf(home, toldOf(options));
  const origin = localUrl(runs.host, numberOf(runs.port, "--port", 0, 65535));
  // A lease that `ukt serve` would refuse is refused here, before it is kept.
  leaseMs(runs.taskLeaseMinutes);
  const wasAt = await addressKept(home);
  const parts = await survey(io, env, home, options, origin);
  const heading = [`data directory  ${home.dataDir}`, `server URL      ${origin}/mcp`];
  const loose = await looseModes(home);
  const plan = [
    ...heading,
    ...modeLines(loose, false),
    ...parts.flatMap((part) => column(part.label, part.plan)),
  ];
  if (options.plan === true)
    return { data: { data_dir: home.dataDir, mcp_url: `${origin}/mcp`, plan }, lines: plan };
  const chosen = await agreed(io, options, parts, plan);

  const madeDir = await ensureDataDir(home);
  const tightened = await tightenModes(home);
  // What was told is kept only where the service can run on it: a refused port is not kept.
  const refused = parts.some((part) => part.blocked && chosen.has(part.id));
  await keepTold(home, options, refused);
  const madeToken = await ensureStoreAndToken(home, store);
  await ensureHostKey(home);
  const done = await carryOut(io, options, parts, chosen);
  const ended = (id: string): Done => done.get(id) ?? { lines: [], state: SKIPPED };
  const { done: checked, info, degraded, signsInThemselves } = await lastCheck(io, home, origin);
  const modelUnused = await modelUnusedLines(io, env, home, ended("model").state, degraded);
  const unused = await settingsUnused(io, env, home, info !== null);
  const onFile = (await readTrimmed(home.tokenFile)) !== null;
  const tokenText = onFile
    ? `${home.tokenFile}${madeToken ? " (created)" : ""}`
    : `taken from ${TOKEN_ENV}`;
  const outside = parts.filter((part) => part.outside);
  // What a server says of itself is not given for one that is to start again with other settings.
  const ofServer = unused.length > 0 ? null : info;
  const offered = ofServer && (await offerPlugins(io, env, home, options, ofServer));
  return {
    data: {
      data_dir: home.dataDir,
      store: store.kind === "postgres" ? { kind: store.kind, database: store.name } : store,
      created: { data_dir: madeDir, token: madeToken },
      token_file: onFile ? home.tokenFile : null,
      model: { state: ended("model").state, id: CATALOG.embedModel, dir: home.modelDir },
      mcp_url: `${origin}/mcp`,
      needs_token: ofServer?.needs_token ?? null,
      harnesses: harnessesOf(ofServer),
      parts: outside.map(({ id }) => ({ id, state: ended(id).state, lines: ended(id).lines })),
    },
    lines: [
      `data directory  ${home.dataDir}${madeDir ? " (created)" : ""}`,
      ...modeLines(tightened, true),
      ...(store.kind === "postgres" ? [`store           ${storePlace(home, store)}`] : []),
      `token           ${tokenText}`,
      ...column("model", ended("model").lines),
      ...column("language model", ended("llm").lines),
      `server URL      ${origin}/mcp`,
      ...outside.flatMap((part) => column(part.label, ended(part.id).lines)),
      ...column("server", [
        ...checked.lines,
        ...modelUnused,
        ...movedFrom(wasAt, origin, madeToken),
        ...unused,
      ]),
      ...nextLines(options, serviceStanding(ended("service")), info, signsInThemselves, offered),
    ],
    failure: [...parts.map((part) => ended(part.id).failure), checked.failure].find(
      (failure) => failure !== undefined,
    ),
  };
}

/** Adds `setup` and `uninstall` to the program. */
export function setupVerbs(program: Program): void {
  const { io, env, verb, run } = program;
  const llmAbout =
    "remember a language model to read sessions once they are over, with its key, which is read from UKT_LLM_KEY or asked for; `none` forgets it";
  const about =
    "make the data directory, the store and the token, install the model and run the server as your service";
  llmOptions(onStore(serving(verb("setup", about))), llmAbout, "flag")
    .option("--no-model", "leave the embedding model out; search then matches words only")
    .option("--no-service", "do not install the service; the server runs while `ukt serve` does")
    .option("--plan", "print what set-up would do and change nothing")
    .option("--yes", "do everything in the plan without asking")
    .action((options: SetupOptions) => run("setup", options, () => setup(io, options, env)));
  uninstallVerb(program);
}
