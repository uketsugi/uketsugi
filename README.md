<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/hero-dark.svg">
    <img src="assets/hero-light.svg" width="880" alt="Three small agents in a relay: the first hands a scroll to the second, and a third waits for its turn.">
  </picture>
</p>

<h1 align="center">Uketsugi <sub>受け継ぎ</sub></h1>

<p align="center">
  <strong>One memory for your AI agents:<br>across sessions, across agents, across vendors.</strong>
</p>

Uketsugi is a small server on your own machine that gives the AI agents you use one shared memory.
Agents are told to write down what you tell them and what they work out, with where it came from.
The next session, in the same agent or another vendor's, is told to look there first.

**It is for you if** you keep telling agents the same things, because each session starts out
knowing nothing of the last one. It can be code or any other work:

- **A trip:** you say once that Ana can't fly on Sundays, and next week's session, looking for
  flights, can find it.
- **Research:** which of two studies is the stronger one, and why.
- **A household or a client:** when the lease ends; the payment terms a client asked for.
- **Code:** why the first retry waits so long, with the file and lines to check it against.

What it does:

- **What one session works out, the next one can find**, with its source: a file and its lines, a web
  page, a commit, or your own words.
- **What you tell one agent, the others can find too:** a rule, a decision, a reason.
- **Work can stop half-way** and be left as a task, which another agent takes up.
- **You can see all of it** in a dashboard, and correct or delete it. It is stored on your machine.

A code repository with an origin remote has a memory of its own. For work in any other folder, a git
repository without an origin included, a session can also find what you said in your other folders,
and is told which one it came from. Tasks stay with the folder they were left in, except that a
folder also lists the open tasks left under `me`, each saying so.
[To keep some work apart](docs/projects.md), give it a name.

> **Early release.** It runs on Linux on x86-64 and on Macs with Apple silicon. On a Mac, the install,
> the service and the search have been tried, and no agent has yet been signed in on one: see
> [Using it on a Mac](docs/macos.md). It has been used with agents that run in a terminal, most with
> Claude Code and Antigravity and less with [other agents](#other-agents), and far more on code than
> on other work. It has not been tried with the Claude or ChatGPT apps. Agents are told to search the
> memory before they investigate, and do not always do it, least of all when asked to write
> something. Phone numbers and e-mail addresses are [kept for you alone](docs/your-data.md) in a project you share.
> Commands, and what is stored, may still change between versions.

The name is Japanese, 受け継ぎ: handing on, taking over from someone.

## Quickstart

You need Linux on x86-64, or a Mac with Apple silicon and macOS 14 or newer, and Claude Code or
Antigravity. No root and no Node.js.

**1. Install** (a download of 54 to 59 MB, into `~/.local`):

```sh
curl -fsSL https://github.com/uketsugi/uketsugi/releases/latest/download/install.sh | sh
```

If it says that `~/.local/bin` is not on your `PATH`, run the two lines it prints.

**2. Set up:**

```sh
ukt setup
```

It shows what it will do and asks: choose Yes. It downloads a model for searching by meaning (about
170 MB) and runs the server as a service of yours (a systemd service on Linux, a launchd agent on a
Mac), at `http://127.0.0.1:7410`. If you have Claude Code, set-up then tells you what its plugin does
and sends, and asks whether to install it. If you say yes, Claude Code is connected: leave out its part
of step 3.

**If other people have accounts on this machine**, use `ukt setup --require-token`: without it, any
account on the machine can read and write the memory. Set-up then prints the `mcp add` lines of step 3
with your token in them: type the ones it prints, and not the ones below.

**3. Connect your agent.** For **Claude Code**, add the server:

```sh
claude mcp add --transport http --scope user uketsugi http://127.0.0.1:7410/mcp
```

Then start a new session and type this, once. The agent writes a few lines at the top of your
`~/.claude/CLAUDE.md` that tell every later session to use the memory. If it asks to run a command
or make the edit, say yes.

```
/uketsugi:setup
```

If you do not have the plugin yet, the agent tells you of it and asks.

(`ukt doctor` and `ukt setup` print `/uketsugi:activate` for the same step: it uses the memory in
the session you type it in and writes nothing. Type `/uketsugi:setup` once and every session uses
it.)

For **Antigravity**, add the server and the rule that tells every session to use it:

```sh
agy mcp add uketsugi http://127.0.0.1:7410/mcp
agy plugin install ~/.local/lib/uketsugi/plugins/antigravity
```

Antigravity asks the first time it calls each of the server's tools. The third choice, "Persist to
settings.json", keeps your answer.

For **Codex** and **Grok**, the Connect page (`ukt ui`) and `ukt doctor` give the line that adds the
server, where the block goes, and the one line to paste so that `codex exec` and `grok -p` can use
the memory with nobody there to answer; [With nobody at the terminal](docs/agents.md#with-nobody-at-the-terminal) has them too.

Codex can also leave your session's last message for the next session as a closing note, with a
plugin that holds no block, address or token; [The Codex plugin](docs/agents.md#the-codex-plugin)
has the install line and what it asks of you. Grok has the same, and also tries to warn you at the start of
a session when the server cannot be reached: [The Grok plugin](docs/agents.md#the-grok-plugin).

**4. Try it.** Start a new session in an ordinary folder, not a code repository, and tell it
something you would not want to repeat:

> Ana can't fly on Sundays. Remember that for later.

Now start another session, in either agent and in another such folder, and ask:

> We are planning the trip with Ana. Which day should we fly home?

In a code repository, ask something about the code instead, such as "Why does the first retry wait
so long?" The agent searches the memory, finds nothing, works the answer out and writes it down. The
next session to ask finds what the first one wrote.

If something does not work, `ukt doctor` says what is wrong and what to do about it.

## Everyday use

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/steps-dark.svg">
    <img src="assets/steps-light.svg" width="880" alt="Learn it once: a fact, with where it comes from. Find it later, before working it out again. Hand it on: a task the next one can pick up.">
  </picture>
</p>

Most of the time you do nothing: you ask for work as you always do. Three things are worth saying.

**Tell it something once.** Any later session on that repository can find it, or in any of your folders if you were not in one, marked as your word:

> We never retry a storm warning more than twice. Remember that for later.

**Stop half-way.** Say "task", so that it is left as one:

> I have to stop. Leave the retry fix, with a test, as a task for the next session.

**Take it up again**, tomorrow or in another agent:

> What is left to do here? Take it on.

To see what is stored, `ukt ui` opens the dashboard: the facts, the tasks and what each session did.
There you correct a fact that is wrong, close a stale task or delete a whole project, and agents are
given the change from their next call.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/dashboard-facts-dark.png">
    <img src="assets/dashboard-facts-light.png" width="880" alt="The dashboard's Facts page: the facts of one project, and one of them open with its detail, the question it answers and its citations.">
  </picture>
</p>
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/dashboard-handoff-dark.png">
    <img src="assets/dashboard-handoff-light.png" width="880" alt="The dashboard's Tasks page, showing finished tasks. One is open beside the list: its history says it was published through Antigravity, then claimed and finished through Claude Code.">
  </picture>
</p>
<p align="center"><sub>Two small made-up repositories. The task shown beside the list was left by Antigravity and finished by Claude Code.</sub></p>

## Other agents

Any agent that takes a remote [MCP](https://modelcontextprotocol.io) server by its address can use
the same memory. `ukt doctor` prints the line that adds the server to each one below. Then `ukt ui`,
on its Connect page, shows a block of text to put at the top of the agent's instruction file.

| Agent                    | What has been run                                                                                                                                                                                                                                     |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code, Antigravity | sessions in which each found what the other had recorded, and finished a task the other had left                                                                                                                                                      |
| Codex                    | sessions that used facts Claude Code, Antigravity and Codex had recorded, and finished tasks Claude Code had left. Its instruction file is `~/.codex/AGENTS.md`                                                                                       |
| Grok                     | sessions that used facts Claude Code, Antigravity and Grok had recorded, and took up tasks Claude Code and Grok had left. Its block goes in a project's `AGENTS.md`, or in `~/.grok/rules/uketsugi.md`, which Grok's documents name and was not tried |
| VS Code, Cursor          | adding the server; no session                                                                                                                                                                                                                         |

## Looking after it

| Command         | What it does                                                                    |
| --------------- | ------------------------------------------------------------------------------- |
| `ukt doctor`    | checks everything, and prints what to type for each agent                       |
| `ukt backup`    | writes the whole memory to one file, which `ukt restore <file>` puts back       |
| `ukt upgrade`   | fetches the newest release; `ukt rollback` goes back to the one before          |
| `ukt uninstall` | removes the service, and prints the lines that delete the program and your data |

`ukt --help` lists the rest, and `ukt <command> --help` its options.

With your memory in your own PostgreSQL database, `ukt rollback` does not apply: take a copy with
`pg_dump` before you upgrade. [Running the server](docs/server.md#upgrading-and-going-back) says how to go
back.

## More

- [Connecting an agent](docs/agents.md): the Claude Code, Codex and Grok plugins, agents run from a script, other
  agents
- [Which project a session is in](docs/projects.md): a folder with no origin remote, a repository that
  was renamed
- [Running the server](docs/server.md): settings, upgrading and going back, PostgreSQL, removing it
- [Using it on a Mac](docs/macos.md): what it needs, what has been tried, the service
- [Your data](docs/your-data.md): where it is, what leaves your machine, secrets, backups
- [Sharing a server](docs/sharing.md) with other people or other machines
- [Giving the server a language model](docs/language-model.md), which it does not need; with one, what you type is sent to it and read once, and can be turned off

## From source

The code is a TypeScript workspace. It needs Node.js 24.21 or newer in the 24 line, and pnpm 9.

```sh
pnpm install
pnpm check                          # types, lint, formatting, tests
pnpm ukt serve --data-dir ./data    # the server, run from source
deploy/build.sh                     # the two release archives and install.sh, in deploy/dist (on Linux)
```

## Licence

Apache-2.0: see [LICENSE](LICENSE). [NOTICE](NOTICE) lists what is included from other projects.
