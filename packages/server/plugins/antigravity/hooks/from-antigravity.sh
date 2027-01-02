#!/bin/sh
# Runs for Antigravity, whose plugin has no options: it tells `to-server.sh` beside it (a copy of
# `../claude-code/hooks/to-server.sh`, which does the sending: `pnpm generate` writes it and a test
# holds it equal) what Claude Code's plugin options tell it, the address and the token, which are the
# ones the person added the server to Antigravity with (`~/.gemini/config/mcp_config.json`, a server
# named uketsugi). It sends what was typed and what the agent answered where the server has a language
# model, as Claude Code's plugin does and under the same rules (`docs/language-model.md`): a start asks
# the server whether a model reads, and a turn's request is sent only if one does and `UKT_TURNS=false`
# is not set in Antigravity's terminal. The agent's last message always goes, and is kept as the
# session's closing note.
#
# Antigravity hands its hooks the conversation's id, the last thing the person typed (`lastUserInput`)
# and the path of the transcript, not the agent's answer. The conversation's id is the one Antigravity
# gives the server's tools in every call (`antigravity.google/conversation_id`), which is what ties
# a turn to the session whose calls opened it. The answer is the last `PLANNER_RESPONSE` step after the
# last `USER_INPUT` of the transcript, which is written by the time `Stop` fires (seen, 1.5.11).
# Nothing else of the transcript is read or sent, and nothing typed is written to a file.
#
# A server the person signed in to (Antigravity's `/mcp`, Authenticate) has no token here, so it refuses
# the script and nothing is sent: Antigravity 1.5.11 shows nothing a hook prints, so this is said in
# the docs and on the Connect page and not by the hook. What a turn sends is fixed when its hook runs:
# the address, the token, what was typed and the answer are read here, at once, and held in this
# script's variables (never in a command line or a file, where the next turn or another user of the
# machine could see them), and the turn's work is then handed to a process of its own (`queue.sh`) that
# sends what it was handed, so that nobody waits for a server that stands still and a conversation that
# goes on meanwhile (Antigravity writes the next prompt into the transcript as soon as it has it)
# changes nothing of what is sent.
#
# Whatever goes wrong the hook succeeds and the session goes on.

input=$(cat)
event=${1:-}
state=${PLUGIN_DATA:-${TMPDIR:-/tmp}/uketsugi-$(id -u 2>/dev/null)}
export CLAUDE_PLUGIN_DATA=$state
here=$(dirname "$0")

# The address and the Authorization header of the server named uketsugi, as `agy mcp add` writes them.
# A plugin has nothing that reads JSON, so the file is made one line and the entry is cut out of it:
# its keys hold no braces but `headers`' own, so any layout of the file, indented as it likes or on
# one line, gives the same entry. A server that is switched off is none.
listed() {
  entry=$(tr -d '\n\r' <"${HOME:-}/.gemini/config/mcp_config.json" 2>/dev/null |
    sed -nE 's/^.*"uketsugi" *: *\{(([^{}]|\{[^{}]*\})*)\}.*$/\1/p')
  if [ -z "$entry" ] || printf '%s\n' "$entry" | grep -qE '"disabled" *: *true'; then return 0; fi
  printf '%s\n' "$entry" | sed -nE 's/^.*"serverUrl" *: *"([^"]*)".*$/\1/p'
  printf '%s\n' "$entry" | sed -nE 's/^.*"Authorization" *: *"([^"]*)".*$/\1/p'
}

# What the input says, as the JSON string literal it is written as (quotes and escapes in it), so
# that it goes on to the server as it came: a key Antigravity's hook writes is never inside a string.
literal() {
  printf '%s\n' "$input" | sed -n "s/^.*\"$1\":\\(\"\\(\\([^\"\\\\]\\|\\\\.\\)*\\)\"\\).*\$/\\1/p" | head -n 1
}

# Reads, now, everything a turn's work needs; the process that does the work is given no more than this.
# Says nothing is to be sent (1) where the server is not listed, or a turn's end has no conversation or
# directory.
prepare() {
  listing=$(listed)
  url=$(printf '%s\n' "$listing" | sed -n '1s#/mcp/*$##p')
  if [ -z "$url" ]; then return 1; fi
  token=$(printf '%s\n' "$listing" | sed -n '2s/^Bearer //p')
  if [ "$event" = SessionStart ]; then return 0; fi
  conversation=$(printf '%s\n' "$input" | sed -n 's/^.*"conversationId":"\([A-Za-z0-9_-]*\)".*$/\1/p' | head -n 1)
  if [ -z "$conversation" ]; then return 1; fi
  # Antigravity runs a hook in the plugin's folder: the project is the directory the conversation began in.
  directory=$(printf '%s\n' "$input" | sed -n 's/^.*"cwd":"\([^"\\]*\)".*$/\1/p' | head -n 1)
  if [ -z "$directory" ]; then return 1; fi
  typed=$(literal lastUserInput)
  transcript=$(printf '%s\n' "$input" | sed -n 's/^.*"transcriptPath":"\([^"\\]*\)".*$/\1/p' | head -n 1)
  answer=$(answer_of "$transcript")
}

# The agent's last message after the last `USER_INPUT` of the transcript, as its JSON string literal. Only
# the end of the file is read, a larger piece until the last `USER_INPUT` is in it, so that what a turn's
# end costs does not grow with the conversation. A step that calls a tool is no answer, and what its
# arguments hold is not the agent's words.
answer_of() {
  size=$(wc -c <"$1" 2>/dev/null) || return 0
  size=$((size + 0))
  piece=262144
  while :; do
    whole=
    if [ "$piece" -ge "$size" ]; then whole=1; fi
    last=$( { if [ -n "$whole" ]; then cat "$1"; else tail -c "$piece" "$1" | sed 1d; fi; } 2>/dev/null | awk '
      /"type":"USER_INPUT"/ { last = ""; seen = 1 }
      /"type":"PLANNER_RESPONSE"/ { last = index($0, "\"tool_calls\":[") ? "" : $0 }
      END { print last; exit seen ? 0 : 1 }')
    if [ $? -eq 0 ] || [ -n "$whole" ]; then break; fi
    piece=$((piece * 8))
  done
  printf '%s\n' "$last" | sed -n 's/^.*,"content":\("\(\([^"\\]\|\\.\)*\)"\).*$/\1/p' | head -n 1
}

# Sends what `prepare` read.
send() {
  export CLAUDE_PLUGIN_OPTION_URL=$url CLAUDE_PLUGIN_OPTION_TOKEN=$token
  export CLAUDE_PLUGIN_OPTION_CAPTURE=${UKT_TURNS:-}
  export UKT_CLIENT=antigravity-client
  if [ "$event" = SessionStart ]; then
    # Only whether a model reads is asked: Antigravity takes nothing a start prints to its model or its person.
    export UKT_ROAD='GET /api/connect'
    sh "$here/to-server.sh" SessionStart </dev/null >/dev/null 2>&1
    return 0
  fi
  export CLAUDE_PROJECT_DIR=$directory
  if [ -n "$typed" ] && [ "$typed" != '""' ]; then
    printf '{"hook_event_name":"UserPromptSubmit","session_id":"%s","prompt":%s}\n' "$conversation" "$typed" |
      sh "$here/to-server.sh" UserPromptSubmit 2>/dev/null
  fi
  if [ -n "$answer" ] && [ "$answer" != '""' ]; then
    printf '{"hook_event_name":"Stop","session_id":"%s","last_assistant_message":%s}\n' "$conversation" "$answer" |
      sh "$here/to-server.sh" Stop 2>/dev/null
  fi
}

# A start only learns whether a model reads, and its answer is no one's, so it waits for nobody.
case $event in
  SessionStart | Stop)
    if prepare; then
      . "$here/queue.sh"
      queued send
    fi
    ;;
esac
exit 0
