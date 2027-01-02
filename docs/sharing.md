# Sharing a server

One server can serve several people. Each has a memory of their own, and shares it a project at a
time.

## Adding a person

```sh
ukt invite Aiko --operator-name Ren
```

This prints two secrets for Aiko, once: a token for her agents and a key for her dashboard.
`--operator-name` is your own name as others will see it, needed the first time.

Aiko installs nothing. She signs in to the dashboard at the server's address, and its Connect page
gives her the lines for her agent.

From now on **every agent sends a token, yours included**. Take the server out of yours
(`claude mcp remove uketsugi -s user`, `agy mcp remove uketsugi`) and add it again with the lines that
`ukt doctor` prints.

`ukt people` lists who is on the server. `ukt revoke <id>` ends one token or key, and
`ukt remove <name>` ends all of a person's at once. What they shared stays, under their name.

On the Groups page, "Remove" beside a person in `everyone` asks before it does anything, and then
takes them off the server: their credentials end, and what was private to them can no longer be
reached. "Take out", in any other group, only takes them out of that group. A member can also leave
a group of theirs by themselves from its card on the Groups page, which says what they lose and keep
first; the person who made the organization cannot leave a group that has others in it until they
have handed the organization to someone else, and `everyone` is left by leaving the team.

## What others can see

Nothing, until a person shares a project on the dashboard's Projects page. Others then see that
person's facts there that have a source they can look up, and their tasks that are not steps of a plan.
The page says exactly what before anything is shared.

A fact that rests on what the person told their agent, on a file only they have or on a document that
needs sign-in is theirs alone until they show it. So is a fact that holds a phone number or an e-mail
address, whatever it cites. A phone number of eight digits, as Denmark, Norway, Singapore and Hong Kong write them, is known only beside a
word that says telephone ("tlf 20 12 34 56"); written in an ordinary sentence ("reached on 20 12 34 56") it is not, and
the fact is not held back. Numbers written with their country code (`+45 20 12 34 56`) are always known. The person shows such a fact from its page on the dashboard, which says
exactly what the group would then read, and can take it back. The page "Show what is yours" (linked
from the project's row on the Projects page) lists all of them at once, each with its exact words, and
shows those the person chooses in one press; a fact with a number or an address is never chosen by
"choose all", which only counts and chooses. The words a person said in a fact are shown only where
the person says so, one quote at a time: by default the group reads the fact and is told that the
words were left out, and the person's own copy keeps every word. A person can show a quote as it is,
or only part of it; showing part takes the rest out of their own copy too, for good. The last step
before showing reads every quote that will go out, word for word. A quote kept back can be shown
later, from the fact's own page.

Everyone is in the group `everyone`. To let a project be shared with fewer people, the person who runs
the server makes a smaller group on the Groups page.

Whoever runs the server can read all of it, shared or not. Tell the people you invite, and tell them
that with [the Claude Code plugin](agents.md#the-claude-code-plugin) the last message of each turn is
sent to your server, from every folder they work in. Where a language model reads your sessions, the Claude Code, Antigravity, Codex or Grok plugin also sends what you type and the agent's final answers; the server deletes them once read. A password you type goes too. To keep what you type to yourself, turn off the Claude Code plugin's capture option, or start Antigravity, Codex or Grok with UKT_TURNS=false in its environment. The agent's last message can still be sent, and the latest is kept as the session's closing note until you remove it. One who does not want the last message sent adds the server
with `claude mcp add` instead, without the plugin. A session's closing note is its agent's last message, kept until you remove it. The next session in the project is shown it. You can read it, and so can whoever runs this server and the company behind the agent you use next. [Who can read it.](your-data.md)

## A project for a group

A group's people can make a project of their own on the Projects page, for work no repository names
(see [projects](projects.md)). Nobody outside the group can name it or tell that it exists. Each
person chooses whether what they write there is shown to the group, and what is held back in a
repository's project is held back there too. It can be shared with its group alone.

## Reaching it from other machines

```sh
ukt setup --host 0.0.0.0 --allowed-host memory.example.com
```

The server answers only to the names you give it. It speaks plain HTTP, so a token sent to it can be
read on the way: put it behind a proxy that adds TLS.

**A proxy or tunnel on the server's own machine** needs one thing more. While you are the only person,
the server takes programs on its own machine without a token, and what comes through the proxy can look
like one of them. Run `ukt setup --require-token` before you start the proxy. To turn it off again, run `ukt setup --no-require-token`.
