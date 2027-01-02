# Sourced by `from-codex.sh` and `from-antigravity.sh` (Antigravity's plugin has a copy that `pnpm
# generate` writes and a test holds equal): hands a turn's work on to a process of its own, so that the
# hook ends at once and nobody waits however long the server stands still. The process lives on after
# the hook has ended (Codex and Antigravity both let it, in a terminal and headless), and the events
# go one at a time, in the order they came: the lock is a folder in `$state`, taken before anything is
# asked, and one that is over a minute old is a dead one's.
#
#   queued <command> [argument...]    runs the command in that process; its output is dropped
queued() {
  (
    tries=0
    until (umask 077; mkdir -p "$state" && mkdir "$state/sending") 2>/dev/null; do
      if [ -n "$(find "$state/sending" -maxdepth 0 -mmin +1 2>/dev/null)" ]; then rmdir "$state/sending" 2>/dev/null; fi
      tries=$((tries + 1))
      [ "$tries" -lt 120 ] || break
      sleep 0.1
    done
    "$@" >/dev/null 2>&1
    rmdir "$state/sending" 2>/dev/null
  ) >/dev/null 2>&1 </dev/null &
}
