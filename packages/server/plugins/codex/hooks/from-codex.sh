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
# Whatever goes wrong the hook succeeds and says nothing: the session goes on.

input=$(cat)
event=${1:-}

output=$(codex mcp list --json 2>/dev/null)
listed=$(printf '%s\n' "$output" | awk '
  /^  \{/ { url = ""; env = ""; name = ""; off = "" }
  /^    "name":/ { sub(/.*"name": *"/, ""); sub(/",?$/, ""); name = $0 }
  /^    "enabled": *false/ { off = 1 }
  /"url":/ { sub(/.*"url": *"/, ""); sub(/",?$/, ""); url = $0 }
  /"bearer_token_env_var":/ { sub(/.*"bearer_token_env_var": *"?/, ""); sub(/"?,?$/, ""); env = $0 }
  /^  \}/ { if (name == "uketsugi" && off == "") { print url; print env; exit } }')
url=$(printf '%s\n' "$listed" | sed -n '1s#/mcp/*$##p')
if [ -z "$url" ]; then exit 0; fi
variable=$(printf '%s\n' "$listed" | sed -n '2p')
token=
case $variable in
  '' | null) ;;
  *[!A-Za-z0-9_]*) exit 0 ;;
  *) token=$(eval "printf %s \"\${$variable:-}\"") ;;
esac
export CLAUDE_PLUGIN_OPTION_URL=$url CLAUDE_PLUGIN_OPTION_TOKEN=$token
export CLAUDE_PLUGIN_OPTION_CAPTURE=${UKT_TURNS:-}
export UKT_CLIENT=codex-mcp-client

[ "$event" = SessionStart ] && export UKT_ROAD='GET /api/connect'
printf '%s\n' "$input" | sh "$(dirname "$0")/to-server.sh" "$@" >/dev/null 2>&1
exit 0
