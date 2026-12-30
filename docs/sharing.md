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
reached. "Take out", in any other group, only takes them out of that group.

## What others can see

Nothing, until a person shares a project on the dashboard's Projects page. Others then see that
person's facts there that have a source they can look up, and their tasks that are not steps of a plan.
The page says exactly what before anything is shared.

Everyone is in the group `everyone`. To let a project be shared with fewer people, the person who runs
the server makes a smaller group on the Groups page.

Whoever runs the server can read all of it, shared or not. Tell the people you invite, and tell them
that with [the Claude Code plugin](agents.md#the-claude-code-plugin) the last message of each turn is
sent to your server, from every repository they work in. One who does not want that adds the server
with `claude mcp add` instead.

## Reaching it from other machines

```sh
ukt setup --host 0.0.0.0 --allowed-host memory.example.com
```

The server answers only to the names you give it. It speaks plain HTTP, so a token sent to it can be
read on the way: put it behind a proxy that adds TLS.

**A proxy or tunnel on the server's own machine** needs one thing more. While you are the only person,
the server takes programs on its own machine without a token, and what comes through the proxy can look
like one of them. Run `ukt setup --require-token` before you start the proxy. To turn it off again, run `ukt setup --no-require-token`.
