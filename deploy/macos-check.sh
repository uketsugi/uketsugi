#!/bin/bash
# Checks a release on a Mac, from a hosted runner or a person's own machine, and reports all of it.
#
#   deploy/macos-check.sh <release folder> [<output folder>]
#
# The release folder is what deploy/build.sh made (install.sh and the two archives, and in earlier/ the
# same tree built again under another version number, for the upgrade check), built with
# UKT_RELEASE_URL=http://127.0.0.1:8765 so that `curl .../install.sh | sh` works from the server this
# script starts on that port. Everything runs in a scratch home; nothing of the person's is touched,
# except that the service is a real launchd agent of their login session, which the checks remove.
#
# It never stops at the first failure: each check runs, and what each command printed is kept in the
# output folder (<check>.log), with one line a check in report.txt: PASS, FAIL or SKIP and why. The
# exit status is 1 where any check failed. The output is made to be uploaded: it holds the logs and
# the report and nothing else (the scratch homes are in <output folder>.scratch).
#
# Written for bash 3.2, which is the one a Mac has.
set -u

# Started again by launchd from inside the desktop session, to run the service checks there.
mode=all
if [ "${1:-}" = --service-section ]; then mode=service; shift; fi

orig_path=$PATH
release=$(cd "${1:?usage: macos-check.sh <release folder> [<output folder>]}" && pwd -P)
mkdir -p "${2:-macos-check-out}"
out=$(cd "${2:-macos-check-out}" && pwd -P)
# The scratch homes (unpacked releases, the model, the server's data and token) are beside the output
# folder and not in it: the output is what is uploaded.
work=$out.scratch
mkdir -p "$work"
here=$(cd "$(dirname "$0")/.." && pwd -P)
label=io.github.uketsugi
port=8765
uid=$(id -u)
mac=no
if [ "$(uname -s)" = Darwin ]; then mac=yes; fi
if [ "$mode" = all ]; then : >"$out/report.txt"; fi

# note <text>: a line in the report that is not a check.
note() { printf 'NOTE %s\n' "$*" >>"$out/report.txt"; }

# check <name> <function>: runs the function with its output kept in <name>.log. It passes where
# the function returns 0, is skipped where it returns 77 (the reason is its last line), else fails.
check() {
  local name=$1 status
  # In a subshell, so that what one check sets (HOME, PATH, SHELL) is not there for the next.
  ( "$2" ) >"$out/$name.log" 2>&1
  status=$?
  case $status in
    0) printf 'PASS %s\n' "$name" ;;
    77) printf 'SKIP %s: %s\n' "$name" "$(tail -n 1 "$out/$name.log")" ;;
    *) printf 'FAIL %s: %s\n' "$name" "$(tail -n 1 "$out/$name.log")" ;;
  esac >>"$out/report.txt"
}

# use_home <name>: the scratch home of that name is HOME, with the ordinary PATH.
use_home() {
  HOME=$work/home-$1
  export HOME
  PATH=$orig_path
  unset UKT_LIB_DIR UKT_BIN_DIR
}

# fresh_home <name>: a new, empty scratch home, which becomes HOME.
fresh_home() {
  rm -rf "$work/home-$1"
  mkdir -p "$work/home-$1"
  use_home "$1"
}

serve_release() {
  (cd "$release" && exec python3 -m http.server "$port" --bind 127.0.0.1) >"$out/release-server.log" 2>&1 &
  server_pid=$!
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    curl -fsS -o /dev/null "http://127.0.0.1:$port/install.sh" 2>/dev/null && return 0
    sleep 0.5
  done
  return 1
}

# ---- what the design rests on: answered, not judged ------------------------------------------

facts() {
  echo "image: ${ImageOS:-?} ${ImageVersion:-?}"
  uname -a
  if [ "$mac" = no ]; then echo "not a Mac: only the answers that exist are given"; fi
  sw_vers 2>&1
  echo "hw.optional.arm64: $(sysctl -n hw.optional.arm64 2>&1)"
  echo "sysctl.proc_translated: $(sysctl -n sysctl.proc_translated 2>&1)"
  echo "launchctl managername: $(launchctl managername 2>&1)"
  launchctl print "gui/$uid" >/dev/null 2>&1
  echo "launchctl print gui/<uid> exit code: $?"
  echo "launchctl list, first lines (the columns the product reads):"
  launchctl list 2>&1 | head -n 3
  arch -x86_64 /usr/bin/true >/dev/null 2>&1
  echo "arch -x86_64 works: exit code $?"
  [ "$mac" = yes ] || { echo "not a Mac: the answers above are of this machine"; return 77; }
}

# ---- clause 9: the install line's route --------------------------------------------------------

# install_route <name> <shell> [prefix]: the install line as a person types it, then the line it
# prints for that shell, then a new login shell of that kind.
install_route() {
  local name=$1 shell=$2 prefix=${3:-}
  fresh_home "$name"
  # No `ukt` is on the PATH of a shell that has not been told: only the tools the line needs are.
  export SHELL=$shell PATH=/usr/bin:/bin:/usr/sbin:/sbin
  # shellcheck disable=SC2086
  $prefix sh -c "curl -fsSL http://127.0.0.1:$port/install.sh | sh" || return 1
  echo "--- quarantine marks on what was installed (none expected):"
  if command -v xattr >/dev/null 2>&1; then
    xattr -lr "$HOME/.local" 2>/dev/null | grep -c quarantine
  else
    echo "no xattr on this machine"
  fi
  "$HOME/.local/bin/ukt" --version || return 1
  # The printed line, run as it was printed.
  local printed
  printed=$($prefix sh -c "curl -fsSL http://127.0.0.1:$port/install.sh | sh" 2>&1 | sed -n 's/^  \(echo .*\)$/\1/p')
  [ -n "$printed" ] || { echo "the installer printed no line for the PATH"; return 1; }
  sh -c "$printed" || return 1
  # A Mac's Terminal opens login shells; a Linux terminal does not.
  local flags=-i
  if [ "$mac" = yes ]; then flags=-li; fi
  found=$("$shell" $flags -c 'command -v ukt' </dev/null 2>/dev/null | tail -n 1)
  echo "a new login shell of $shell finds: $found"
  [ "$found" = "$HOME/.local/bin/ukt" ]
}
install_zsh() { command -v zsh >/dev/null || { echo "no zsh"; return 77; }; install_route zsh "$(command -v zsh)"; }
install_bash() { install_route bash /bin/bash; }
install_rosetta() {
  [ "$mac" = yes ] || { echo "not a Mac"; return 77; }
  arch -x86_64 /usr/bin/true 2>/dev/null || { echo "this image has no Rosetta"; return 77; }
  install_route rosetta /bin/bash "arch -x86_64"
}

# ---- clauses 10 to 12: the service -------------------------------------------------------------

ukt() { "$HOME/.local/bin/ukt" "$@"; }

# waits up to $2 seconds for the command $1 to succeed; prints how long it took.
within() {
  local began=$SECONDS
  while ! eval "$1" >/dev/null 2>&1; do
    [ $((SECONDS - began)) -lt "$2" ] || { echo "not within $2 s"; return 1; }
    sleep 1
  done
  echo "after $((SECONDS - began)) s"
}

server_url() { sed -n 's/.*"url": *"\([^"]*\)".*/\1/p' "$HOME/.local/share/uketsugi/server.json" 2>/dev/null | head -n 1; }
answers() { curl -fsS "$(server_url)/api/capabilities" >/dev/null; }
pid_of_server() { launchctl list | awk -v l="$label" '$3 == l && $1 ~ /^[0-9]+$/ { print $1 }'; }

# A fact is stored and found again by its meaning, by the server of the home in use.
# With --find the fact is not stored again: it has to be in the store already.
fact_check() { (cd "$here" && node --conditions=@uketsugi/source packages/cli/test/fact-check.ts "$(server_url)/mcp" "$(ukt token)" "$@"); }

service_setup() {
  fresh_home service
  sh -c "curl -fsSL http://127.0.0.1:$port/install.sh | sh" || return 1
  ukt setup --yes || return 1
  ukt doctor || return 1
  plutil -lint "$HOME/Library/LaunchAgents/$label.plist" || return 1
  fact_check
}

service_kill() {
  use_home service
  local before after began
  before=$(pid_of_server)
  [ -n "$before" ] || { echo "the server is not running"; return 1; }
  kill -9 "$before"
  began=$SECONDS
  within 'answers' 60 || return 1
  after=$(pid_of_server)
  echo "SIGKILL of process $before: answers again with process $after, $((SECONDS - began)) s later"
  [ "$after" != "$before" ]
}

# The server prints no line when it stops, so "stopped in good order" is read from what only a
# clean close leaves behind: its record of where it listens (server.json) is removed, and the data
# folder's lock (the folder lock) is released once the store is closed. A server that was killed
# leaves both (shown on Linux: SIGTERM removes them, SIGKILL leaves them). The process was told to
# stop by launchd's SIGTERM, and the question probe `term` shows launchd sends it and waits.
service_stop() {
  use_home service
  local data="$HOME/.local/share/uketsugi" began pid
  pid=$(pid_of_server)
  [ -e "$data/server.json" ] && [ -e "$data/lock" ] || { echo "a running server has no server.json and lock: the check cannot tell a clean close"; return 1; }
  began=$SECONDS
  launchctl bootout "gui/$uid/$label" || return 1
  within '! launchctl list | grep -q '"$label" 30 || return 1
  echo "bootout: the label was gone $((SECONDS - began)) s later"
  sleep 15
  [ -z "$(pid_of_server)" ] || { echo "it started again by itself"; return 1; }
  kill -0 "$pid" 2>/dev/null && { echo "process $pid is still there"; return 1; }
  if [ -e "$data/server.json" ] || [ -e "$data/lock" ]; then
    echo "the server was killed and did not close: server.json or the lock is left"
    ls -a "$data"
    return 1
  fi
  echo "the server closed in good order: server.json removed and the lock released"
  launchctl bootstrap "gui/$uid" "$HOME/Library/LaunchAgents/$label.plist" || return 1
  within 'answers' 60 || return 1
  fact_check
}

# The lines a person is given for their service (stop, start, restart), as the product prints them,
# are typed here as they are, and the server is seen to follow each.
printed_line() {
  (cd "$here" && node --conditions=@uketsugi/source --input-type=module -e "
    import { launchd } from './packages/cli/src/launchd.ts';
    const lines = launchd.commands(
      { file: process.env.HOME + '/Library/LaunchAgents/$label.plist', loaded: true },
      { dataDir: process.env.HOME + '/.local/share/uketsugi' },
    );
    console.log(lines['$1']);")
}

service_lines() {
  use_home service
  local line before after began
  line=$(printed_line restartNow) || return 1
  before=$(pid_of_server)
  echo "restart line: $line"
  began=$SECONDS
  sh -c "$line" || return 1
  # The old server may still answer for a moment: wait for a new process, and then for its answer.
  within '[ -n "$(pid_of_server)" ] && [ "$(pid_of_server)" != "'"$before"'" ]' 60 || { echo "the restart line did not start a new server"; return 1; }
  within 'answers' 60 || return 1
  after=$(pid_of_server)
  echo "restart: process $before, then $after, answering $((SECONDS - began)) s after the line was typed"
  line=$(printed_line stop) || return 1
  echo "stop line: $line"
  sh -c "$line" || return 1
  within '! launchctl list | grep -q '"$label" 30 || return 1
  line=$(printed_line start) || return 1
  echo "start line: $line"
  sh -c "$line" || return 1
  within 'answers' 60 || return 1
  echo "the three lines worked"
}

# The upgrade is from a different release: the release folder's earlier/ holds this tree built again
# under another version number (the workflow makes it, because no earlier release of the Mac exists).
# It is put in place over what set-up installed, the release is installed over it by the install line,
# and the version before is put back. The fact set-up stored is looked for, and not stored again, after
# the upgrade and after the rollback: a store that was lost on the way fails the check.
service_upgrade() {
  use_home service
  local was now
  [ -f "$release/earlier/install.sh" ] || { echo "the release folder has no earlier/: there is no other release to upgrade from"; return 1; }
  sh "$release/earlier/install.sh" || return 1
  within 'answers' 60 || return 1
  was=$(ukt --version) || return 1
  fact_check --find || { echo "the fact set-up stored is not in the store before the upgrade"; return 1; }
  sh -c "curl -fsSL http://127.0.0.1:$port/install.sh | sh" || return 1
  within 'answers' 60 || return 1
  now=$(ukt --version) || return 1
  echo "upgraded from $was to $now"
  [ "$now" != "$was" ] || { echo "the upgrade left the same version"; return 1; }
  ukt doctor || return 1
  fact_check --find || return 1
  ukt rollback --yes || return 1
  within 'answers' 60 || return 1
  [ "$(ukt --version)" = "$was" ] || { echo "rollback did not bring back $was"; return 1; }
  fact_check --find
}

service_uninstall() {
  use_home service
  ukt uninstall --yes || return 1
  ! launchctl list | grep -q "$label" || { echo "the label is still there"; return 1; }
  [ ! -e "$HOME/Library/LaunchAgents/$label.plist" ] || { echo "the plist is still there"; return 1; }
}

# The service section, which a runner's step may have to run from inside the desktop session.
service_checks() {
  check service-setup service_setup
  check service-kill service_kill
  check service-stop service_stop
  check service-lines service_lines
  check service-upgrade-rollback service_upgrade
  check service-uninstall service_uninstall
}

# ---- what a hosted runner's design assumes: one-time agents answer the table of questions -------

# probe_agent <name> <shell script>: a one-time agent of the session that runs the script; its
# output is in <name>.agent.log.
probe_agent() {
  local name=$1 script=$2 plist=$out/probe-$1.plist
  cat >"$plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>probe.$name</string>
<key>ProgramArguments</key><array><string>/bin/sh</string><string>-c</string><string>$script</string></array>
<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
<key>ExitTimeOut</key><integer>60</integer>
<key>StandardOutPath</key><string>$out/$name.agent.log</string>
<key>StandardErrorPath</key><string>$out/$name.agent.log</string>
</dict></plist>
EOF
  : >"$out/$name.agent.log"
  launchctl bootstrap "gui/$uid" "$plist"
}
drop_agent() { launchctl bootout "gui/$uid/probe.$1" 2>/dev/null; }

questions() {
  local slow_failed=no
  # Does the agent get SIGTERM on bootout, and does it close, and how long until the label is gone?
  probe_agent term 'trap "echo TERM at $(date +%s); sleep 1; echo closed; exit 0" TERM; echo started; while :; do sleep 1; done' || return 1
  sleep 3
  began=$SECONDS
  launchctl bootout "gui/$uid/probe.term"
  while launchctl list | grep -q probe.term; do sleep 0.2; done
  echo "bootout: label gone $((SECONDS - began)) s later"
  cat "$out/term.agent.log"
  # What does kickstart -k send, and does it wait for a clean close?
  probe_agent kick 'trap "echo TERM; sleep 1; echo closed; exit 0" TERM; trap "echo INT" INT; trap "echo HUP" HUP; echo started; while :; do sleep 1; done' || return 1
  sleep 3
  launchctl kickstart -k "gui/$uid/probe.kick"
  sleep 4
  echo "--- after kickstart -k (a line TERM and closed means it was told to stop and given time; none means it was killed):"
  cat "$out/kick.agent.log"
  drop_agent kick
  # Does kickstart -k wait for a server that takes 20 s to close, or kill it at the old 5 s? The
  # handler is a function so that its timestamps are taken when it runs, not when it is defined.
  # This fails the check where the server was not given its 20 s.
  probe_agent slow 'closing() { echo "TERM at $(date +%s)"; sleep 20; echo "closed at $(date +%s)"; exit 0; }; trap closing TERM; echo "started at $(date +%s)"; while :; do sleep 1; done' || return 1
  sleep 3
  launchctl kickstart -k "gui/$uid/probe.slow"
  sleep 32
  echo "--- after kickstart -k of a server that takes 20 s to close:"
  cat "$out/slow.agent.log"
  local term_at closed_at started_again
  term_at=$(sed -n 's/^TERM at //p' "$out/slow.agent.log" | head -n 1)
  closed_at=$(sed -n 's/^closed at //p' "$out/slow.agent.log" | head -n 1)
  started_again=$(sed -n 's/^started at //p' "$out/slow.agent.log" | sed -n 2p)
  if [ -n "$term_at" ] && [ -n "$closed_at" ] && [ -n "$started_again" ] \
    && [ $((closed_at - term_at)) -ge 19 ] && [ "$started_again" -ge "$closed_at" ]; then
    echo "kickstart -k waited: TERM, closed $((closed_at - term_at)) s later, started again $((started_again - closed_at)) s after that"
  else
    echo "KICKSTART DID NOT WAIT for a slow close: it is not the restart line a person can be given"
    slow_failed=yes
  fi
  drop_agent slow
  # What an ExitTimeOut of 60 loads as (the text is read by a person, not by the product).
  probe_agent exit 'echo started; while :; do sleep 1; done' || return 1
  sleep 2
  launchctl print "gui/$uid/probe.exit" 2>&1 | grep -i 'exit.*timeout' || echo "print shows no exit timeout line"
  drop_agent exit
  # Does a start soon after a bootout wait for the throttle?
  probe_agent throttle 'echo started at $(date +%s); sleep 600' || return 1
  sleep 2
  launchctl bootout "gui/$uid/probe.throttle"
  while launchctl list | grep -q probe.throttle; do sleep 0.2; done
  : >"$out/throttle.agent.log"
  began=$(date +%s)
  launchctl bootstrap "gui/$uid" "$out/probe-throttle.plist"
  while ! grep -q 'started at' "$out/throttle.agent.log"; do sleep 0.2; done
  echo "a start right after a bootout began $(( $(date +%s) - began )) s later"
  drop_agent throttle
  # How many bytes does a server that cannot start print, and how often is it tried?
  probe_agent failing 'echo "uketsugi could not start: the store is locked by another process (a line like the real one)"; exit 1' || return 1
  sleep 35
  echo "in 35 s a server that cannot start was tried $(wc -l <"$out/failing.agent.log") times, $(wc -c <"$out/failing.agent.log") bytes"
  # Does kickstart -k start a loaded agent that is waiting out its throttle at once?
  probe_agent failing2 'echo "started at $(date +%s)"; exit 1' || return 1
  sleep 2
  before=$(wc -l <"$out/failing2.agent.log")
  launchctl kickstart -k "gui/$uid/probe.failing2"
  sleep 1
  echo "kickstart -k of an agent that keeps failing: $before lines before, $(wc -l <"$out/failing2.agent.log") a second after"
  drop_agent failing2
  drop_agent failing
  [ "$slow_failed" = no ]
}

# ---- clauses 13 and 14: the hook and the model, with this machine's own tools --------------------

hook() {
  (cd "$here" && pnpm vitest run packages/server/test/to-server-script.test.ts)
}

retrieval() {
  use_home service
  local model="$HOME/.local/share/uketsugi/model"
  [ -d "$model" ] || { echo "no model was set up in this home"; return 77; }
  (cd "$here" && UKT_MODEL_DIR=$model pnpm vitest run -c deploy/vitest.config.js retrieval-on-this-machine)
}

vectors() {
  use_home service
  local model="$HOME/.local/share/uketsugi/model"
  [ -d "$model" ] || { echo "no model was set up in this home"; return 77; }
  (cd "$here" && UKT_MODEL_DIR=$model pnpm vitest run -c deploy/vitest.config.js recorded-vectors)
}

# ---- the run -----------------------------------------------------------------------------------

if [ "$mode" = service ]; then
  check questions questions
  service_checks
  touch "$out/service-section.done"
  exit 0
fi

serve_release || { echo "the release folder could not be served on port $port" >&2; exit 2; }
trap 'kill "$server_pid" 2>/dev/null' EXIT

check facts facts
check install-zsh install_zsh
check install-bash install_bash
check install-rosetta install_rosetta

service_names="questions service-setup service-kill service-stop service-lines service-upgrade-rollback service-uninstall"
skip_service() { for name in $service_names; do printf 'SKIP %s: %s\n' "$name" "$1" >>"$out/report.txt"; done; }

# The service checks need the desktop session, "Aqua": a shell outside it is told by the product
# that it cannot reach the service, and is right.
session=$(launchctl managername 2>/dev/null)
if [ "$mac" = no ]; then
  # `ukt setup` here would meet this machine's own service manager.
  skip_service "not a Mac"
elif [ "$session" = Aqua ]; then
  note "this step's shell is in the Aqua session"
  check questions questions
  service_checks
elif launchctl print "gui/$uid" >/dev/null 2>&1; then
  note "this step's shell is in the \"$session\" session; gui/$uid exists, so the service checks run from a one-time agent"
  self=$(cd "$(dirname "$0")" && pwd -P)/$(basename "$0")
  agent=$out/service-section.plist
  cat >"$agent" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>probe.section</string>
<key>ProgramArguments</key><array><string>/bin/bash</string><string>$self</string><string>--service-section</string><string>$release</string><string>$out</string></array>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>/usr/bin:/bin:/usr/sbin:/sbin:$(dirname "$(command -v node)"):$(dirname "$(command -v pnpm)")</string></dict>
<key>RunAtLoad</key><true/>
<key>StandardOutPath</key><string>$out/service-section.log</string>
<key>StandardErrorPath</key><string>$out/service-section.log</string>
</dict></plist>
EOF
  if launchctl bootstrap "gui/$uid" "$agent"; then
    within '[ -e "$out/service-section.done" ]' 1500 >/dev/null || note "the service section did not finish in 25 minutes"
    launchctl bootout "gui/$uid/probe.section" 2>/dev/null
  else
    skip_service "the one-time agent could not be loaded into gui/$uid"
  fi
else
  note "gui/$uid does not exist: the service checks are owed to a person with a Mac"
  skip_service "no gui/$uid domain on this machine"
fi
check hook hook
check vectors vectors
check retrieval retrieval

cat "$out/report.txt"
! grep -q '^FAIL' "$out/report.txt"
