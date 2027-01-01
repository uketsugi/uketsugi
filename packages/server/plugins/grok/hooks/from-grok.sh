#!/bin/sh
# Runs for Grok, which gives a plugin no options and runs its hooks with Claude Code's names for what
# it hands them. It tells `to-server.sh` beside it (a copy of `../claude-code/hooks/to-server.sh`, which
# does the sending and which a test holds equal: Grok copies a plugin's folder alone, links left out) what
# Claude Code's plugin options tell it: the address and the token, which are the ones the person added the
# server to Grok with (`grok mcp list`, a server named uketsugi), and what is Grok's own.
#
# Grok's plugin cannot carry the block or the brief to the model: what its start hook prints reaches
# only the person, and a tool hook of a plugin is not run (Grok 1.0.77). So a start only asks the server
# whether it answers, and a turn's end leaves the agent's last message as the session's note. Grok's calls
# name no conversation, so the session is the one whose own results said `session: s-7f2c`, which is
# read from the transcript the hook is told of; a session that has made no call has no note.
#
# Whatever goes wrong, the hook succeeds and the session goes on; only a start says anything.

input=$(cat)
event=${1:-}

# The address and the Authorization header of the server named uketsugi.
# Nothing in a plugin's reach reads JSON (the scripts are plain sh, and a person may have neither jq nor
# node), so awk reads the layout `grok mcp list --json` prints, and a failure says which part it was.
output=$(grok mcp list --json 2>/dev/null)
listed=$(printf '%s\n' "$output" | awk '
  /^  \{/ { url = ""; auth = ""; name = ""; off = "" }
  /"url":/ { sub(/.*"url": *"/, ""); sub(/",?$/, ""); url = $0 }
  /"Authorization":/ { sub(/.*"Authorization": *"/, ""); sub(/",?$/, ""); auth = $0 }
  /"name":/ { sub(/.*"name": *"/, ""); sub(/",?$/, ""); name = $0 }
  /"enabled": *false/ { off = 1 }
  /^  \}/ { if (name == "uketsugi" && off == "") { print url; print auth; exit } }')
url=$(printf '%s\n' "$listed" | sed -n '1s#/mcp/*$##p')
if [ -z "$url" ]; then
  if [ "$event" = SessionStart ]; then
    if [ -z "$output" ]; then
      why='`grok mcp list --json` printed nothing here (is `grok` on the hook'"'"'s PATH?)'
    elif [ "$(printf '%s' "$output" | tr -d ' \n')" != '[]' ] && ! printf '%s\n' "$output" | grep -q '"name"'; then
      why='the output of `grok mcp list --json` was not in the layout this plugin reads'
    elif printf '%s\n' "$output" | grep -q '"uketsugi"'; then
      why='Grok lists uketsugi, but it is switched off or its entry was not in the layout this plugin reads (`grok mcp list`)'
    else
      why='Grok has no server named uketsugi (`grok mcp list`); add it first, the Connect page of your server has the line'
    fi
    echo "{\"systemMessage\":\"Uketsugi's plugin could not find the server: $why. This session may have no memory.\"}"
  fi
  exit 0
fi

# Grok keeps the variable's name in the header, `Bearer ${NAME}`, and fills it in from the terminal's
# environment when it starts, so that is where the token is read from, here as there.
token=
variable=
case $(printf '%s\n' "$listed" | sed -n 2p) in
  'Bearer ${'*'}')
    variable=$(printf '%s\n' "$listed" | sed -n '2s/^Bearer \${\([A-Za-z0-9_]*\)}$/\1/p')
    if [ -n "$variable" ]; then token=$(eval "printf %s \"\${$variable:-}\""); fi
    ;;
  'Bearer '?*) token=$(printf '%s\n' "$listed" | sed -n '2s/^Bearer //p') ;;
esac
export CLAUDE_PLUGIN_OPTION_URL=$url CLAUDE_PLUGIN_OPTION_TOKEN=$token
# Grok gives a plugin no options: the one switch of Claude Code's plugin, `capture`, is the variable UKT_TURNS
# in the terminal the session was started from; `false` sends no turn.
export CLAUDE_PLUGIN_OPTION_CAPTURE=${UKT_TURNS:-}
# With the variable set, `grok mcp list --json` prints the token in its place (seen, 1.0.77), so the name is
# known only where the variable was empty; the fix is the same either way, and names it where it can.
if [ -n "$variable" ]; then
  where="the variable $variable"
else
  where='the variable named in the Authorization header of the server (`grok mcp list` shows it as ${NAME} where the variable is not set), or add the server to Grok again with the token'
fi
fix="Run \`ukt token\` where the server runs and put it in $where, in the file your shell starts with, then start a new session."
export UKT_REFUSED="Uketsugi refused the token Grok sends, so this session has no memory. $fix"
export UKT_UNREACHABLE='Uketsugi could not be reached, so this session has no memory. If you only just started the server, start a new session in a moment; if not, start it with `ukt serve`. `ukt doctor` says what is wrong, and `grok mcp list` shows the address Grok has for it.'

# A prompt comes before the session has made a call that names it: the script holds it until the turn ends.
sid=$(printf '%s\n' "$input" | sed -n 's/.*"session_id":"\([A-Za-z0-9_-]*\)".*/\1/p' | head -n 1)
export UKT_HOLD_ID=$sid

case $event in
  SessionStart) export UKT_ROAD='GET /api/connect' ;;
  Stop)
    # What was typed this turn is deleted wherever the turn ends without being sent: the end that comes
    # with no message is Grok shutting down, and a session with no label cannot be told to the server.
    drop() { printf '%s\n' "$input" | UKT_UNSENT=1 sh "$(dirname "$0")/to-server.sh" "$@"; exit 0; }
    case $input in *'"last_assistant_message"'*) ;; *) drop "$@" ;; esac
    transcript=$(printf '%s\n' "$input" | sed -n 's/.*"transcript_path":"\([^"\\]*\)".*/\1/p')
    # Whole token only: `s-abcdef` is no label, and neither is `xsession: s-abcd`.
    label=$(grep -oE '(^|[^A-Za-z0-9]|\\n)session: s-[0-9a-f]{4}([^0-9a-f]|$)' "$transcript" 2>/dev/null |
      tail -n 1 | sed 's/.*session: \(s-[0-9a-f]\{4\}\).*/\1/')
    if [ -z "$label" ]; then drop "$@"; fi
    export UKT_SESSION=$label
    ;;
esac

printf '%s\n' "$input" | sh "$(dirname "$0")/to-server.sh" "$@"
exit 0
