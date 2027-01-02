# Connecting an agent

The [quick start](../README.md#quickstart) connects Claude Code and Antigravity. `ukt doctor`
prints the line that adds the server to any agent it knows, with a token where your server asks for
one, and the dashboard's Connect page (`ukt ui`) shows the block that goes in an agent's instruction
file.

- [For one session only](#for-one-session-only)
- [What every session is told](#what-every-session-is-told)
- [Work that is not done twice](#work-that-is-not-done-twice)
- [The Claude Code plugin](#the-claude-code-plugin)
- [Claude Code without the plugin](#claude-code-without-the-plugin)
- [The Codex plugin](#the-codex-plugin)
- [The Grok plugin](#the-grok-plugin)
- [With nobody at the terminal](#with-nobody-at-the-terminal)
- [Other agents](#other-agents)

## For one session only

In Claude Code, `/uketsugi:activate` turns the memory on for the session you type it in and writes
nothing. If Claude Code answers "Unknown command", the server did not answer when the session
started. Run `ukt doctor`, then start a new session.

## What every session is told

A wish for all your work, such as "answers short, in plain bullet points", is told once and stored
under the folder it was told in, so a session in another folder does not see it unless it searches.
To have every session of yours told it when it starts, whatever the folder, switch it on: open the
fact on the dashboard's Facts page and use the switch "Tell every session of mine this, in all my
work", or answer yes when Claude Code asks you the same. Only a fact that rests on your own words
alone has the switch.

Only you set it. An agent has no tool that does, and a yes counts only as the answer to a question
your server put. A program on your machine that can run `ukt ui` can sign in to the dashboard and
flip the switch, as it can do everything else there.

The words come after the server's usual text, newest first, whole lines only, as far as the agent's
room goes; what does not fit is said to be stored. The room is a count of letters, for the usual
text and the wishes together:

| Agent                                           | Letters kept | Told                                        |
| ----------------------------------------------- | ------------ | ------------------------------------------- |
| Claude Code                                     | 4,096        | about 35 wishes of 90 letters               |
| Grok                                            | 2,048        | about 17                                    |
| Codex, and any agent this server has no row for | 250          | none: the usual text alone fills most of it |

The dashboard says the same beside the switch and above the list. The list holds what is on, not
which of them fit. A fact you change is no longer on, and is on again only when you say so. To take
a wish back, switch it off on its page, or press "Switch off" beside it in the list at the top of the
Facts page; sessions already started keep what they were told.

## Work that is not done twice

When your agent works something out from your files, it stores which files it read beside the finding.
When your next session asks the same, in this agent or another, it is first told that there is a
finding, what it answers, and one command (`git diff`, or `find` in a folder that is no repository) that
shows whether any of those files has changed, was added or is gone. If none has, the command prints a
word, and for that word your agent is given the finding and answers from it. If one has, there is no
word: your agent is not shown the old answer, and does the work again. The command only looks. Agents run
it without asking you where they let such commands run, and ask you once where they do not. An agent that
cannot run commands at all is given the finding marked as not checked. On the dashboard and in an export
a finding is always whole. [Your data](your-data.md) says what is stored and when there is no such command.

In a folder that is no repository the finding is of that folder and no other. In a copy of it, in a folder
above or below it, or asked from elsewhere, your agent is told that there is a finding and where its files
are, and works from the files you mean. There a file that was only touched, as a sync or a restore does,
or saved in the few minutes before your agent began, counts as changed, and the work is done again.

The command shows that the files are the same, not that the finding was right the first time. One that was
wrong, or was copied wrongly when it was stored, is repeated while the files stay as they are. Where the
answer matters, ask your agent to open the files again, and correct a wrong finding on the dashboard or tell
your agent to. An agent that does not say which files it read leaves a finding that nothing can check: the
next session is given it as any other fact.

Grok is given a command of its own, made only of those it runs without asking you (`git diff`,
`git ls-files`, `ls`, `grep`), because an unattended `grok -p` ends, with no answer, at any other. Where
a finding in a folder that is no repository rests on patterns of several folders, or on patterns and
single files together, there is no such command, and Grok is given the finding marked as not checked.
One that Grok stored there without saying how many files it read is marked so for every agent.

## The Claude Code plugin

The plugin takes the place of both `claude mcp add` and `/uketsugi:setup`, and works beside them too.
Where you added the server at the same address, Claude Code keeps that one. Where your `CLAUDE.md`
holds the block, a session is told it twice; the plugin tells it by itself, so you can delete it from
the file. `ukt setup` and `/uketsugi:setup` both offer the plugin, and install it only if you say yes.
To install it yourself:

```sh
claude plugin install uketsugi --marketplace ~/.local/lib/uketsugi/plugins \
  --config url=http://127.0.0.1:7410
```

Claude Code says that two options are not set. On your own machine neither is needed.

**What it does, and what it sends.** With the plugin, a session starts with its project's brief in front of the agent: what is open, how the last session there ended and what the memory holds. At the end of each turn it sends your uketsugi server the agent's last message, so that a session you quit still tells the next one where it stopped; a language model, where the server has one, reads the latest once the session is over. It also sends the origin remote of the folder you work in, without any password in it, or, where the remote is not a plain owner/name one, this machine's name and the folder as well. Where a language model reads your sessions, the Claude Code plugin also sends what you type and the agent's final answers; the server deletes them once read. A password you type goes too. To keep what you type to yourself, turn off the Claude Code plugin's capture option. The agent's last message can still be sent, and the latest is kept as the session's closing note until you remove it.

Without the plugin, the brief comes with the agent's first search. A session's closing note is its agent's last message, kept until you remove it. The next session in the project is shown it. You can read it, and so can whoever runs this server and the company behind the agent you use next. [What is kept, and who can read it.](your-data.md)

Claude Code runs the plugin's hook when a session starts, before each call to the memory, as each turn
ends and when the session ends, and the hook passes on what Claude Code hands it. All of it goes to your server, which matters if
[the server is another person's](sharing.md). The switch for what you type is the plugin's
[`capture` option](language-model.md#reading-whole-conversations).

To take it out: `claude plugin marketplace remove uketsugi`. Claude Code leaves a cached copy of the plugin, marked as orphaned, and sometimes a folder `plugins/data/uketsugi-uketsugi`; you can delete both. Its `.claude.json`, a file Claude Code needs, keeps the name `uketsugi` in some entries: leave the file, and edit those entries out only if you want them gone.

At a terminal start, when the server cannot be reached or refuses the token, the plugin prints a line of its own saying this session has no memory. In `claude -p` it prints nothing; the agent says it.

Grok's own plugin is a different one (see [The Grok plugin](#the-grok-plugin)). Grok cannot install this Claude Code plugin from that folder: it says it found no plugin named `uketsugi`, and still keeps the folder listed as a marketplace; `grok plugin marketplace list` and `remove` show and take that out. Codex installs [a plugin of its own](#the-codex-plugin) from the same folder.

## Claude Code without the plugin

Add the server:

```sh
claude mcp add --transport http --scope user uketsugi http://127.0.0.1:7410/mcp
```

Then start a new session and type `/uketsugi:setup`, once. The agent writes a few lines at the top of
your `~/.claude/CLAUDE.md` that tell every later session to use the memory. If it asks to run a
command or make the edit, say yes. It then offers the plugin again, and installs it only if you say
yes.

## The Codex plugin

Codex needs no plugin to use the memory: the server added with `codex mcp add` and the block in `~/.codex/AGENTS.md` are enough: with them a session is told to search first and to publish what it finds, and most do. The plugin adds one thing: when each turn ends, your session's last message is left on the server as a closing note, which the next session in the project is shown. It holds hooks and nothing else: not the block, not the server's address, not a token. Add the server and put the block in place first, and keep the server named `uketsugi`, which is the name the hook calls; under another name the hook finds no server and leaves no note.

```sh
codex plugin marketplace add ~/.local/lib/uketsugi/plugins && codex plugin add uketsugi@uketsugi
```

Codex takes a plugin only from a folder or a Git repository, never from an address. That line is for the machine the server is installed on. On any other machine, and for the hosted service, which has no folder of ours, take it from the public repository, which carries a marketplace file for it: `codex plugin marketplace add uketsugi/uketsugi --sparse .agents --sparse packages/server/plugins/codex && codex plugin add uketsugi@uketsugi`. It is the same plugin: it holds no address, so it serves every server. The next time Codex starts it says "Hooks need review": choose "Trust all and continue", or review the hook first at `/hooks` inside Codex. Until you do, the hook does not run, and `codex exec` skips it without a word. A session without that trust still searches and publishes, because the block is in `AGENTS.md`; only its closing note is missing.

An upgrade of the server that does not change this plugin leaves its files as they were, so Codex does not ask again. When the plugin does change, run `codex plugin add uketsugi@uketsugi` again to bring the new files in (if you took it from the public repository, run `codex plugin marketplace upgrade uketsugi` first: without it `add` installs what Codex already has); Codex then asks once more, because any change to a plugin's files drops the trust. A session that never called the server leaves a note too, except on a server Codex signs in to and in a folder that has no origin remote.

**What it sends.** When a turn ends, Codex hands the hook the session's id and the agent's last message, and the hook passes both to your own server over the connection Codex already has to it. The whole message goes; the server keeps the start of a very long one. Where the server has a language model, a second set of hooks, which run a script of the plugin, also sends what you type and the agent's final answer of every turn, under the same terms as [Claude Code's plugin](language-model.md#reading-whole-conversations): the text is deleted once read, and a password you type into a prompt goes too. The script reads your server's address, and the variable its token is read from, out of `codex mcp list --json` (a server named `uketsugi`), and reads the token from that variable in the terminal Codex started from; a server Codex signs in to has no token for it, so it sends nothing there and only the closing note goes. To keep what you type to yourself, start Codex with `UKT_TURNS=false` in its environment; the last message is still sent. That the hook is told the prompt was seen in real Codex sessions (0.172.0) against a server with a stand-in model. The script also sends the repository's origin remote, without any password in it, and, where the remote is not a plain `owner/name` one, this machine's name and the folder Codex gives the hook, so that a folder with no origin keeps the first thing you type. A session's closing note is its agent's last message, kept until you remove it. The next session in the project is shown it. You can read it, and so can whoever runs this server and the company behind the agent you use next. [What is kept, and who can read it.](your-data.md)

**"Hook failed".** Where Codex has no uketsugi tools, its hook has no server to call, and Codex prints "Hook failed" under the answer at the end of the turn (seen with the token's variable not set, and with no sign-in to a server that asks for one: "failed to get client"). The session goes on and nothing is lost but the note. At its terminal Codex also says why, in a warning under the prompt that f2 opens: that the variable is not set, or that the server is not logged in and `codex mcp login uketsugi` signs it in. The login is right for a server people sign in to. On one that takes a token it fails (seen as a 404), and Codex says the same words of a token it refused: run `ukt token`, put the token in the variable the Connect page names, and start Codex again. `codex exec` prints neither. Where the server is down, start it (`ukt doctor` says what is wrong); where the variable is not set, export the token variable the Connect page names and start Codex again. The same words can come from a server that takes more than ten seconds to answer, on a machine whose disk is very busy: there is nothing to do then.

To take it out: `codex plugin remove uketsugi@uketsugi && codex plugin marketplace remove uketsugi`. Codex leaves some of its own records behind: a trust entry for the plugin in `config.toml`, a file under `.hook-trust` in Codex's home, an empty `plugins/cache/uketsugi` folder and the plugin's data folder. They are harmless, and you can delete them with your own editor or file manager.

## The Grok plugin

Grok's free plan has a limit, and Grok refuses sessions, and says so, when it is used up. Grok needs no plugin to use the memory: the server added with `grok mcp add` and the block in `~/.grok/rules/uketsugi.md` or a project's `AGENTS.md` are enough. The plugin adds two things. When each turn ends, your session's last message is left on the server as a closing note, which the next session in the project is shown. And when a session starts, it tries to warn you if the server cannot be reached, is still starting, or refuses the token, which otherwise nothing says: the session then has no memory. Grok's terminal showed that warning once, for a server that could not be reached, and did not show it in six other starts (two with a refused token), so do not count on it: `grok mcp list` shows the address Grok has, and `ukt doctor` says whether the server answers. Where your server has a language model it also sends what you type and the agent's final answer of each turn, under the same terms as [Claude Code's plugin](language-model.md#reading-whole-conversations): the text is deleted once read, and a password you type into a prompt goes too. Grok's plugin has no options, so its switch is a variable: start Grok with `UKT_TURNS=false` in its environment to keep what you type to yourself; the last message is still sent. What you type is held in a file in the plugin's data folder until the turn ends, and deleted then, whether it was sent or not; a turn of a session that never called the server has no label to send it under, so it is not sent, and a hold a dead session left is deleted at the next start after twelve hours. In the first session with a server, started with `grok -p`, what you type may not be sent, because the plugin learns at that start whether a model reads there; for a plugin installed in one project, that is the first session in that project. It holds three hooks and no address or token: it reads both from the server you added to Grok, so add the server first and keep it named `uketsugi`. Grok does not let a plugin's hook reach the model, so the plugin cannot carry the block or the brief; they come as they did.

```sh
grok plugin marketplace add ~/.local/lib/uketsugi/plugins && grok plugin install uketsugi --trust
```

That line is for the machine the server is installed on. On any other machine take it from the public repository: `grok plugin marketplace add uketsugi/uketsugi && grok plugin install uketsugi --trust`. It is the same plugin. It works for a server that takes a token, which Grok's hook can send, and not for the hosted service, where Grok signs in itself and gives a hook no sign-in: the hosted Connect page lists no plugin for Grok. Where your server asks for a token, Grok reads it from the variable the server was added with (`grok mcp add` with the header `Authorization: Bearer ${UKT_TOKEN}`, as the Connect page prints it), and so does the plugin: in a terminal where that variable is not set, the server refuses the token.

A session that never called the server sends no last message and leaves no note: a note is tied to its session by the id the server gave in its own results, which the hook reads from the session's transcript, so two Grok sessions at once in one project each leave their own note. To bring a new version in, run `grok plugin marketplace update` and `grok plugin update uketsugi`. An update that left the version number as it was needed no new trust, and the hooks ran after it; one that raises the number was not tried. To take it out: `grok plugin uninstall uketsugi`, and `grok plugin marketplace remove` with what you added. Grok keeps the name `uketsugi` in the `enabled` list of its `config.toml`, a file Grok needs: leave the file, and edit the entry out only if you want it gone.

What was seen and what was not. The block in `~/.grok/rules/uketsugi.md` reaches the model, and a session with a token left its note. An unattended `grok -p` run with the project's name in the prompt reached the memory with no shell command; the name in the rules file was not tried. If Grok also runs Claude Code's plugin, its script sends only its start from a Grok session (Grok's session id is set), so no second note is left; that Grok runs it was not seen, and neither was whether a Claude Code started from Grok's shell inherits that id (if it did, it would send only its start and leave no closing notes). Grok's own sign-in to the hosted service was not tried, and the plugin is not offered there. Asked to take on an open task that only a person can do, to check the radiator valves, Grok marked it done in both of two sessions and said so: read what it says it did before you count such a task as closed.

**What it sends.** When a turn ends, the session's last message and its id from the server's results, to your own server, with the token if it takes one, and the remote of the folder's Git origin (or, where there is none, this machine's name and the folder), as Claude Code's plugin sends them. At the start of a session it asks the server whether it answers and sends nothing of yours. Where a model reads your sessions, what you type goes too, as said above. Nothing else leaves: not a tool's result.

## The Antigravity plugin

The plugin gives every session the block as a standing rule, so nobody places it in a file, and it sends what the server's language model reads. Add the server to Antigravity first (`agy mcp add`, and keep it named `uketsugi`), then install the plugin from the folder of plugins on the machine the server is installed on:

```sh
agy plugin install ~/.local/lib/uketsugi/plugins/antigravity
```

On any other machine the Connect page of your server prints the line that fetches the plugin from it. To take it out: `agy plugin uninstall uketsugi`. Antigravity leaves `~/.gemini/antigravity-cli/mcp/uketsugi/` (the tools' definitions and the server's instructions) after `agy mcp remove uketsugi`, and under `~/.gemini/antigravity-cli/plugin_data/uketsugi/` an empty `reading-…` file and an empty `queue` folder; all of these are safe to delete. Antigravity's own history and transcripts under `~/.gemini/antigravity-cli` stay.

**What it sends.** When a turn ends, Antigravity hands the plugin's hook the conversation's id, the last thing you typed and the path of its transcript file. The hook sends your own server the agent's last message, which it finds in that transcript (the last answer after the last thing you typed, and nothing else of the file), with the token if the server takes one, and the remote of the folder's Git origin (or, where there is none, this machine's name and the folder), as Claude Code's plugin sends them. The conversation's id is the one Antigravity gives the server in every call, which is how the turn lands on the session whose calls opened it. The message is kept as the session's closing note: a session's closing note is its agent's last message, kept until you remove it. Where the server has a language model, the hook also sends what you type and the agent's final answer of every turn, under the same terms as [Claude Code's plugin](language-model.md#reading-whole-conversations): the text is deleted once read, and a password you type into a prompt goes too. To keep what you type to yourself, start Antigravity with `UKT_TURNS=false` in its environment; the last message is still sent. The hook does not hold up Antigravity: its work is handed to a process of its own, so a server that is slow or down costs you nothing but the note. Antigravity has no end-of-session event, so the server reads a session once it has been quiet for ten minutes. The plugin writes nothing you type to a file; Antigravity's own history and transcripts do.

**A server you signed in to.** The plugin reads the server's address and token from the entry `agy mcp add` wrote for `uketsugi` in `~/.gemini/config/mcp_config.json`. The file is read in whatever layout it has, so a hand-edited one works too; a server under another name, or one that is switched off, is not found, and nothing is sent then and nothing says so. A server you signed in to with `/mcp` and Authenticate has no token there, and a hook cannot use Antigravity's sign-in, so the server refuses the plugin: what you type and the agent's answers are not sent, and searching and publishing work as before. Antigravity 1.5.11 shows nothing that a hook prints, so the plugin cannot tell you; this is where it is said. The plugin that a hosted server makes for its own address carries the block and the server, and no hooks, so nothing is sent from it either. To send the turns to a server that takes a token, add the server with the token, with the line your server's Connect page prints for Antigravity where it asks for one.

This was seen in real Antigravity sessions (1.5.11) against a server with a stand-in model: the hooks are given the conversation's id (the same the tools' calls carry), the typed text and the transcript's path; the agent's final answer was in the transcript before `Stop` fired; and a process started by a hook went on running after Antigravity had ended.

## With nobody at the terminal

An agent run from a script cannot ask you to allow a tool, so it goes on without the memory unless
you allow the server's tools beforehand.

**Claude Code** (`claude -p`): name them, and the tools the agent works with.

```sh
claude -p "We are planning the trip with Ana. Which day should we fly home?" --allowedTools mcp__uketsugi Bash Read
```

With the plugin alone the name is `mcp__plugin_uketsugi_uketsugi`. To turn the memory on for one such
session, begin the prompt with `/mcp__uketsugi__activate`. `/mcp__uketsugi__setup` cannot write your
`CLAUDE.md` here: type `/uketsugi:setup` in an ordinary session once.

**Antigravity** (`agy -p`): add this to `~/.gemini/antigravity-cli/settings.json`, and keep what is
there.

```json
{ "permissions": { "allow": ["mcp(uketsugi/*)"] } }
```

**Codex** (`codex exec`): add the server with `codex mcp add` first. For one run, name the setting in
the command itself; it writes no file:

```sh
codex exec -c 'mcp_servers.uketsugi.default_tools_approval_mode="approve"' "We are planning the trip with Ana. Which day should we fly home?"
```

To allow the server's tools in every run, put this line in `config.toml` (in `~/.codex`, or in the
folder CODEX_HOME names) with your own editor, under the `[mcp_servers.uketsugi]` heading that
`codex mcp add` wrote. Where the heading already has a `default_tools_approval_mode`, change its value
and add no second one: a file with the key twice cannot be read.

```toml
default_tools_approval_mode = "approve"
```

Both allow this server's tools and nothing else: other servers and shell commands are asked about as
before. `codex exec` runs only inside a Git repository (`git init` is enough, it needs no origin) or with
`--skip-git-repo-check`; trusting a folder does not change that (0.172.0). Anywhere else it stops with
"Not inside a trusted directory and --skip-git-repo-check was not specified".

**Grok** (`grok -p`): a tool or a shell command that is not allowed ends the whole run, and nothing
says more than "permission required ... was not run". For one run, name what it may use in the command
itself; it writes no file:

```sh
grok -p "We are planning the trip with Ana. Which day should we fly home?" --allow 'MCPTool(uketsugi__*)' --allow 'Bash(git remote get-url origin)' --allow 'Bash(uname -n)'
```

This command allows this server's tools and the two shell commands that the block asks for: `git remote get-url origin` and `uname -n`. Each rule is a prefix of the command, so a command that begins with one of them is allowed whatever follows it, a redirection included. Grok ends the whole session at the first command that is not allowed (the five runs of a second tester ended at `find`, `python3`, `command -v` and `git remote -v`), and what it had begun, a task it took up, stays as it was; a command joined of several parts needs each part allowed. For work that writes files or runs programs, start Grok at the terminal, where it asks instead of ending, and answer "Always allow" for what you trust, one command at a time; allowing every command to avoid the question allows the harmful ones as well. It does not make every unattended run reach the memory: Grok often words its first command with another part, such as `|| echo`, and the run then ends there. A way to try, not one that has been shown: write the project's name (host/owner/name, as `git remote get-url origin` gives it) into the prompt or the project's rules file, so that no command is needed to learn it.

To allow the server's tools in every run, put this in `config.toml` (in `~/.grok`, or in the folder
GROK_HOME names) with your own editor. Where the file already has a `[permission]` section, add the
rule to its `allow` list and no second heading: a file with the heading twice cannot be read.

```toml
[permission]
allow = ["MCPTool(uketsugi__*)"]
```

The setting allows this server's tools and nothing else. Each command the work itself needs (a test run, say)
has to be allowed as well, or the run ends there, and so does a run whose agent words the block's first
step with a part not named here. Where you are at the terminal, start in Grok's terminal form, which
asks at each command instead of ending.

## Other agents

Any agent that takes a remote MCP server by its URL can use `http://127.0.0.1:7410/mcp`, over
Streamable HTTP. Where your server asks for a token, it goes in the header
`Authorization: Bearer <token>`, and `ukt token` prints it. Then put the Connect page's block at the
top of the instruction file the agent reads (Codex's is `~/.codex/AGENTS.md`): without it, an agent
has the tools and is not told to use them.

**Codex**, **Grok** and **VS Code** are added with one line each (the Connect page prints them with your token):

```sh
codex mcp add uketsugi --url http://127.0.0.1:7410/mcp
grok mcp add uketsugi http://127.0.0.1:7410/mcp
code --add-mcp '{"name":"uketsugi","type":"http","url":"http://127.0.0.1:7410/mcp"}'
```

**Grok** has no command to type for the server's prompts, so put the block in
`~/.grok/rules/uketsugi.md`, which Grok reads in every folder, or in a project's `AGENTS.md`, which
Grok uses once you trust the folder. Grok asks
"Do you trust the contents of this directory?" the first time it starts in one; until you say Yes,
`grok -p` uses neither that folder's own `.grok/config.toml` (seen with a server added by
`--scope project`; a server added as printed above lives in `~/.grok/config.toml`, and whether trust
holds that back was not tried) nor its `AGENTS.md`, and says nothing about it. At the first call of each tool Grok asks "Allow (Uketsugi) Search Facts?": press ← on
"Always allow" so that it reads "all tools from Uketsugi", then Enter, and it does not ask again in
that folder. Where your server asks for a token, `ukt doctor` prints the line with
`--header 'Authorization: Bearer ${UKT_TOKEN}'`, and Grok reads the token from that variable each
time it starts. Grok says on its `/usage` screen how much of your plan a session takes; a session
with the server's tools counted from tens of thousands to a few hundred thousand tokens here, cache
reads included.
