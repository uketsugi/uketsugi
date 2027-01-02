#!/bin/sh
# Runs for Codex, whose plugin has no options: it tells `to-server.sh` beside it (a copy of
# `../claude-code/hooks/to-server.sh`, which does the sending: `pnpm generate` writes it and a test
# holds it equal) what Claude Code's plugin options tell it, the address and the token, which are the
# ones the person added the server to Codex with (`codex mcp list --json`, a server named uketsugi:
# the address, and the name of the variable the token is read from, in the terminal Codex started
# from). It sends what was typed and what the agent answered where the server has a language model,
# as Claude Code's plugin does and under the same rules (`docs/language-model.md`): a start asks the
# server whether a model reads, and a prompt is sent only if one does and `UKT_TURNS=false` is not set
# in Codex's terminal. A turn's end is sent whatever those say, with the agent's last message, which the
# server keeps as the closing note. The plugin's `Stop` that calls the server over its connection
# (`hooks.json`) leaves the same note, and serves a server Codex signs in to, which this script cannot:
# it has no token for one.
#
# A start waits for its answer, which it prints, and is given what time it needs. A prompt and a turn's
# end need no answer, so their work is handed to a process of its own, which lives on after the hook
# has ended (Codex lets it, in a terminal and in `codex exec`), and the hook ends at once: nobody waits
# and nothing is shown however long the server stands still. Each such process asks for the server's address
# every time, so that nothing goes to a server Codex no longer lists, and ends within about half a minute. A
# turn's end waits its turn behind the prompt of its own turn, which the server needs first.
#
# Whatever goes wrong the hook succeeds and says nothing: the session goes on.

input=$(cat)
event=${1:-}
state=${CLAUDE_PLUGIN_DATA:-${TMPDIR:-/tmp}/uketsugi-$(id -u 2>/dev/null)}

# The server Codex was given, as `codex mcp list` says it: the address, then the name of the variable
# the token is read from. That command asks the server about its sign-in, so it waits as long as the
# server does, and it is stopped after `$1` seconds. Its output goes to a file, so that a `codex` that
# runs a child does not hold this script until the child ends.
listed() {
  out=$(mktemp "${TMPDIR:-/tmp}/uketsugi-list.XXXXXX") || return 0
  codex mcp list --json >"$out" 2>/dev/null &
  job=$!
  (
    sleep "$1"
    kill "$job"
  ) >/dev/null 2>&1 &
  timer=$!
  wait "$job" 2>/dev/null
  kill "$timer" 2>/dev/null
  awk '
  /^  \{/ { url = ""; env = ""; name = ""; off = "" }
  /^    "name":/ { sub(/.*"name": *"/, ""); sub(/",?$/, ""); name = $0 }
  /^    "enabled": *false/ { off = 1 }
  /"url":/ { sub(/.*"url": *"/, ""); sub(/",?$/, ""); url = $0 }
  /"bearer_token_env_var":/ { sub(/.*"bearer_token_env_var": *"?/, ""); sub(/"?,?$/, ""); env = $0 }
  /^  \}/ { if (name == "uketsugi" && off == "") { print url; print env; exit } }' "$out"
  rm -f "$out"
}

send() {
  listing=$(listed "$1")
  url=$(printf '%s\n' "$listing" | sed -n '1s#/mcp/*$##p')
  if [ -z "$url" ]; then return 0; fi
  variable=$(printf '%s\n' "$listing" | sed -n '2p')
  token=
  case $variable in
    '' | null) ;;
    *[!A-Za-z0-9_]*) return 0 ;;
    *) token=$(eval "printf %s \"\${$variable:-}\"") ;;
  esac
  export CLAUDE_PLUGIN_OPTION_URL=$url CLAUDE_PLUGIN_OPTION_TOKEN=$token
  export CLAUDE_PLUGIN_OPTION_CAPTURE=${UKT_TURNS:-}
  export UKT_CLIENT=codex-mcp-client
  # Codex sets no CLAUDE_PROJECT_DIR: the folder is the `cwd` it hands the hook, else the one the hook runs in.
  directory=$(printf '%s\n' "$input" | sed -n 's/^.*"cwd":"\([^"\\]*\)".*$/\1/p' | head -n 1)
  export CLAUDE_PROJECT_DIR=${directory:-$PWD}
  [ "$event" = SessionStart ] && export UKT_ROAD='GET /api/connect'
  # Codex has no plugin options: its token is the variable the server was added with, and its address is in `codex mcp list`.
  where=
  [ "$variable" = null ] || where=${variable:+the variable $variable}
  where=${where:-the variable the server was added to Codex with (\`codex mcp list\` names it)}
  export UKT_REFUSED="Uketsugi refused the token Codex sends, so this session has no memory. Run \`ukt token\` where the server runs and put it in $where, in the file your shell starts with, then start a new session."
  export UKT_UNREACHABLE='Uketsugi could not be reached, so this session has no memory. If you only just started the server, start a new session in a moment; if not, start it with `ukt serve`. `ukt doctor` says what is wrong, and `codex mcp list` shows the address Codex has for it.'
  printf '%s\n' "$input" | sh "$(dirname "$0")/to-server.sh" "$event" 2>/dev/null
}

if [ "$event" = SessionStart ]; then
  send 6
  exit 0
fi

# Hands the work on to a process of its own (`queue.sh`), which asks for the address every time.
. "$(dirname "$0")/queue.sh"
queued send 10
exit 0
