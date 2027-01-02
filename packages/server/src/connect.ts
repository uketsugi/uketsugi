/**
 * What a client or the dashboard learns about this server before it uses it: the capability
 * descriptor, and the Connect page's set-up, per harness. Everything the server knows about one
 * harness is its row in `HARNESSES`. How each names and delivers the two commands is what the
 * experiments measured (5D stage 2, 5E): Claude Code lists a server's MCP prompts as commands;
 * Antigravity never asks a server for its prompts. Each has a plugin, a folder of files the
 * server ships (`plugins/`), and with it nobody runs set-up or places the block.
 */
import {
  CONTRACT_VERSION,
  BLOCK_TEXT,
  fenced,
  MCP_REVISIONS,
  pathPrintedBy,
  PROMPT_DESCRIPTIONS,
  LOCAL_BACKUPS,
  SERVER_NAME,
  TOKEN_ENV,
  type CapabilityDescriptor,
  type ConnectHarness,
  type ConnectInfo,
  type PromptName,
} from "@uketsugi/contracts";
import { JOB_KINDS, type App, type AppPorts } from "@uketsugi/core";
import type { Edition } from "./compose.ts";
import { OPEN_DASHBOARD_WORDS, wordsOf } from "./dashboard-words.ts";
import { degradedBy } from "./degraded.ts";
import { CLAUDE_CODE, HARNESSES, harnessOfClient, type PluginRow } from "./harnesses.ts";

export { CLAUDE_CODE, HARNESSES, harnessOfClient };

/**
 * The tool Claude Code's hooks call on a server it has signed in to, where a plugin cannot send a
 * header (`hooks.ts`). It is a public interface: installed plugins do not update themselves and
 * go on calling it. `tools/list` does not name it, so no agent is offered it. Its fields (`ClaudeCodeHook`
 * in the contract) may only be added to, and a new one is never made required: an installed plugin
 * is old for ever and sends only the fields it had, and a server that required a newer one would
 * fail every hook of every install made before.
 */
export const HOOK_TOOL = "hook";

/** The plugin's name in each harness, and the name of the marketplace Claude Code installs it from. */
export const PLUGIN_NAME = SERVER_NAME;

/** Where the plugin routes are mounted: the marketplace file, and each plugin as a zip named by its harness's id. */
export const PLUGINS_PATH = "/plugins";

/**
 * Where the person who asks gets the plugins from: the folder of them on this machine, for
 * someone on the server's host, or this server, which serves each as a zip under `url`.
 */
export type PluginsFrom = { readonly folder: string } | { readonly url: string };

type Plugin = NonNullable<ConnectHarness["plugin"]>;

type Slots = Readonly<Record<string, string>>;

/** A row's line with every slot it names filled, in one pass, so that no filled value is read for slots. */
function filled(line: string, slots: Slots): string {
  return line.replace(/\{(\w+)\}/g, (slot, key: string) => slots[key] ?? slot);
}

/**
 * The slots every line of a row has, for the server at `origin`: the server's name, the plugin's,
 * its address and its MCP address, and the variable that holds the token as a shell reads it and by name.
 */
function slotsOf(origin: string): Slots {
  return {
    name: SERVER_NAME,
    plugin: PLUGIN_NAME,
    origin,
    url: `${origin}/mcp`,
    token: `$${TOKEN_ENV}`,
    tokenVar: TOKEN_ENV,
  };
}

/** A word of a shell line: as it is where a shell reads it as one word, else in single quotes. */
export function word(text: string): string {
  return /^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replaceAll("'", `'\\''`)}'`;
}

/** Where a plugin is installed from on the person's machine, and the lines that put it there first. */
function sourceOf(
  id: string,
  row: PluginRow,
  from: PluginsFrom,
): { source: string; fetch: string[] } {
  if (row.source !== "folder") {
    const source = "folder" in from ? word(from.folder) : `${from.url}/marketplace.json`;
    return { source, fetch: [] };
  }
  if ("folder" in from) return { source: word(`${from.folder}/${id}`), fetch: [] };
  const folder = `${PLUGIN_NAME}-${id}`;
  const zip = `${folder}.zip`;
  const fetch = [`curl -fsSL ${from.url}/${id}.zip -o ${zip}`, `unzip -o ${zip} -d ${folder}`];
  return { source: folder, fetch };
}

/** A `local` plugin's install for a machine with no folder of the server's: from the public repository, where the row has a line for it; else none. */
function fromRepository(row: PluginRow, slots: Slots): Plugin | null {
  if (row.fromRepository === undefined) return null;
  return {
    install: filled(row.fromRepository.install, slots),
    update: filled(row.fromRepository.update, slots),
    remove: filled(row.remove, slots),
    adds_server: row.addsServer,
    ...(row.only === undefined ? {} : { only: filled(row.only, slots) }),
  };
}

/** What a plugin says before it is installed, with its lines filled; `about` is what the row says of its own where the edition's words differ. */
function offered(
  offer: PluginRow["offer"],
  line: (text: string) => string,
  about = offer?.about,
): Pick<Plugin, "offer"> {
  if (offer === undefined || about === undefined) return {};
  return { offer: { about, list: line(offer.list), listed_as: line(offer.listedAs) } };
}

/**
 * How the person installs a plugin for the server at `origin`, with the step that gives it a token
 * only where the server needs one; null where the harness cannot fetch it from where the person
 * would have to.
 */
function pluginOf(
  id: string,
  row: PluginRow,
  slots: Slots,
  from: PluginsFrom,
  needsToken: boolean,
): Plugin | null {
  if ("url" in from && row.source === "local") return fromRepository(row, slots);
  if ("url" in from && row.httpsOnly && !from.url.startsWith("https://")) return null;
  const { source, fetch } = sourceOf(id, row, from);
  const line = (text: string) => filled(text, { ...slots, source });
  const give = needsToken && row.giveToken !== undefined ? [line(row.giveToken)] : [];
  return {
    install: [...fetch, line(row.install), ...give].join("\n"),
    remove: line(row.remove),
    ...offered(row.offer, line),
    adds_server: row.addsServer,
    ...(row.only === undefined ? {} : { only: line(row.only) }),
    ...(row.sends === undefined ? {} : { sends: line(row.sends) }),
  };
}

/** Where a client's own conversation id may arrive in a request's `_meta`: each harness's key. */
export const CONVERSATION_ID_KEYS = HARNESSES.flatMap((harness) =>
  harness.conversationIdKey === undefined ? [] : [harness.conversationIdKey],
);

/** The harnesses whose hooks say which conversation each of their calls belongs to. */
const SPOKEN_FOR = HARNESSES.flatMap((harness) =>
  harness.toolUseIdKey === undefined ? [] : [{ id: harness.id, key: harness.toolUseIdKey }],
);

/**
 * What a tool call gives a hook's word to be found by: the call's own id, where the request
 * carries one under a harness's key, whatever the client calls itself; null for a call that
 * carries none from a harness whose hooks speak for its calls; undefined for any other call, which
 * no hook speaks for.
 */
export function toolUseOf(
  clientName: string,
  meta: Readonly<Record<string, unknown>>,
): string | null | undefined {
  const ids = SPOKEN_FOR.map(({ key }) => meta[key]);
  const id = ids.find((value) => typeof value === "string" && value !== "");
  if (typeof id === "string") return id;
  const harness = harnessOfClient(clientName);
  return SPOKEN_FOR.some((spoken) => spoken.id === harness?.id) ? null : undefined;
}

/**
 * How the instruction file of the harness whose client gives this name is named to its agent: by
 * the command that prints its path where the harness has one, else by its path; null for a
 * harness the server does not know.
 */
export function instructionFileOf(clientName: string): string | null {
  const harness = harnessOfClient(clientName);
  if (harness?.instructionFileCommand !== undefined)
    return pathPrintedBy(harness.instructionFileCommand);
  return harness?.instructionFile ?? null;
}

/** The descriptor of this server as it is composed now, for the edition of that name. */
export async function capabilityDescriptor(
  edition: Pick<
    Edition,
    | "name"
    | "contact"
    | "loginPath"
    | "dashboard"
    | "personalData"
    | "billing"
    | "usage"
    | "reading"
    | "joinLink"
  >,
  app: App,
  ports: Pick<AppPorts, "embedder" | "runner" | "store">,
): Promise<CapabilityDescriptor> {
  const tools = app.tools.map((tool) => tool.name);
  const runner = ports.runner?.kind ?? "rules";
  return {
    edition: edition.name,
    contract_version: CONTRACT_VERSION,
    mcp_revisions: [...MCP_REVISIONS],
    features: {
      vector: ports.embedder !== null,
      tasks: tools.includes("claim_task"),
      brief: true,
      closing_note: true,
      billing: edition.billing !== undefined,
      usage: edition.usage !== undefined,
      reading: edition.reading !== undefined,
      // The reading of sessions by a model is a job of a server that has one.
      jobs: JOB_KINDS.filter((kind) => kind !== "digest" || runner !== "rules"),
    },
    model_runners: runner === "rules" ? [] : [runner],
    tools,
    prompts: Object.keys(PROMPT_DESCRIPTIONS),
    degraded: await degradedBy(ports),
    dashboard: wordsOf(edition),
    ...(edition.loginPath === undefined ? {} : { login_path: edition.loginPath }),
    ...(edition.contact === undefined ? {} : { contact: edition.contact }),
    data: {
      delete_account: edition.personalData !== undefined,
      leave_group: edition.joinLink !== undefined,
      backups: edition.personalData?.backups ?? LOCAL_BACKUPS,
      ...(edition.personalData?.kept === undefined
        ? {}
        : { also_kept: [...edition.personalData.kept] }),
    },
  };
}

/** The block an edition hands every harness: its own where it has one, else the open edition's. */
export function blockOf(edition: { readonly block?: string }): string {
  return edition.block ?? BLOCK_TEXT;
}

/**
 * Everything the Connect page shows, for a server reached at `origin` by someone who would get
 * its plugins from `plugins`; null where the server has none to give. `needsToken` says whether
 * what that person's harness is added with carries a token: the lines differ.  The token is never
 * among it.
 */
export function connectInfo(
  origin: string,
  plugins: PluginsFrom | null,
  needsToken: boolean,
  block: string = BLOCK_TEXT,
): ConnectInfo {
  const slots = slotsOf(origin);
  const command = (name: PromptName) => ({ name, description: PROMPT_DESCRIPTIONS[name] });
  const line = (text: string | undefined): string | undefined =>
    text === undefined ? undefined : filled(text, slots);
  const plugin = (id: string, row: PluginRow | undefined) =>
    row === undefined || plugins === null
      ? undefined
      : (pluginOf(id, row, slots, plugins, needsToken) ?? undefined);
  return {
    mcp_url: `${origin}/mcp`,
    server_name: SERVER_NAME,
    needs_token: needsToken,
    token_env: TOKEN_ENV,
    token_command: OPEN_DASHBOARD_WORDS.token_command,
    commands: { setup: command("setup"), activate: command("activate") },
    block: fenced(block),
    harnesses: HARNESSES.map((harness) => ({
      id: harness.id,
      name: harness.name,
      plugin: plugin(harness.id, harness.plugin),
      add: filled(needsToken ? harness.addWithToken : harness.add, slots),
      add_kind: harness.addKind,
      add_where: harness.addWhere,
      remove: line(harness.remove),
      setup: line(harness.setup),
      activate: line(harness.activate),
      note: line(
        [harness.note, needsToken ? harness.tokenNote : undefined]
          .filter((text) => text !== undefined)
          .join(" ") || undefined,
      ),
      more: line(harness.more),
      known: harness.known,
      instruction_file: harness.instructionFile,
      instruction_file_command: harness.instructionFileCommand,
      approve: harness.approve && {
        once: filled(harness.approve.once, slots),
        file: filled(harness.approve.file, slots),
        setting: filled(harness.approve.setting, slots),
        says: filled(harness.approve.says, slots),
        once_says: filled(harness.approve.onceSays, slots),
      },
    })),
  };
}

/** Said of a harness whose sign-in nobody has run. */
const SIGN_IN_NOT_TRIED = "We have not tried signing in from this harness yet.";

/**
 * A harness's plugin for a server whose harnesses sign in to it, and how the plugin has its person
 * sign in where that differs from the row's own; null where the harness would not fetch it. One
 * that adds neither server nor block is the same for every server: the repository's, which needs
 * no address of ours.
 */
function signedInPlugin(
  row: PluginRow,
  origin: string,
  slots: Slots,
): { plugin: Plugin; signIn?: string } | null {
  if (row.signedIn === undefined) {
    const plugin =
      row.source === "local" && row.tokenOnly !== true ? fromRepository(row, slots) : null;
    return plugin === null ? null : { plugin };
  }
  if (row.httpsOnly && !origin.startsWith("https://")) return null;
  const { install, update, remove, replaces, takeOut, ifStuck, signIn } = row.signedIn;
  return {
    plugin: {
      install: filled(install, slots),
      update: filled(update ?? install, slots),
      remove: filled(remove, slots),
      replaces: filled(replaces, slots),
      take_out: filled(takeOut, slots),
      if_stuck: filled(ifStuck, slots),
      ...offered(row.offer, (text) => filled(text, slots), row.signedIn.about),
      adds_server: true,
    },
    ...(signIn === undefined ? {} : { signIn: filled(signIn, slots) }),
  };
}

/**
 * The answer for an edition whose harnesses sign in themselves: it names no variable and no
 * command for a token, and each harness says how its person signs in. What a row's `known` cites
 * was run against a server that asked for no sign-in, so it is left out, and the row says how its
 * sign-in is known instead, where that has been run.
 */
export function withoutToken(info: ConnectInfo): ConnectInfo {
  const named = { ...info };
  delete named.token_env;
  delete named.token_command;
  const origin = info.mcp_url.slice(0, -"/mcp".length);
  named.harnesses = info.harnesses.map((harness) => {
    const row = HARNESSES.find((known) => known.id === harness.id);
    const slots = {
      ...slotsOf(origin),
      marketplace: `${origin}${PLUGINS_PATH}/marketplace.json`,
      zip: `${origin}${PLUGINS_PATH}/${harness.id}.zip`,
    };
    const signing: ConnectHarness = {
      ...harness,
      sign_in: row?.signIn === undefined ? SIGN_IN_NOT_TRIED : filled(row.signIn, slots),
    };
    delete signing.known;
    delete signing.plugin;
    const own = row?.plugin === undefined ? null : signedInPlugin(row.plugin, origin, slots);
    if (own !== null) {
      signing.plugin = own.plugin;
      if (own.signIn !== undefined) signing.sign_in = own.signIn;
    }
    if (row?.signInKnown !== undefined) signing.known = row.signInKnown;
    return signing;
  });
  return named;
}
