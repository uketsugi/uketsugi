/**
 * What the server knows of each harness, one row each: how it is added, where its block goes, what
 * it asks and what was seen of it. The page, `ukt doctor` and the prompts are all made from these
 * rows (`connect.ts`).
 */
import { allTold, ANTIGRAVITY_SIGNED_IN, PLUGIN_WORDS, turnsOfPlugin } from "@uketsugi/contracts";
import { CLAUDE_CODE_TELLING, type Telling } from "./telling.ts";

/** Where Codex's plugin is in the public repository: the one place the install line and the repository's marketplace file (`.agents/plugins/marketplace.json`) both name. */
export const CODEX_PLUGIN_FOLDER = "packages/server/plugins/codex";
/** Where Grok's plugin is in the public repository, as `CODEX_PLUGIN_FOLDER` is Codex's: its marketplace file (`.grok-plugin/marketplace.json`) names it. */
export const GROK_PLUGIN_FOLDER = "packages/server/plugins/grok";

/**
 * What `grok -p` is allowed in a run with nobody at the terminal: this server's tools, and the two
 * commands our block asks an agent to run (`git remote get-url origin`, `uname -n`). Grok ends the
 * whole run at the first command outside the list. A `Bash(...)` rule is a prefix, with no word
 * boundary and no look at a redirection, so nothing wider than the block's own commands is
 * printed: a rule for `cat`, `echo` or `git diff` admits `cat a > f` and `git diff --output=f`.
 */
export const GROK_ALLOW_COMMANDS = ["git remote get-url origin", "uname -n"] as const;
const GROK_ALLOW = [
  "--allow 'MCPTool({name}__*)'",
  ...GROK_ALLOW_COMMANDS.map((command) => `--allow 'Bash(${command})'`),
].join(" ");

/** Claude Code, as its MCP client names itself: the harness whose hooks the server answers. */
export const CLAUDE_CODE = "claude-code";

/**
 * A harness's plugin, as the lines that install it and take it out again. Slots, besides the
 * ones every line has: `{source}`, where the harness installs it from, and `{origin}`, the
 * server's address.
 */
export interface PluginRow {
  /**
   * How the harness takes it: from the marketplace file of the folder of plugins (served, with
   * each plugin as a zip, from an address), or as one plugin's folder, which from an address is
   * fetched as its zip and unpacked first. The plugin's folder, and its zip, are named by the
   * harness's id. `local`: a marketplace of its own that the harness reads from a folder and not
   * from an address, so that a person on another machine has none.
   */
  readonly source: "marketplace" | "folder" | "local";
  readonly install: string;
  /**
   * For a `local` plugin, the line that installs it on a machine that has no folder of the server's:
   * from our public repository, which holds a marketplace file of its own at its root for it
   * (`.agents/plugins/marketplace.json`, beside the plugin's folder, which it names), and the line
   * that updates it, which needs the marketplace upgraded first: an add alone installs the copy Codex holds.
   */
  readonly fromRepository?: { readonly install: string; readonly update: string };
  /** The line that gives it the token, added where the server needs one. */
  readonly giveToken?: string;
  readonly remove: string;
  /**
   * What its person is told and asked before it is installed, by set-up and by the `setup` prompt,
   * and how to see that it is there already: the command that lists the harness's plugins, and
   * what this one is called in the list.
   */
  readonly offer?: { readonly about: string; readonly list: string; readonly listedAs: string };
  /** Whether installing it adds the server too. */
  readonly addsServer: boolean;
  /**
   * Where it adds neither the server nor the block, what it does and what it needs of the person,
   * said before its lines and after the steps that add the server and put the block in place.
   */
  readonly only?: string;
  /** Where it puts the block in place and does more: what it sends, said after its lines. */
  readonly sends?: string;
  /**
   * Whether it works only where the harness sends a token that the person holds, which a server
   * whose harnesses sign in to it does not give: its hook has no sign-in to send, so that edition
   * lists no such plugin.
   */
  readonly tokenOnly?: true;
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

export interface Harness {
  /** Its key on the Connect page, and the name its MCP client gives on a call unless `client` says another. */
  readonly id: string;
  /** What its MCP client calls itself where that is not `id`: the name, or what every name begins with where it carries more (Grok's holds the name the server was added under). */
  readonly client?: string | { readonly prefix: string };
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
   * Whether its whole run ends at a command nobody allowed, when nobody is at the terminal. What a
   * result gives its agent to run is then made of the commands it runs unasked, and of no other.
   */
  readonly endsAtCommand?: true;
  /**
   * How to allow this server's tools beforehand, for a harness whose add command has no option for
   * it: `once`, a whole command for one run that touches no file, and `onceSays` what it allows;
   * `file` and `setting`, what a person writes in the harness's settings file with their own editor
   * to allow them for good, and `says` what that allows. No line of ours edits that file: a shell line cannot read TOML. Slots as `add`.
   */
  readonly approve?: {
    readonly once: string;
    /** Where the setting goes, and what to do where the file already has the heading or the setting. */
    readonly file: string;
    readonly setting: string;
    readonly says: string;
    /** What the command allows: said as it is, where it allows more than the server's tools. */
    readonly onceSays: string;
  };
  /**
   * What the server needs to know to tell its person something at the end of a turn, for a harness
   * whose hook can (`telling.ts`).
   */
  readonly telling?: Telling;
  /** How many characters of the handshake's text the harness keeps; `UNKNOWN_ROOM` where it is not known. */
  readonly room?: number;
  /** Seen to show the person a question from the server and send their answer back: only such a harness is asked one. */
  readonly asksPerson?: true;
}

/** The room of a harness the server has no figure for. */
export const UNKNOWN_ROOM = 250;

/** How many characters of the handshake's text the harness whose client is named `clientName` keeps. */
export function roomOf(clientName: string): number {
  return harnessOfClient(clientName)?.room ?? UNKNOWN_ROOM;
}

/**
 * The names of the harnesses whose room holds at least one wish line after the usual text: the
 * rest, Codex and every harness without a row among them, are told no wish.
 */
export function harnessesWithRoom(): string[] {
  const one = [{ day: "2026-01-01", claim: "x" }];
  return HARNESSES.filter((harness) => allTold(one, harness.room ?? UNKNOWN_ROOM)).map(
    (harness) => harness.name,
  );
}

/** Whether the harness whose client is named `clientName` is one that is asked a question. */
export function asksPerson(clientName: string): boolean {
  return harnessOfClient(clientName)?.asksPerson === true;
}

/** The harness whose MCP client calls itself `clientName`; undefined for a client nobody knows. */
export function harnessOfClient(clientName: string): Harness | undefined {
  return HARNESSES.find((harness) => {
    const client = harness.client ?? harness.id;
    return typeof client === "string"
      ? client === clientName
      : clientName.startsWith(client.prefix);
  });
}

/** How a person signs in from Antigravity; `listed` is how its `/mcp` list names the server. */
const antigravitySignIn = (listed: string) =>
  `In Antigravity, type \`/mcp\`, choose ${listed}, then choose Authenticate. Your browser opens so that you can sign in; where none opens, it prints the address to open anywhere. When you have signed in, a page of Antigravity's shows a code: paste it where Antigravity asks for it. ${ANTIGRAVITY_SIGNED_IN}`;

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
    // Seen in 2.1.358: it keeps 4,096 characters of what a server says of itself, and shows a question (`facts-at-start`, `rule-3.txt`).
    room: 4096,
    asksPerson: true,
    // The plugin brings the server, the block and the brief at the start of every session, and
    // leaves each session's note. Claude Code fetches a plugin from a server only as a zip over
    // TLS; from a folder it reads the files where they are. The token goes in on standard input:
    // on a command line every user of the machine could read it.
    plugin: {
      source: "marketplace",
      install: "claude plugin install {plugin} --marketplace {source} --config url={origin}",
      giveToken: `printf '{"token":"%s"}' "{token}" | claude plugin configure {plugin}@{plugin} --values-stdin`,
      remove: "claude plugin marketplace remove {plugin}",
      offer: {
        about: PLUGIN_WORDS,
        list: "claude plugin list",
        listedAs: "{plugin}@{plugin}",
      },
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
    // Seen on the wire in 1.5.11: `clientInfo.name`, and the conversation's id in the `_meta` of every call, which is the id its hooks are given.
    client: "antigravity-client",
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
      sends: `It also leaves the server your session's last message at the end of each turn as a closing note, which the next session in the project is shown. ${turnsOfPlugin("Antigravity")} Its hooks read the server's address and token from the server you added to Antigravity, named {name}. ${ANTIGRAVITY_SIGNED_IN}`,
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
    // Seen on the wire in 0.172.0: `clientInfo.name`, and `threadId` in the `_meta` of every call.
    client: "codex-mcp-client",
    room: 250,
    conversationIdKey: "threadId",
    name: "Codex",
    add: "codex mcp add {name} --url {url}",
    // Codex is told the name of the variable and reads the token from it each time it starts.
    addWithToken: "codex mcp add {name} --url {url} --bearer-token-env-var {tokenVar}",
    addKind: "command",
    // What it stores is the variable's name, not the token (seen, 0.172.0): a terminal where the variable is not set has no tools.
    // Seen at its terminal: a warning under the prompt, which `f2` opens. `codex exec` says nothing.
    tokenNote:
      "Codex stores the name of the variable, not the token, and reads the token from it each time it starts: a new terminal, or a restart, where {tokenVar} is not set has no uketsugi tools. At its terminal Codex says so in a warning under the prompt (f2 opens it: \"Environment variable {tokenVar} for MCP server '{name}' is not set\"); `codex exec` says nothing. Put the export line in your shell's startup file. After `ukt token --rotate` it needs only the new token in the variable. Where Codex refuses the token and our plugin is not there to say so, it shows only its own words, that the server is not logged in and `codex mcp login {name}` signs it in: that fails on a server that takes a token (seen, 0.172.0: a 404 when it registers). Run `ukt token`, put the token in {tokenVar}, and start Codex again.",
    remove: "codex mcp remove {name}",
    // Codex lists none of a server's prompts as commands (seen in its interactive form, 0.172.0), so
    // nothing is typed: the block is put in the file by hand. It reads that file at the start of a session.
    instructionFile: "~/.codex/AGENTS.md",
    note: 'If CODEX_HOME is set, AGENTS.md and config.toml are in the folder it names. At the first call of each tool Codex asks "Allow the {name} MCP server to run tool": it asks once for each tool, so answer the third choice, "Always allow", which keeps the answer (it is saved in config.toml), and it does not ask again.',
    // `codex exec` asks nobody, so a tool with no saved answer is refused.
    more: '`codex exec` has nobody to ask, so it refuses every tool that has no saved answer until `default_tools_approval_mode = "approve"` stands under `[mcp_servers.{name}]` in config.toml (~/.codex/config.toml, or in the folder CODEX_HOME names).',
    // `codex mcp add` has no option for it (0.172.0), nor has any other command of Codex's that writes config.toml.
    approve: {
      once: `codex exec -c 'mcp_servers.{name}.default_tools_approval_mode="approve"' "We are planning the trip with Ana. Which day should we fly home?"`,
      file: "In `config.toml` (in `~/.codex`, or in the folder CODEX_HOME names), under the `[mcp_servers.{name}]` heading that `codex mcp add` wrote, add this line with your own editor. Where the heading already has a `default_tools_approval_mode`, change its value and add no second one: a file with the key twice cannot be read.",
      setting: 'default_tools_approval_mode = "approve"',
      says: "It lets Codex use this server's tools without asking, in every run, so that a run with nobody at the terminal reaches the memory. It names this server's tools and nothing else: other servers and shell commands are asked about as before.",
      onceSays:
        "This command lets Codex use this server's tools without asking, for that run, and nothing else: other servers and shell commands are asked about as before.",
    },
    // The plugin holds hooks, and neither the block nor the server: Codex drops the person's
    // trust in a plugin whose folder changes, and a session that has lost it must still reach the memory.
    plugin: {
      source: "local",
      install: "codex plugin marketplace add {source} && codex plugin add {plugin}@{plugin}",
      // Codex takes a marketplace only from a folder or a Git repository (seen, 0.172.0), and the sparse paths keep it to the marketplace file and the plugin's folder.
      fromRepository: {
        install: `codex plugin marketplace add uketsugi/uketsugi --sparse .agents --sparse ${CODEX_PLUGIN_FOLDER} && codex plugin add {plugin}@{plugin}`,
        update: "codex plugin marketplace upgrade {plugin} && codex plugin add {plugin}@{plugin}",
      },
      remove: "codex plugin remove {plugin}@{plugin} && codex plugin marketplace remove {plugin}",
      addsServer: false,
      httpsOnly: false,
      only: `It leaves the server your session's last message at the end of each turn as a closing note, which the next session in the project is shown. ${turnsOfPlugin("Codex")} Add the server and put the block in place first, and keep the server named {name}. Codex asks once whether to trust the plugin's hook, at its next start or in \`/hooks\`; until you say yes, sessions still use the memory and only the note is missing. From the public repository the line works once the repository holds the marketplace file for it: where Codex answers "marketplace root does not contain a supported manifest", it does not yet, and nothing else depends on the plugin. docs/agents.md, under The Codex plugin, has the rest.`,
    },
    // `codex mcp add` finds that the server asks for a sign-in and starts it (seen, 0.172.0, against a stand-in provider).
    signIn:
      'The line above starts the sign-in itself: Codex prints an address, you open it in your browser and sign in there, and Codex says "Successfully logged in". Where no browser opens on that machine (a remote machine, a container), run `codex mcp login --no-browser {name}` instead: open the address it prints in a browser on any machine and sign in; the browser then ends at a page that cannot be reached, which is expected; copy the whole address from the browser\'s address bar and paste it where Codex asks for it. Codex renews the sign-in by itself. To sign in again, run `codex mcp login {name}`; under its prompt Codex warns that the server is not logged in, and gives that line, when it is needed. To sign out, run `codex mcp logout {name}`: on a machine with no keyring (a container, say) that fails with "failed to delete OAuth tokens from keyring", and the way out is to put `mcp_oauth_credentials_store = "file"` at the top of config.toml first.',
    signInKnown:
      "run here: Codex 0.172.0 added the address of a server of this kind and signed in with the provider's page (by itself, and with --no-browser and the address pasted back), a session then called the server's tools, Codex renewed the sign-in by itself when the token had run out and in a later process, `codex mcp logout` signed it out with the file store and failed without a keyring, its terminal form said \"not logged in\" where there was no sign-in, and the plugin installed from a Git repository sent its Stop hook to the server over the sign-in. Not run: a machine with a keyring, and a browser that Codex opens itself",
    known:
      "run here: Codex 0.172.0 stores the address with `codex mcp add`, sessions (interactive and `codex exec`) then called the server's tools, read the block from $CODEX_HOME/AGENTS.md, and used facts that Claude Code, Antigravity and Codex had recorded, and took up and closed tasks that Claude Code had recorded; its interactive form offers no server command to type, and asks before the first call of each tool",
  },
  {
    // Grok's MCP client names itself `grok-shell-<the name the server was added under>`, so, as
    // Codex's, this id is not that name. Its calls carry no id of conversation or call.
    id: "grok",
    client: { prefix: "grok-shell-" },
    endsAtCommand: true,
    room: 2048,
    name: "Grok",
    add: "grok mcp add {name} {url}",
    // Grok keeps the text it is given and fills `${VAR}` in a header when it starts, so the single quotes keep the token out of its file.
    addWithToken: "grok mcp add {name} {url} --header 'Authorization: Bearer ${{tokenVar}}'",
    addKind: "command",
    tokenNote:
      "Grok keeps the variable's name, not the token, in its config.toml and reads the token from it each time it starts: a terminal where {tokenVar} is not set is refused by the server (401) and has no uketsugi tools. Put the export line in your shell's startup file. After `ukt token --rotate` it needs only the new token in the variable.",
    remove: "grok mcp remove {name}",
    // Grok lists none of a server's prompts as commands (seen, terminal, 1.0.77): the block is put in the file by hand.
    instructionFile: "~/.grok/rules/uketsugi.md",
    note: 'At the first call of a tool Grok asks "Allow (Uketsugi) Search Facts?": press ← on "Always allow: (Uketsugi) Search Facts", which then reads "Always allow: all tools from Uketsugi", and Enter. Grok keeps that answer for the folder and does not ask again. The first time it starts in a folder it asks "Do you trust the contents of this directory?", and with `grok -p`, which cannot ask, a folder not trusted gets none of the folder\'s own .grok/config.toml (the server, seen at project scope; whether trust holds back a server added at user scope was not tried) or AGENTS.md (the block), and nothing says so; that a Yes brings them is from Grok\'s documents and was not tried here.',
    // `grok -p` asks nobody, and what it is not allowed to run ends the whole run.
    more: `\`grok -p\` has nobody to ask, so a tool or a shell command that is not allowed ends the whole run, with exit 0 and the line "permission required: ... was not run" on its error output, and what the run had begun (a task it took up, say) stays as it was. This allows the memory's own tools and the block's two commands, no more: ${GROK_ALLOW}. Grok often words its first command with another part, such as \`|| echo\`, and the run then ends there before it reaches the memory, so many unattended runs still end at a command of Grok's own wording. Where nobody is at the terminal, a way to try, not one that has been shown: write the project's name (host/owner/name, as \`git remote get-url origin\` gives it) into the prompt or into the project's rules file, so that no command is needed to learn it. Each rule is a prefix of the command, so a command that begins with one of the two is allowed whatever follows it, a redirection included; a command joined of several parts needs each part allowed. Anything else the work runs ends the run at that command, so for work that writes files or runs programs start Grok at the terminal, where it asks instead of ending, and answer "Always allow" one command at a time. Do not allow every command to avoid being asked.`,
    // A rule of Grok's `[permission]` section (its guide, 22-permissions-and-safety.md), read by `grok inspect` as one rule loaded; no command of Grok's writes it.
    approve: {
      once: `grok -p "We are planning the trip with Ana. Which day should we fly home?" ${GROK_ALLOW}`,
      file: "In `config.toml` (in `~/.grok`, or in the folder GROK_HOME names), add this with your own editor. Where the file already has a `[permission]` section, add the rule to its `allow` list and no second heading: a file with the heading twice cannot be read.",
      setting: '[permission]\nallow = ["MCPTool({name}__*)"]',
      says: "It lets Grok use this server's tools without asking, in every run, a run with nobody at the terminal included. It names this server's tools and nothing else: shell commands and other servers are asked about as before, and `grok -p` still ends a run at a command that is not allowed, before it reaches the memory if that is its first command.",
      onceSays:
        "This command allows this server's tools and the two shell commands that the block asks for: `git remote get-url origin` and `uname -n`. Each rule is a prefix of the command, so a command that begins with one of them is allowed whatever follows it, a redirection included. Grok ends the whole session at the first command that is not allowed (the five runs of a second tester ended at `find`, `python3`, `command -v` and `git remote -v`), and what it had begun, a task it took up, stays as it was; a command joined of several parts needs each part allowed. For work that writes files or runs programs, start Grok at the terminal, where it asks instead of ending, and answer \"Always allow\" for what you trust, one command at a time; allowing every command to avoid the question allows the harmful ones as well. It does not make every unattended run reach the memory: Grok often words its first command with another part, such as `|| echo`, and the run then ends there. A way to try, not one that has been shown: write the project's name (host/owner/name, as `git remote get-url origin` gives it) into the prompt or the project's rules file, so that no command is needed to learn it.",
    },
    // Hooks of a plugin run where the plugin was installed with `--trust` (seen, 1.0.77): a start and a turn's end, and no tool hook, so the plugin can carry neither the block nor the brief.
    plugin: {
      source: "local",
      install: "grok plugin marketplace add {source} && grok plugin install {plugin} --trust",
      fromRepository: {
        install: `grok plugin marketplace add uketsugi/uketsugi && grok plugin install {plugin} --trust`,
        update: "grok plugin marketplace update && grok plugin update {plugin}",
      },
      remove: "grok plugin uninstall {plugin}",
      addsServer: false,
      httpsOnly: false,
      tokenOnly: true,
      only: `It leaves the server your session's last message at the end of each turn as a closing note, which the next session in the project is shown, and tries to warn you at the start of a session when the server cannot be reached or refuses the token (Grok did not always show the warning when tried: \`grok mcp list\` and \`ukt doctor\` show the state). ${turnsOfPlugin("Grok")} Add the server and put the block in place first, and keep the server named {name}. A session that has not called the server leaves no note. docs/agents.md, under The Grok plugin, has the rest.`,
    },
    known:
      "run here: Grok 1.0.77 (grok-4.7, SuperGrok) stores the address with `grok mcp add` (run in a Grok home of its own at the user scope it prints, and, for the sessions, at project scope), sessions (`grok -p` and the terminal) then called the server's tools, read the block from the project's AGENTS.md and from ~/.claude/CLAUDE.md, and used facts that Claude Code, Antigravity and Grok had recorded, and took up tasks that Claude Code and Grok had recorded, closing some; the folder was trusted by the environment and not by an answer, and ~/.grok/rules/uketsugi.md is from Grok's documents and was not run; its terminal form offers no server command to type, and asks before the first call of each tool",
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
