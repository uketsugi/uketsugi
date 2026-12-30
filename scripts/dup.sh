#!/usr/bin/env bash
# `pnpm dup`: the two duplication runs (by the letters, then by the shape of whole functions), each against its
# baseline of today's copies. When one stops, what it says first is the copies that are new, not the whole report.
#
# What the two runs do not hold: a whole function that is copied with only its names changed, and
# so many of them that the letters no longer match, can escape both. The shape run reports a pair
# of functions as "similar (ast)" only when their normalised trees differ somewhat; a pair whose
# trees are equal after the names are set aside is classed as another kind (renamed or exact), and
# `--kind ast` leaves it out. The letters catch it while few names changed (tried: `linkOf` copied
# with its own name changed is stopped by the letters, with every name changed it is not). A run
# `--ignore-identifiers` with `--kind renamed` is where jscpd says it looks for them; not tried, not in the gate.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
plain() { sed 's/\x1b\[[0-9;]*m//g'; }
status=0
run() { # <what> <jscpd arguments>
  local what=$1 out
  shift
  out=$(jscpd "$@" 2>&1 | plain) && return 0
  if ! grep -q '\[NEW\]' <<<"$out"; then
    echo "dup: the run $what failed without naming a new copy; jscpd said:"
    echo "$out"
    status=1
    return
  fi
  echo "dup: the run $what found a copy that is not in its baseline. The new:"
  grep -A2 '\[NEW\]' <<<"$out" | grep -v '^--$'
  echo "dup: the whole report: pnpm exec jscpd $*"
  status=1
}
run "by the letters" -c .jscpd.json
run "by the shape of whole functions" -c .jscpd-shape.json --similarity=0.9 --kind ast --min-nodes 40
exit $status
