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
import { embeddingState } from "./embedding.ts";
import { CLAUDE_CODE_TELLING, type Telling } from "./telling.ts";

/** Claude Code, as its MCP client names itself: the harness whose hooks the server answers. */
export const CLAUDE_CODE = "claude-code";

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

/**
 * A harness's plugin, as the lines that install it and take it out again. Slots, besides the
 * ones every line has: `{source}`, where the harness installs it from, and `{origin}`, the
 * server's address.
 */
interface PluginRow {
  /**
   * How the harness takes it: from the marketplace file of the folder of plugins (served, with
   * each plugin as a zip, from an address), or as one plugin's folder, which from an address is
   * fetched as its zip and unpacked first. The plugin's folder, and its zip, are named by the
   * harness's id.
   */
  readonly source: "marketplace" | "folder";
  readonly install: string;
  /** The line that gives it the token, added where the server needs one. */
  readonly giveToken?: string;
  readonly remove: string;
  /** Whether installing it adds the server too. */
  readonly addsServer: boolean;
  /** Whether the harness fetches it from an address only over TLS. */
  readonly httpsOnly: boolean;
  /**
   * The lines for a server its harnesses sign in to, whose plugin (`signed-in-plugins.ts`) is
   * made by the server and installed from its address alone: the one line, its update, how it is
   * taken out (signing out first), and what is said before it is pasted: to whoever already has
   * one, the line that takes it out (`takeOut`, in two sentences with `replaces`), and after it
   * what to do on the messages a paste without that gives (`ifStuck`). The lines say `{marketplace}`
   * and `{zip}` for the addresses that are served (`PLUGINS_PATH`). The names stay the server's
   * own, so the harness's one uketsugi is replaced and never added to. What stands beside or hides
   * what differs by address and scope and changes with the harness's versions: none of it is said.
   */
  readonly signedIn?: {
    readonly install: string;
    /** Left out where the install line is also the update. */
    readonly update?: string;
    readonly remove: string;
    /** The two sentences before the line, which ask the new nothing: do you have one already, then take it out first. */
    readonly replaces: string;
    /** The line that takes out every way an earlier one came, which says "not found" of what was never there. */
    readonly takeOut: string;
    /** What the harness says to a paste made without it, and what to do. */
    readonly ifStuck: string;
    /** How it is signed in to, where the install line starts that: said in place of the row's own. */
    readonly signIn?: string;
  };
}

interface Harness {
  /** The name its MCP client gives on a call, and its key on the Connect page. */
  readonly id: string;
  readonly name: string;
  /** What adds the server where it takes no token: a shell command, the URL itself, or the text of a file. Slots: `{name}`, `{url}`. */
  readonly add: string;
  /**
   * What adds it where every caller must send a token. Slots as `add`, and the variable that
   * holds the token: `{token}` where a shell reads it, `{tokenVar}` its name alone.
   */
  readonly addWithToken: string;
  readonly addKind: "command" | "url" | "file";
  /** For a file: which file the text goes in and where in it, as a sentence that `add` follows. */
  readonly addWhere?: string;
  /** What takes the server out again, for a command. */
  readonly remove?: string;
  /** What its person types to run set-up and to use memory in one session; absent where it offers no server commands. */
  readonly setup?: string;
  readonly activate?: string;
  /** One line on anything it does differently, and one said only where this server needs a token. */
  readonly note?: string;
  /** What most people never need: said apart, so that `note` holds only what a person does. */
  readonly more?: string;
  readonly tokenNote?: string;
  /** How this row is known: run here on a named version, a dated documentation page, or not established. */
  readonly known: string;
  /** Where the server asks people to sign in from their harness: what they do once it is added. Absent where nobody has run it. */
  readonly signIn?: string;
  /** How that is known, said instead of `known`, whose runs were against a server that asked for no sign-in. */
  readonly signInKnown?: string;
  /** The user-level instruction file the block goes in, where the server knows it: the place it usually is. */
  readonly instructionFile?: string;
  /**
   * A shell command that prints that file's path in the harness's own environment, for a harness
   * whose file is not always in the usual place. Its agent runs it instead of working the path out.
   */
  readonly instructionFileCommand?: string;
  /** Where its own conversation id arrives in a request's `_meta`, if it sends one. */
  readonly conversationIdKey?: string;
  /**
   * Where the id of a tool call arrives in a request's `_meta`, for a harness whose hook says
   * which conversation each call belongs to before the call is made (`tool-uses.ts`).
   */
  readonly toolUseIdKey?: string;
  /** Its plugin, where it has one. */
  readonly plugin?: PluginRow;
  /**
   * What the server needs to know to tell its person something at the end of a turn, for a harness
   * whose hook can (`telling.ts`).
   */
  readonly telling?: Telling;
}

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
  if (row.source === "marketplace") {
    const source = "folder" in from ? word(from.folder) : `${from.url}/marketplace.json`;
    return { source, fetch: [] };
  }
  if ("folder" in from) return { source: word(`${from.folder}/${id}`), fetch: [] };
  const folder = `${PLUGIN_NAME}-${id}`;
  const zip = `${folder}.zip`;
  const fetch = [`curl -fsSL ${from.url}/${id}.zip -o ${zip}`, `unzip -o ${zip} -d ${folder}`];
  return { source: folder, fetch };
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
  if ("url" in from && row.httpsOnly && !from.url.startsWith("https://")) return null;
  const { source, fetch } = sourceOf(id, row, from);
  const line = (text: string) => filled(text, { ...slots, source });
  const give = needsToken && row.giveToken !== undefined ? [line(row.giveToken)] : [];
  return {
    install: [...fetch, line(row.install), ...give].join("\n"),
    remove: line(row.remove),
    adds_server: row.addsServer,
  };
}

/** How a person signs in from Antigravity; `listed` is how its `/mcp` list names the server. */
const antigravitySignIn = (listed: string) =>
  `In Antigravity, type \`/mcp\`, choose ${listed}, then choose Authenticate. Your browser opens so that you can sign in; where none opens, it prints the address to open anywhere. When you have signed in, a page of Antigravity's shows a code: paste it where Antigravity asks for it.`;

export const HARNESSES: readonly Harness[] = [
  {
    id: CLAUDE_CODE,
    name: "Claude Code",
    add: "claude mcp add --transport http --scope user {name} {url}",
    addWithToken:
      'claude mcp add --transport http --scope user {name} {url} --header "Authorization: Bearer {token}"',
    addKind: "command",
    remove: "claude mcp remove {name} -s user",
    // An interactive session lists a server's prompts as /{name}:setup and /{name}:activate
    // (`ACCEPTANCE-1.md`, `recommendations-round-2.md`); `claude -p` takes them only as the
    // mcp__ form, which the note gives.
    setup: "/{name}:setup",
    activate: "/{name}:activate",
    signIn:
      "In Claude Code, type `/mcp`, choose {name}, then choose Authenticate. Your browser opens: sign in there. Where no browser opens (a remote machine, a container), Claude Code prints an address: open that address in a browser on any machine and sign in. The browser then ends at a page that cannot be reached: that is expected. Copy the whole address from the browser's address bar and paste it into Claude Code, where it asks for it.",
    // The hosted server's own sign-in run (the hosted-signin lane): the command line's login, not the menu.
    signInKnown:
      "run here: Claude Code 2.1.358 signed in to a server of this kind with `/mcp`, Authenticate, the provider's page and the address pasted back, and a session then called its tools",
    more: `\`claude -p\` refuses every call to the server until its tools are allowed: add --allowedTools mcp__{name} (with the plugin, mcp__plugin_{plugin}_{name}). There its commands are /mcp__{name}__setup and /mcp__{name}__activate. Type set-up in an interactive session: with \`claude -p\` nobody is there to allow the edit of the file.`,
    known:
      "run here: Claude Code 2.1.325 takes the address alone from a server that needs no token, and both commands were typed in a session",
    instructionFile: "~/.claude/CLAUDE.md",
    // Claude Code keeps its configuration, this file included, in the folder CLAUDE_CONFIG_DIR
    // names where that is set, and under the home it runs in, whichever that is.
    instructionFileCommand: 'echo "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/CLAUDE.md"',
    toolUseIdKey: "claudecode/toolUseId",
    telling: CLAUDE_CODE_TELLING,
    // The plugin brings the server, the block and the brief at the start of every session, and
    // leaves each session's note. Claude Code fetches a plugin from a server only as a zip over
    // TLS; from a folder it reads the files where they are. The token goes in on standard input:
    // on a command line every user of the machine could read it.
    plugin: {
      source: "marketplace",
      install: "claude plugin install {plugin} --marketplace {source} --config url={origin}",
      giveToken: `printf '{"token":"%s"}' "{token}" | claude plugin configure {plugin}@{plugin} --values-stdin`,
      remove: "claude plugin marketplace remove {plugin}",
      addsServer: true,
      httpsOnly: true,
      signedIn: {
        install:
          "claude plugin install {plugin} --marketplace {marketplace} && claude mcp login plugin:{plugin}:{name}",
        update: "claude plugin update {plugin}@{plugin}",
        // Without the sign-out the harness keeps the sign-in of the server it no longer has.
        remove:
          "claude mcp logout plugin:{plugin}:{name}; claude plugin marketplace remove {plugin}",
        signIn:
          "The line ends by signing you in: your browser opens, and you sign in there. Where no browser opens (a remote machine, a container), Claude Code prints an address: open it in a browser on any machine and sign in. The browser then ends at a page that cannot be reached: that is expected. Copy the whole address from the browser's address bar and paste it into Claude Code, where it asks for it. If you did not finish, run `claude mcp login plugin:{plugin}:{name}` again.",
        replaces:
          "Do you already have {name} in Claude Code, from a plugin or added by hand? Then take it out first with this line (it says not found of what you never had).",
        takeOut: "claude mcp remove {name}; claude plugin marketplace remove {plugin}",
        ifStuck:
          'If you pasted the line without taking it out and Claude Code answered `No MCP server named "plugin:{plugin}:{name}"` or `Cannot add marketplace "{plugin}"`, you had one already: run the take-out line above, then the install line again. If the take-out line lists more than one place, run each line it prints.',
      },
    },
  },
  {
    id: "antigravity",
    name: "Antigravity",
    add: "agy mcp add {name} {url}",
    // Antigravity writes the file that holds the token for every account of the machine to
    // read, so the second line closes it. It stays closed until Antigravity next rewrites it.
    addWithToken:
      'agy mcp add --header "Authorization: Bearer {token}" {name} {url}\nchmod 600 ~/.gemini/config/mcp_config.json',
    addKind: "command",
    remove: "agy mcp remove {name}",
    signIn: antigravitySignIn("{name}"),
    signInKnown:
      "run here: Antigravity 1.5.11 signed in to a server of this kind with `/mcp`, Authenticate, the provider's page and the code pasted back, and a session then called its tools",
    // It lists no server's prompts, so there is nothing to type: the block is put in the file by hand.
    more: "At the first call of each tool Antigravity asks \"Allow calling this tool?\": it asks once for each tool, so answer the third choice, which keeps the answer (it is saved in Antigravity's settings), and it does not ask again. `agy mcp list` says `enabled` of a server it could not reach or that refused it; the dashboard's Connect page lists the sessions that reached the server.",
    known:
      "run here: Antigravity 1.5.9 takes the address with `agy mcp add`, and a session then called the server's tools",
    instructionFile: "~/.gemini/GEMINI.md",
    conversationIdKey: "antigravity.google/conversation_id",
    // The plugin is the block, as a rule that is always on. Antigravity installs one from a folder.
    plugin: {
      source: "folder",
      install: "agy plugin install {source}",
      remove: "agy plugin uninstall {plugin}",
      addsServer: false,
      httpsOnly: false,
      signedIn: {
        install:
          "d=$(mktemp -d) && curl -fsSL {zip} -o $d/p.zip && unzip -q $d/p.zip -d $d/{plugin} && agy plugin install $d/{plugin}",
        remove: "agy plugin uninstall {plugin}",
        // The plugin's server is listed as `{plugin}_{name}`, where one added by hand is `{name}`.
        signIn: antigravitySignIn("`{plugin}_{name}` (the list shows it so)"),
        replaces:
          'Do you already have {name} in Antigravity, added by hand or from a plugin? Then take it out first with this line (it answers "Uninstalled" even of what you never had).',
        takeOut: "agy mcp remove {name}; agy plugin uninstall {plugin}",
        ifStuck:
          "If you pasted the line without taking it out and `/mcp` lists two, `{name}` and `{plugin}_{name}`, you had one already: run the take-out line above, then the install line again.",
      },
    },
  },
  {
    id: "codex",
    name: "Codex",
    add: "codex mcp add {name} --url {url}",
    // Codex is told the name of the variable and reads the token from it each time it starts.
    addWithToken: "codex mcp add {name} --url {url} --bearer-token-env-var {tokenVar}",
    addKind: "command",
    // What it stores is the variable's name, not the token (seen, 0.172.0): a terminal where the variable is not set has no tools.
    tokenNote:
      "Codex stores the name of the variable, not the token, and reads the token from it each time it starts: a new terminal, or a restart, where {tokenVar} is not set has no uketsugi tools. Put the export line in your shell's startup file. After `ukt token --rotate` it needs only the new token in the variable.",
    remove: "codex mcp remove {name}",
    // Codex lists none of a server's prompts as commands (seen in its interactive form, 0.172.0), so
    // nothing is typed: the block is put in the file by hand. It reads that file at the start of a session.
    instructionFile: "~/.codex/AGENTS.md",
    note: 'If CODEX_HOME is set, AGENTS.md and config.toml are in the folder it names. At the first call of each tool Codex asks "Allow the {name} MCP server to run tool": it asks once for each tool, so answer the third choice, "Always allow", which keeps the answer (it is saved in config.toml), and it does not ask again.',
    // `codex exec` asks nobody, so a tool with no saved answer is refused.
    more: '`codex exec` has nobody to ask, so it refuses every tool that has no saved answer until `default_tools_approval_mode = "approve"` stands under `[mcp_servers.{name}]` in config.toml (~/.codex/config.toml, or in the folder CODEX_HOME names).',
    known:
      "run here: Codex 0.172.0 stores the address with `codex mcp add`, sessions (interactive and `codex exec`) then called the server's tools, read the block from $CODEX_HOME/AGENTS.md, and used facts that Claude Code, Antigravity and Codex had recorded, and took up and closed tasks that Claude Code had recorded; its interactive form offers no server command to type, and asks before the first call of each tool",
  },
  {
    id: "vscode",
    name: "VS Code",
    add: `code --add-mcp '{"name":"{name}","type":"http","url":"{url}"}'`,
    // In double quotes, so that the shell puts the token in.
    addWithToken: String.raw`code --add-mcp "{\"name\":\"{name}\",\"type\":\"http\",\"url\":\"{url}\",\"headers\":{\"Authorization\":\"Bearer {token}\"}}"`,
    addKind: "command",
    known:
      "run here: VS Code 1.146.0 adds the server to its user profile with `code --add-mcp`; the line that carries a token was not run, and no session was started",
  },
  {
    id: "cursor",
    name: "Cursor",
    add: '"{name}": {"url": "{url}"}',
    addWithToken: '"{name}": {"url": "{url}", "headers": {"Authorization": "Bearer <your token>"}}',
    addKind: "file",
    addWhere:
      'Cursor has no command that adds a server. In ~/.cursor/mcp.json, under "mcpServers", add:',
    note: "Its agent asks you to approve the server before it uses it.",
    tokenNote: "Put your token in place of <your token>; that line was not run here.",
    known:
      "run here: Cursor's agent 2025.11.25 reads the server from ~/.cursor/mcp.json and asks for it to be approved; no session was started",
  },
  {
    id: "other",
    name: "Another client",
    add: "{url}",
    addWithToken: "{url}",
    addKind: "url",
    note: "Any client that takes a remote MCP server by its URL: add this one under the name {name}.",
    tokenNote: 'Send the token as the header "Authorization: Bearer" and the token.',
    known: "not established: no other client was tried",
  },
];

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
  return SPOKEN_FOR.some((harness) => harness.id === clientName) ? null : undefined;
}

/**
 * How the instruction file of the harness whose client gives this name is named to its agent: by
 * the command that prints its path where the harness has one, else by its path; null for a
 * harness the server does not know.
 */
export function instructionFileOf(clientName: string): string | null {
  const harness = HARNESSES.find((known) => known.id === clientName);
  if (harness?.instructionFileCommand !== undefined)
    return pathPrintedBy(harness.instructionFileCommand);
  return harness?.instructionFile ?? null;
}

/**
 * What an embedding model's state leaves incomplete: `no_model`, `embedder_unavailable` (it did not
 * load), `embedder_loading`, and `embedder_not_the_stores`: the store's vectors were made by
 * another model (a server of another model took it later), so this server's vector search is off.
 */
async function degradedBy(ports: Pick<AppPorts, "embedder" | "store">): Promise<string[]> {
  const state = embeddingState(ports.embedder);
  const left = { none: "no_model", failed: "embedder_unavailable", loading: "embedder_loading" };
  if (state !== "loaded") return [left[state]];
  const recorded = await ports.store.jobs.embeddingModel();
  return recorded !== null && recorded !== ports.embedder?.model ? ["embedder_not_the_stores"] : [];
}

/** The descriptor of this server as it is composed now, for the edition of that name. */
export async function capabilityDescriptor(
  edition: Pick<
    Edition,
    "name" | "contact" | "loginPath" | "dashboard" | "personalData" | "billing" | "usage"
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
    })),
  };
}

/** Said of a harness whose sign-in nobody has run. */
const SIGN_IN_NOT_TRIED = "We have not tried signing in from this harness yet.";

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
    const plugin = row?.plugin;
    // The plugin of the server's own address, and none where the harness would not fetch it from there.
    if (plugin?.signedIn !== undefined && !(plugin.httpsOnly && !origin.startsWith("https://"))) {
      const { install, update, remove, replaces, takeOut, ifStuck, signIn } = plugin.signedIn;
      if (signIn !== undefined) signing.sign_in = filled(signIn, slots);
      signing.plugin = {
        install: filled(install, slots),
        update: filled(update ?? install, slots),
        remove: filled(remove, slots),
        replaces: filled(replaces, slots),
        take_out: filled(takeOut, slots),
        if_stuck: filled(ifStuck, slots),
        adds_server: true,
      };
    }
    if (row?.signInKnown !== undefined) signing.known = row.signInKnown;
    return signing;
  });
  return named;
}
