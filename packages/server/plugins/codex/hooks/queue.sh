# Sourced by `from-codex.sh` and `from-antigravity.sh` (Antigravity's plugin has a copy that `pnpm
# generate` writes and a test holds equal): hands a turn's work on to a process of its own, so that the
# hook ends at once and nobody waits however long the server stands still. The process lives on after
# the hook has ended (Codex and Antigravity both let it, in a terminal and headless).
#
# The events go one at a time, in the order the hooks ran. Each hook takes a ticket before it ends, a
# folder numbered one above the last in `$state/queue` (made by `mkdir`, which two hooks cannot both
# win), and its process waits until its ticket is the lowest, does its work and gives the ticket back.
# A ticket whose process is gone stops nobody: the hook writes the process's id in its ticket, and the
# next in line takes away the lowest ticket when that process is gone, when it has no id after six
# seconds (its hook was killed before writing it), or when it has stayed the lowest for thirty (every
# send is bounded well within that, and a process number may by then be another process's). A long
# queue keeps its order: the time is counted from when a ticket became the lowest, not from its making.
#
#   queued <command> [argument...]    runs the command in that process; its output is dropped
queued() {
  ukt_queue=$state/queue
  ukt_ticket=
  ukt_tries=0
  if (umask 077; mkdir -p "$ukt_queue") 2>/dev/null; then
    while [ "$ukt_tries" -lt 100 ]; do
      ukt_last=$(ls "$ukt_queue" 2>/dev/null | tail -n 1)
      ukt_next=$((${ukt_last:-1000000000} + 1))
      if (umask 077; mkdir "$ukt_queue/$ukt_next") 2>/dev/null; then ukt_ticket=$ukt_next; break; fi
      ukt_tries=$((ukt_tries + 1))
    done
  fi
  (
    if [ -n "$ukt_ticket" ]; then
      # The hook writes this process's id in the ticket; the process does not start before it is there.
      ukt_tries=0
      until [ -s "$ukt_queue/$ukt_ticket/pid" ] || [ "$ukt_tries" -ge 50 ]; do
        ukt_tries=$((ukt_tries + 1))
        sleep 0.1
      done
      ukt_seen=
      ukt_since=0
      while :; do
        ukt_first=$(ls "$ukt_queue" 2>/dev/null | head -n 1)
        # Mine is first, or gone (taken away as a dead one's).
        if [ -z "$ukt_first" ] || [ "$ukt_first" = "$ukt_ticket" ] || [ ! -d "$ukt_queue/$ukt_ticket" ]; then break; fi
        ukt_now=$(date +%s)
        if [ "$ukt_first" != "$ukt_seen" ]; then ukt_seen=$ukt_first; ukt_since=$ukt_now; fi
        ukt_owner=$(cat "$ukt_queue/$ukt_first/pid" 2>/dev/null)
        if [ $((ukt_now - ukt_since)) -ge 30 ] || { [ -z "$ukt_owner" ] && [ $((ukt_now - ukt_since)) -ge 6 ]; } ||
          { [ -n "$ukt_owner" ] && ! kill -0 "$ukt_owner" 2>/dev/null; }; then
          rm -rf "$ukt_queue/$ukt_first"
        fi
        sleep 0.1
      done
    fi
    "$@" >/dev/null 2>&1
    if [ -n "$ukt_ticket" ]; then rm -rf "$ukt_queue/$ukt_ticket"; fi
  ) >/dev/null 2>&1 </dev/null &
  if [ -n "$ukt_ticket" ]; then echo $! >"$ukt_queue/$ukt_ticket/pid" 2>/dev/null; fi
}
