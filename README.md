<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/hero-dark.svg">
    <img src="assets/hero-light.svg" width="640" alt="Three small agents in a relay: the first hands a scroll to the second, and a third waits for its turn.">
  </picture>
</p>

<h1 align="center">Uketsugi <sub>受け継ぎ</sub></h1>

<p align="center">
  <strong>One memory for your AI agents:<br>across sessions, across agents, across vendors.</strong>
</p>

<p align="center">
  <a href="#quickstart">Quickstart</a> · <a href="#everyday-use">Everyday use</a> · <a href="#what-has-been-tried">What has been tried</a> · <a href="#documentation">Documentation</a>
</p>

An AI agent does not know what you told another one. Often it does not know what you told it
yesterday. Uketsugi is a small server on your own machine that gives your agents one shared memory.
They are told to write down what you tell them and what they work out, with its source, and to look
there first the next time.

It is for any work: a trip, a piece of research, a household, a client, code. Two commands install it
and connect Claude Code; two more connect Antigravity. The name is Japanese for handing on.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/exchange-dark.svg">
    <img src="assets/exchange-light.svg" width="480" alt="You tell Claude Code: Ana can't fly on Sundays. Remember that for later. It is kept on your machine as a fact, with your own words as its source. In another folder you ask Antigravity: We are planning the trip with Ana. Which day should we fly home? It answers: from your saved note, Ana can't fly on Sundays, you should avoid flying home on a Sunday.">
  </picture>
  <br><sub>Two real sessions. The answer is shortened.</sub>
</p>

> [!NOTE]
> **This is an early release**, for Linux on x86-64 and Macs with Apple silicon, and for agents that
> run in a terminal. Agents are told to search the memory before they investigate, and do not always
> do it, least of all when asked to write something. On a Mac, no agent has been signed in yet.
> Commands, and what is stored, may still change between versions.
> [What has been tried, and what has not](#what-has-been-tried)

## Quickstart

You need Linux on x86-64, or a Mac with Apple silicon and macOS 14 or newer. No root and no Node.js.
The steps are for Claude Code and Antigravity. With Codex, Grok or another agent, only
[step 3](#3-connect-your-agent) differs.

### 1. Install

```sh
curl -fsSL https://github.com/uketsugi/uketsugi/releases/latest/download/install.sh | sh
```

This downloads up to 60 MB, into `~/.local`. If it says that `~/.local/bin` is not on your `PATH`, run
the two lines it prints.

### 2. Set up

```sh
ukt setup
```

It asks up to two questions. Choose **Yes** each time: Enter alone means No.

- **"Go ahead?"** comes after a list of what set-up will do: download a model for searching by meaning
  (about 170 MB), and run the server as a service of yours, at `http://127.0.0.1:7410`. No stops here
  and changes nothing; run `ukt setup` again when you want it.
- **"Install the plugin in Claude Code?"** comes next, if you have Claude Code, after what the plugin
  does and sends. Yes connects Claude Code.

Set-up ends with a long list of lines to type for other agents. You can skip it: step 3 has the ones
you need.

> [!WARNING]
> **If other people have accounts on this machine**, use `ukt setup --require-token`. Without it, any
> account on the machine can read and write the memory. In step 3, type the lines that set-up
> prints, which use your token, and not the ones here.

### 3. Connect your agent

**Claude Code:** nothing more to do, if you said Yes to its plugin. If you said No, there are
[two lines to type](docs/agents.md#claude-code-without-the-plugin).

**Antigravity:** add the server, and the plugin that tells every session to use it:

```sh
agy mcp add uketsugi http://127.0.0.1:7410/mcp
agy plugin install ~/.local/lib/uketsugi/plugins/antigravity
```

The plugin also [sends your server](docs/agents.md#the-antigravity-plugin) the agent's last message,
for the next session to read. Antigravity asks the first time it calls each of the server's tools:
the third choice, "Persist to settings.json", keeps your answer.

**Codex, Grok or another:** see [Connecting an agent](docs/agents.md#other-agents).

### 4. Try it

Start a new session in an ordinary folder, and tell it something you would not want to repeat:

> Ana can't fly on Sundays. Remember that for later.

Then start another session, in either agent and in another folder, and ask:

> We are planning the trip with Ana. Which day should we fly home?

The answer should steer you away from Sunday. A code repository has a memory of its own, so to try it
with one, tell and ask in the same repository. If something does not work, `ukt doctor` says what is
wrong and what to do about it.

## Everyday use

Most of the time you do nothing: you ask for work as you always do. What an agent works out on the
way, it is told to write down with its source. Three things are worth saying.

**Tell it something once.** Later sessions can find it, marked as your word:

> The Orchard people want to pay after 45 days, not 30, and they asked for one invoice a month.
> Remember that for later.

**Stop half-way.** Say "task", so that it is left as one:

> I have to stop. Leave the choice of ferry, the one at 09:10 or the one at 18:30, as a task for the
> next session.

**Take it up again**, tomorrow or in another agent:

> What is left to do here? Take it on.

### See what is stored

`ukt ui` opens the dashboard: the facts, the tasks and what each session did. There you correct a fact
that is wrong, close a stale task or delete a whole project, and agents are given the change from
their next call.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/dashboard-fact-dark.png">
    <img src="assets/dashboard-fact-light.png" width="400" alt="A fact on the dashboard: of two studies, the one from 2023 is the stronger, and why. Below it are the question it answers, the folder it was learned in, and the two files it rests on, with their lines.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/dashboard-task-dark.png">
    <img src="assets/dashboard-task-light.png" width="400" alt="A finished task on the dashboard: choose the ferry, 09:10 or 18:30. Its history says that it was published through Claude Code, then claimed and finished through Antigravity.">
  </picture>
  <br><sub>A fact Claude Code worked out from two files, and a task it left that Antigravity finished. The work is made up.</sub>
</p>

### What a session can find

- **In a code repository with an origin remote:** what was learned in that repository, in any clone
  of it.
- **In any other folder**, a repository without an origin included: what was learned in all such
  folders of yours, each fact saying which one it came from, and the tasks left open in them.
- **Work you want kept apart:** [give it a name](docs/projects.md), and only its own sessions find it.

## What has been tried

What was seen with each agent:

- **Claude Code and Antigravity**, the most: sessions in which each found what the other had recorded,
  and finished a task the other had left.
- **Codex:** sessions that used facts Claude Code, Antigravity and Codex had recorded, and finished
  tasks Claude Code had left.
- **Grok:** sessions that used facts Claude Code, Antigravity and Grok had recorded, and took up tasks
  Claude Code and Grok had left.
- **VS Code and Cursor:** adding the server, and no session.

Any other agent that takes a remote [MCP](https://modelcontextprotocol.io) server by its address
[can be connected](docs/agents.md#other-agents) too.

What to know before you rely on it:

- **Agents do not always search**, although they are told to, least of all when asked to write
  something.
- **Finding is not always using.** A later session uses an earlier answer once one command has shown
  that the files behind it are unchanged. Grok is not given that command and usually reads the files
  again, and the others sometimes do: [Work that is not done twice](docs/agents.md#work-that-is-not-done-twice).
- **It has been used far more on code** than on other work.
- **It has been used only with agents that run in a terminal**, and not tried with the Claude or
  ChatGPT apps.
- **On a Mac**, the install, the service and the search have been tried, and no agent has yet been
  signed in on one. [Using it on a Mac](docs/macos.md) has the whole list.

## Looking after it

- `ukt doctor` checks everything, and prints what to type for each agent.
- `ukt backup` writes the whole memory to one file, and `ukt restore <file>` puts it back.
- `ukt upgrade` fetches the newest release, and `ukt rollback` goes back to the one before.
- `ukt uninstall` removes the service, and prints the lines that delete the program and your data.

`ukt --help` lists the rest. A rollback can lose what was stored since the upgrade, and
does not apply to a memory in your own PostgreSQL database:
[Upgrading, and going back](docs/server.md#upgrading-and-going-back).

## Documentation

- [Connecting an agent](docs/agents.md): each agent, its plugin and what the plugin sends, and agents
  run from a script
- [Which project a session is in](docs/projects.md): folders, repositories, and keeping work apart
- [Your data](docs/your-data.md): where it is, what leaves your machine, secrets, phone numbers and
  e-mail addresses, backups
- [Running the server](docs/server.md): settings, upgrading and going back, PostgreSQL, removing it
- [Using it on a Mac](docs/macos.md): what it needs, what has been tried, the service
- [Sharing a server](docs/sharing.md) with other people or other machines. A fact that holds a phone
  number or an e-mail address stays yours alone until you show it
- [Giving the server a language model](docs/language-model.md), which it does not need. With one, what
  you type is sent to it and read once; that can be turned off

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
