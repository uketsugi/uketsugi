#!/usr/bin/env bash
# `pnpm dup`: the duplication runs (by the letters, by the shape of whole functions, by the shape of whole stretches with their names changed, and over the tests), each against its
# baseline of today's copies. When one stops, what it says first is the copies that are new, not the whole report.
#
# The third run is for a whole function copied with only its names changed, and so many of them
# that the letters no longer match: the shape run classes a pair whose trees are equal after the
# names are set aside as "renamed", not "ast", and leaves it out. A run `--kind renamed
# --ignore-identifiers` finds it (tried: `linkOf` copied with every name changed is stopped by it,
# by the letters it is not). Its baseline is the pairs that are alike by chance: lists of imports,
# the rows of two tables, and two stores that read two tables the same way.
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
run "by whole stretches with their names changed" -c .jscpd-shape.json --baseline .jscpd-renamed-baseline.json --kind renamed --ignore-identifiers --min-tokens 60
# The tests and their helpers, at 70 tokens and 5 lines: at the product's own 25 tokens two tests that rightly begin alike
# are most of what it finds. What this finds is a helper written again in a new test file. `.jscpd-tests.json` lists the
# test folders; a package that gets one is added there.
run "over the tests" -c .jscpd-tests.json
exit $status
