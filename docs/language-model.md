# Giving the server a language model

The server needs no language model, and has none until you name one. With one, it reads each session
once the session is over, and does three things:

- It writes down what the agent established and did not record and, with
  [what you type](#reading-whole-conversations), the rules you gave, what you said of yourself and what
  the agent recommended or made for you. Each such fact is marked as written by a model, has to cite a
  source the session named or the words of one of you, and is shown to nobody else until you or your
  agent has confirmed it. What is about anybody's private life, yours or that of somebody you
  tell of, is kept in your own memory, `me`, which no group reads; what is about the work stays with
  the project. Words you pass on are cited by the name their line begins with; the second
  line of somebody's message, and a talk in which no two names come twice, are taken for your own words.
- It merges facts that say the same thing in other words, and flags two that cannot both be true.
- It chooses what the next session is shown first, in a project with many facts.

It can only read what an agent said where a plugin ([Claude Code's](agents.md#the-claude-code-plugin),
[Codex's](agents.md#the-codex-plugin), [Antigravity's](agents.md#the-antigravity-plugin) or
[Grok's](agents.md#the-grok-plugin)) sends it, and Grok's plugin may not send what you typed in your first session
with a server. For other sessions it compares the facts they recorded.

## Naming one

```sh
ukt setup --llm google/gemini-3.8-flash
```

Set-up asks for the provider's key and keeps it in the data directory, in a file that only you can
read. `ukt setup --llm none` forgets both.

The providers are `google`, `openai`, `anthropic` and `openai-compatible`. The last is for a model at
an address of its own, on your machine for example:

```sh
ukt setup --llm openai-compatible/<model> --llm-url http://127.0.0.1:11434/v1
```

Only Google's models have been tried. `ukt doctor` asks the model one small question and says whether
it answers.

## What is sent to the provider

- What you type and the agent's final answer of every turn, where your agent's plugin
  sends them, and the agent's last message of the session from any plugin. The text is deleted once read.
- The claims of facts you recorded in that project and in your own memory, private ones included.

Never your files, what your tools printed, or another person's facts and sessions. On a shared server
only the sessions of the person who runs it are read.

## What it costs

The server stops at 1,000,000 tokens in any 24 hours, in and out together, and reads the rest when
there is room again. A reading of a whole session cost about 11,700 tokens in the measurements (about
8,900 in and 2,800 out, a model of the Haiku class), so the limit covers about 85 such sessions a day;
a long session costs more, and no one session may cost more than 150,000. `--llm-budget <tokens>` on
`ukt setup` changes the limit. `ukt doctor` shows what the last day cost, and the dashboard's Activity
page what each session did.

## Reading whole conversations

Where the server has a model, your agent's plugin sends it what you type and the agent's final
answer of every turn, with nothing for you to turn on. The server keeps the text for the model alone
and deletes it once the model has read it. It reads
when the session ends, when it has been quiet for ten minutes, or when you begin another in the same
project; if all that is waiting then is under 100 characters, it is deleted unread. How long a reading
waits for the model, and what happens when it cannot be done, is in [Your data](your-data.md), under
Closing notes.

**A password you type into a prompt is sent too**, and goes on to the provider unless it has a shape the
server knows. It can also stay in a fact: a fact quotes the whole sentence it rests on.

A server with no model is sent nothing you type: the plugin learns at the start of each session whether
the server has one, and sends what you type only if it does. To send nothing you type even so, turn the
plugin's `capture` option off:

```sh
printf '{"capture":"false"}' | claude plugin configure uketsugi@uketsugi --values-stdin
```

Antigravity, Codex and Grok give a plugin no options: start any of them with `UKT_TURNS=false` in its environment.

The agent's last message can still be sent with the switch off, and on a server with no model. The latest is kept as the session's closing note until you remove it; the model, where there is one, reads that note once the session is over. To send no closing note, take the plugin out.
