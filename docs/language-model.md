# Giving the server a language model

The server needs no language model, and has none until you name one. With one, it reads each session
once the session is over, and does three things:

- It writes down what the agent established and did not record and, with
  [`capture`](#reading-whole-conversations) on, the rules you gave, what you said of yourself and what
  the agent recommended or made for you. Each such fact is marked as written by a model, has to cite a
  source the session named or the words of one of you, and is shown to nobody else until you or your
  agent has confirmed it. What is about anybody's private life, yours or that of somebody you
  tell of, is kept in your own memory, `me`, which no group reads; what is about the work stays with
  the project. Words you pass on are cited by the name their line begins with; the second
  line of somebody's message, and a talk in which no two names come twice, are taken for your own words.
- It merges facts that say the same thing in other words, and flags two that cannot both be true.
- It chooses what the next session is shown first, in a project with many facts.

It can only read what an agent said where [the Claude Code plugin](agents.md#the-claude-code-plugin)
sends it. For other sessions it compares the facts they recorded.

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

- What the session's agent said: its last message, or, with `capture` on, what you asked and the final
  answer of every turn.
- The claims of facts you recorded in that project and in your own memory, private ones included.

Never your files, what your tools printed, or another person's facts and sessions. On a shared server
only the sessions of the person who runs it are read.

## What it costs

The server stops at 1,000,000 tokens in any 24 hours, in and out together, and reads the rest when
there is room again. `--llm-budget <tokens>` on `ukt setup` changes that. `ukt doctor` shows what the
last day cost, and the dashboard's Activity page what each session did.

## Reading whole conversations

By default the plugin sends the agent's last message of each turn, and the model reads the last one of
the session and nothing else: what you said is not in it. That is so on every server, the hosted
edition's included. This has it send what you ask and the final answer of every turn as well:

```sh
printf '{"capture":"true"}' | claude plugin configure uketsugi@uketsugi --values-stdin
```

The server deletes the text once the model has read it. How long a reading waits for the model, and what happens when it cannot be done, is in [Your data](your-data.md), under Closing notes.

A server with no model keeps none of the turns, but the plugin still sends them: if the server is on
another machine, what you type crosses the network.

**A password you type into a prompt is sent too**, and goes on to the provider unless it has a shape the
server knows. It can also stay in a fact: a fact quotes the whole sentence it rests on. Leave `capture` off where that could happen.
