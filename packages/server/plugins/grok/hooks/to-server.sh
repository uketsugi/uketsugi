#!/bin/sh
# Sends what Claude Code hands a hook on to the uketsugi server, with the origin remote of the
# directory the session started in. Where it cannot tell that the origin names a project, it also
# sends the machine's name and that directory, which then name the project. Two hooks name their
# event as the first argument: the start of a session, whose answer alone is printed, as the
# hook's output, and a prompt, which is sent only where the server has a model to read it.
#
# Whatever goes wrong (no server, a token it refuses, no curl) the hook succeeds and the session
# goes on. The start of a session is the one event that says so: it prints a one-line warning of
# this script's own words, which Claude Code shows its person, since memory is otherwise off with
# nobody told. A server that is still starting (it answers 503 meanwhile) is waited for, up to
# ten seconds, because a session's start is the one chance to hand it the block and the brief;
# any other failure to get an answer is waited for two, and a try at the start is cut only when the ten seconds are used. Every other event waits three seconds at most.
#
# Grok's plugin runs this script too, by `plugins/grok/hooks/from-grok.sh`, from a copy of this file
# that `pnpm generate` writes (Grok copies a plugin's folder alone) and a test holds equal, which gives
# it the address and token that Claude Code gives as the plugin's options, and what differs for Grok in these:
# UKT_SESSION, the display id of the session the hook speaks for, sent in a header of its own;
# UKT_CLIENT, the MCP client name of a harness that is not Claude Code, which keys its sessions (Codex's plugin, `plugins/codex/hooks/from-codex.sh`, runs this script from a copy too);
# UKT_HOLD_ID, Grok's own session id, which has a prompt held until the turn's end, when UKT_SESSION is known, and UKT_UNSENT, which says the turn ends where nothing is sent, so the held prompt is deleted;
# UKT_ROAD, `GET /api/connect` for a start, which only asks whether the server answers, because Grok
# hands nothing a start prints to its model; UKT_REFUSED and UKT_UNREACHABLE, the warnings
# where the token is refused and the server cannot be reached, which tell Grok's person what to do.

url=${CLAUDE_PLUGIN_OPTION_URL%/}
if [ -z "$url" ]; then exit 0; fi
# Grok also runs Claude Code's plugin, with its own session's id. Only a start is of use there: any
# other event would open a session of Claude Code's for Grok's id and leave a second note on it,
# beside the one Grok's plugin leaves on the session itself. Grok's plugin sets one of the two.
if [ -n "${GROK_SESSION_ID:-}" ] && [ -z "${UKT_ROAD:-}${UKT_SESSION:-}${UKT_HOLD_ID:-}" ] && [ "${1:-}" != SessionStart ]; then exit 0; fi
if ! command -v curl >/dev/null 2>&1; then
  if [ "${1:-}" = SessionStart ]; then
    echo '{"systemMessage":"The Uketsugi plugin needs `curl` and does not find it, so this session has no memory. Install curl, then start a new session."}'
  fi
  exit 0
fi
# A server on this machine that you alone use takes no token; any other is sent the one you gave.
token=${CLAUDE_PLUGIN_OPTION_TOKEN:-}
authorization=${token:+header = \"Authorization: Bearer $token\"}

# What you ask and the agent's final answer of each turn are sent where the server has a language
# model to read them, unless you turned that off (the plugin's `capture` option, on as installed).
# A server says at a session's start whether a model reads your sessions, and this script keeps its
# answer in a file for the sessions after it, so that a prompt is never held up to ask. Where the
# server has none, nothing of a prompt leaves this machine. Each turn is sent with a header that
# says so, and the server keeps it for its language model alone.
state=${CLAUDE_PLUGIN_DATA:-${TMPDIR:-/tmp}/uketsugi-$(id -u 2>/dev/null)}
flag=$state/reading-$(printf %s "$url" | cksum | cut -d' ' -f1)
case ${CLAUDE_PLUGIN_OPTION_CAPTURE:-} in
  false | False | FALSE | 0 | no | off) capture= ;;
  *) if [ -f "$flag" ]; then capture=true; else capture=; fi ;;
esac
if [ "${1:-}" = UserPromptSubmit ] && [ -z "$capture" ]; then exit 0; fi
# A harness that cannot name the session at a prompt (Grok's, which names it by what the session's
# own results said) has the prompt held until the turn's end, when the session is known: it sets
# UKT_HOLD_ID to the id of its own session, and the Stop that follows sends the held prompt first.
held=
if [ -n "${UKT_HOLD_ID:-}" ]; then held=$state/held-$UKT_HOLD_ID; fi
# A turn that ends where nothing can be sent (no session label, or a shutdown) drops its prompt, and a
# start clears what a session that died left: a hold older than the twelve hours a turn may run.
if [ -n "${UKT_UNSENT:-}" ]; then
  if [ -n "$held" ]; then rm -f "$held"; fi
  exit 0
fi
if [ "${1:-}" = SessionStart ] && [ -d "$state" ]; then
  find "$state" -name 'held-*' -type f -mmin +720 -exec rm -f {} + 2>/dev/null
  # Each start keeps the server's headers in a file of its own and removes it; one a killed start left is older than any start may run.
  find "$state" -name 'headers.*' -type f -mmin +60 -exec rm -f {} + 2>/dev/null
fi
if [ "${1:-}" = UserPromptSubmit ] && [ -n "$held" ]; then
  (umask 077; mkdir -p "$state" && cat >"$held") 2>/dev/null
  exit 0
fi

# The remote names the project, as `git remote get-url origin` does for the agent. A password
# written into it stays here, and so does what a header cannot hold.
origin=$(git -C "${CLAUDE_PROJECT_DIR:-.}" remote get-url origin 2>/dev/null |
  sed -e 's#^\([A-Za-z+.-]*://\)[^/@]*@#\1#' | tr -d '"\\\r\n')

# This machine's name and the directory the session started in name its project where the origin
# does not. They are sent only where this script cannot tell that the origin names one, so a
# server that is not on this machine learns neither for an ordinary repository. The script tells
# where the origin is a URL (https, ssh, git, ftp) or `host:path` whose path is exactly
# `owner/name`. That is a narrower rule than the server's (`parseProject`), on purpose: for any
# other remote, such as a GitLab subgroup, the two are sent, and the server then uses the origin
# and ignores them. What this test accepts the server accepts too (a test holds that over many
# odd shapes), so no session loses its project.
part='([A-Za-z0-9_~-]|\.[A-Za-z0-9_~-])[A-Za-z0-9._~-]*'
host='[A-Za-z0-9._-]+'
if printf %s "$origin" | LC_ALL=C grep -qE "^((https?|ssh|git|git\+ssh|ssh\+git|ftps?)://($host@)?$host(:[0-9]*)?/|($host@)?[A-Za-z0-9._-]{2,}:/?)$part/$part/?$" &&
  ! printf %s "$origin" | grep -qiE '/\.git/?$'; then
  place=
else
  # Each is sent with every byte as %xx: a directory can hold a quote, a backslash, a newline or
  # any character, and a header and curl's settings hold none of those.
  encode() { printf %s "$1" | od -An -v -tx1 | tr -d ' \n' | sed 's/../%&/g'; }
  machine=$(encode "$(uname -n 2>/dev/null)")
  directory=$(encode "${CLAUDE_PROJECT_DIR:-}")
  place="header = \"X-Uketsugi-Machine: $machine\"
header = \"X-Uketsugi-Directory: $directory\""
fi

# curl reads the token and the remote from a file descriptor, never from its command line, where
# every user of the machine could read them. It reads no settings file of the person's (-q). It
# prints the answer and then, on a line of its own, the answer's status (000 where none came) and
# the seconds it took to connect (0.000000 where it never did).
input=$(cat)
road=${UKT_ROAD:-POST /api/hooks/claude-code}
# A GET, which only asks whether the server answers, carries nothing of what the hook was handed.
case $road in GET\ *) carry= ;; *) carry='--data-binary @-' ;; esac
send() {
  printf %s "$1" |
    curl -q --silent --connect-timeout 1 --max-time ${limit:-3} --config /dev/fd/3 ${headers:+--dump-header /dev/fd/4} \
      --write-out '\n%{http_code} %{time_connect}' --request "${road%% *}" $carry "$url${road#* }" 3<<HEADERS
$authorization
header = "Content-Type: application/json"
header = "X-Uketsugi-Origin: $origin"
$place
header = "X-Uketsugi-Capture: $capture"
header = "X-Uketsugi-Session: ${UKT_SESSION:-}"
header = "X-Uketsugi-Client: ${UKT_CLIENT:-}"
HEADERS
}
newline='
'
# A session's start also learns from the answer's headers whether a model reads this person's sessions.
headers=
if [ "${1:-}" = SessionStart ] && (umask 077; mkdir -p "$state") 2>/dev/null && [ -w "$state" ]; then headers=$(mktemp "$state/headers.XXXXXX" 2>/dev/null) || headers=; fi
if [ -n "$held" ] && [ -f "$held" ]; then
  if [ -n "$capture" ]; then send "$(cat "$held")" 4>/dev/null >/dev/null; fi
  rm -f "$held"
fi
began=$(date +%s)
patience=2
starting=
waited=
while :; do
  # A start uses the time it has: a server that is busy may need most of the ten seconds for its one answer,
  # which a try cut at three would never get. Any other event is given three seconds, for the harness's limit is five.
  if [ "${1:-}" = SessionStart ]; then
    limit=$((10 - ($(date +%s) - began)))
    [ "$limit" -ge 3 ] || limit=3
  fi
  reply=$(send "$input" 4>"${headers:-/dev/null}")
  code=$?
  tail=${reply##*"$newline"}
  status=${tail%% *}
  connected=${tail#* }
  answer=${reply%"$newline"*}
  # Only two things mean a server that is starting: its own 503, and a connection that was made
  # and not answered before curl's time ran out (curl's 28), which a loaded machine shows. A
  # failure of any other kind (refused, not found, a handshake, a reset) is not guessed at.
  case $connected in 0 | 0.000000 | "") made= ;; *) made=1 ;; esac
  if [ "$status" = 503 ] || { [ "$status" = 000 ] && [ "$code" -eq 28 ] && [ -n "$made" ]; }; then
    starting=1
    patience=10
  fi
  # Only a session's start waits, and only for a server that is starting or not yet listening.
  if [ "${1:-}" != SessionStart ] || { [ "$status" != 503 ] && [ "$status" != 000 ]; } ||
    [ $(($(date +%s) - began)) -ge "$patience" ]; then break; fi
  waited=1
  sleep 0.5
done

if [ -n "$headers" ]; then
  if [ "$status" = 200 ] && grep -qiE '^x-uketsugi-reading: *true' "$headers"; then
    : >"$flag"
  else
    rm -f "$flag"
  fi
  rm -f "$headers"
fi

# Claude Code does what a hook's output says: it can keep the agent from stopping, end the session
# or approve a call. Whatever answers at the address, this prints one of two things, and only at
# the start of a session: one line that is a context for the agent and nothing else, or a warning
# of this script's own words for its person, with a line to the agent of what is wrong, so that an
# agent asked what it remembers can say that its memory is not reachable and why.
context='\{"hookSpecificOutput":\{"hookEventName":"SessionStart","additionalContext":"([^"\\]|\\.)*"\}\}'
if [ "${1:-}" = SessionStart ]; then
  warn=
  why=
  case $status in
    200)
      if [ "$(printf '%s\n' "$answer" | wc -l)" -eq 1 ] &&
        printf '%s\n' "$answer" | LC_ALL=C grep -qxE "$context"; then
        if [ -n "$waited" ]; then
          # The harness may have given up on the server's tools while this waited: say so, beside the context.
          printf '%s\n' "$answer" | sed 's/^{/{"systemMessage":"Uketsugi was still starting when this session began, so its tools may be missing: if `\/mcp` shows uketsugi as failed, reconnect it there.",/'
        else
          printf '%s\n' "$answer"
        fi
      fi
      ;;
    401 | 403)
      why='its server refused the token this plugin sends'
      warn=${UKT_REFUSED:-'Uketsugi refused the token this plugin sends, so this session has no memory. Run `ukt token` where the server runs, give it to the plugin with `/plugin configure uketsugi@uketsugi`, then start a new session.'}
      ;;
    503 | 000)
      if [ -n "$starting" ]; then
        why='its server was still starting, or too busy to answer'
        warn='Uketsugi is still starting (or too busy to answer), so this session began without its memory. Start a new session in a minute; if this keeps happening, `ukt doctor` on the server'"'"'s machine says why.'
      else
        why='its server could not be reached'
        warn=${UKT_UNREACHABLE:-'Uketsugi could not be reached, so this session has no memory. If you only just started the server, start a new session in a moment; if not, start it with `ukt serve`. `ukt doctor` says what is wrong, and the address in the plugin'"'"'s options (`/plugin configure uketsugi@uketsugi`) is what to check.'}
      fi
      ;;
    *)
      why="its server answered with an error (HTTP $status)"
      warn="Uketsugi answered with an error (HTTP $status), so this session has no memory. \`ukt doctor\` on the server's machine says what is wrong."
      ;;
  esac
  if [ -n "$warn" ]; then
    printf '{"systemMessage":"%s","hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"Uketsugi, this person'"'"'s shared memory, is not reachable in this session: %s. If you are asked what you remember, say that, and why; do not say that there is none."}}\n' "$warn" "$why"
  fi
fi
exit 0
