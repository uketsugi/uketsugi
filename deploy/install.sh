#!/bin/sh
# Installs uketsugi for the person running it. No sudo, and no Node: the release carries its own
# runtime, and a Node already on this machine is neither used nor touched.
#
#   sh install.sh [--tarball <file or URL>] [--sha256 <hex>]
#
# The release is unpacked into ~/.local/lib/uketsugi and a `ukt` command is put in ~/.local/bin;
# nothing else is written. UKT_LIB_DIR and UKT_BIN_DIR move the two. The tarball's SHA-256 is
# checked before anything is unpacked: against --sha256 or UKT_SHA256, else, for the release this
# copy of the script was built with (the one it fetches, or a file of its name that is named),
# the value it was built with whatever lies beside the file, else the `.sha256` file beside the
# tarball (another release has this file or --sha256). Run over an earlier
# release it replaces it and keeps that one at <lib>.previous; a server that runs as the person's
# service (`ukt setup` installs one) is started again on the new release, and if it does not
# answer, the earlier release is put back (`ukt upgrade --settle`, below). `ukt rollback` goes back
# after an upgrade that went well.
set -eu

# Set by deploy/build.sh in the copy that ships with a release: where the release is served, and
# for each platform its archive's name, SHA-256 and size.
BUILT_URL=""
BUILT_LINUX_X64=""
BUILT_DARWIN_ARM64=""

fail() {
  printf 'install.sh: %s\n' "$1" >&2
  printf 'Nothing was installed. %s\n' "$2" >&2
  exit 1
}

# What each platform is called in what a person is shown, and how its service manager is spoken
# to: the one place this script names a manager. Sets `built`, `manager`, `service`, `restart` and `needs`.
platform_words() {
  case "$1" in
    linux-x64)
      built=$BUILT_LINUX_X64
      manager="systemctl"
      service="uketsugi.service"
      restart="$manager --user restart uketsugi"
      needs="It needs Linux on x86-64 with glibc 2.28 or newer."
      ;;
    darwin-arm64)
      built=$BUILT_DARWIN_ARM64
      manager="launchctl"
      service="io.github.uketsugi"
      uid=$(id -u)
      restart="$manager kickstart -k gui/$uid/$service"
      needs="It needs a Mac with Apple silicon and macOS 14 or newer."
      ;;
  esac
}

# Which platform's release this machine takes, or why none: sets `platform`, or `refusal` and `hint`.
# `uname -m` answers for the shell and not for the machine (a Terminal under Rosetta says x86_64 on
# Apple silicon), so a Mac is asked which it is: `hw.optional.arm64` is 1 on Apple silicon, and
# `sysctl.proc_translated` is 1 in a translated process, which only Apple silicon has.
detect_platform() {
  platform=""
  machine="$(uname -s)-$(uname -m)"
  hint="A machine whose harness uses a uketsugi server elsewhere needs no install: add that server's URL to the harness."
  case "$(uname -s)" in
    Linux)
      if [ "$machine" = "Linux-x86_64" ]; then platform=linux-x64; return; fi
      refusal="this release is built for Linux on x86-64 and for Macs with Apple silicon, and this machine is $machine."
      ;;
    Darwin)
      if [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" != 1 ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null)" != 1 ]; then
        refusal="this release is built for Macs with Apple silicon, and this Mac has an Intel processor."
      else
        macos=$(sw_vers -productVersion 2>/dev/null || true)
        case "${macos%%.*}" in
          '' | *[!0-9]*) refusal="this Mac's macOS version could not be read (sw_vers said \"$macos\")." ;;
          *)
            if [ "${macos%%.*}" -lt 14 ]; then refusal="this release needs macOS 14 or newer, and this Mac has macOS $macos."
            else platform=darwin-arm64; return; fi
            ;;
        esac
      fi
      ;;
    *) refusal="this release is built for Linux on x86-64 and for Macs with Apple silicon, and this machine is $machine." ;;
  esac
}

# Whoever keeps their notes in a PostgreSQL database is told, before anything is changed, that no
# copy of it is made, and the script goes on only when they say a copy is taken: this release may
# change the database, and the release before cannot open it afterwards. Where nobody can be asked
# (no terminal) it stops with nothing changed and says how to go on. The release that started this
# script may predate the check (older releases say nothing of it), so it is made here. `ukt upgrade` of a
# release that says the words itself sets UKT_STORE_TOLD, and a person who has a copy sets
# UKT_COPY_TAKEN. The answer is read from the terminal (UKT_TTY moves it, for a test).
store_notice() {
  [ -z "${UKT_COPY_TAKEN:-}" ] || return 0
  # The host's settings (store.json in the first release): in the data directory the environment names,
  # the usual one, and the one the person's service says it serves.
  unit=$HOME/.config/systemd/user/uketsugi.service
  agent=$HOME/Library/LaunchAgents/io.github.uketsugi.plist
  # Each is read back as `ukt setup` wrote it: a unit quotes a word with a space or a quote and doubles
  # `%` and `$`; a property list says `&`, `<` and `>` as entities.
  served=$(sed -n 's/^ExecStart=.* --data-dir \(.*\)$/\1/p' "$unit" 2>/dev/null | head -n 1 |
    sed -e 's/^"\(.*\)"$/\1/' -e 's/\\\(.\)/\1/g' -e 's/%%/%/g' -e 's/\$\$/$/g')
  served=${served:-$(sed -n '/--data-dir/{n;s/.*<string>\(.*\)<\/string>.*/\1/p;}' "$agent" 2>/dev/null | head -n 1 |
    sed -e 's/&lt;/</g' -e 's/&gt;/>/g' -e 's/&amp;/\&/g')}
  found=no
  for data in "${UKT_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/uketsugi}" "$served"; do
    [ -n "$data" ] || continue
    if grep -qs '"databaseUrl" *: *"postgres' "$data/settings.json" "$data/store.json"; then found=yes; fi
  done
  [ "$found" = yes ] || return 0
  if [ -z "${UKT_STORE_TOLD:-}" ]; then
    printf 'Your store is a PostgreSQL database. This makes no copy of it: take one with pg_dump before you go on. A release that changes the database\n' >&2
    printf 'cannot be undone by `ukt rollback`, and the release you have may not open it afterwards.\n' >&2
  fi
  tty=${UKT_TTY:-/dev/tty}
  if [ -r "$tty" ] && ( : <"$tty" ) 2>/dev/null; then
    printf 'Have you taken a copy, and shall the upgrade go on? [y/N] ' >&2
    reply=""
    read -r reply <"$tty" || reply=""
    case $reply in y | Y | yes | Yes | YES) return 0 ;; esac
    fail "you did not say a copy was taken." "Take one with pg_dump, then run it again."
  fi
  fail "nobody is here to ask whether a copy of your PostgreSQL database is taken." \
    "Take one with pg_dump, then go on with: UKT_COPY_TAKEN=1 ukt upgrade (or UKT_COPY_TAKEN=1 sh install.sh)."
}

# After the swap the service is the business of a `ukt` that knows how it is run: this release's, or
# where this release predates the verb (a release put back over a newer one), the release it
# replaced, which has it. Where neither has, nothing here can restart or check the service, and
# the script says so instead of claiming it did.
settle() {
  lib=$1
  # A release that has the verb lists it; asking it to run the verb would end well enough on one that has not.
  if "$lib/bin/ukt" --help 2>&1 | grep -q '^  upgrade '; then settler=$lib/bin/ukt
  elif "$lib.previous/bin/ukt" --help 2>&1 | grep -q '^  upgrade '; then settler=$lib.previous/bin/ukt
  else
    printf 'Neither release can restart or check your service. If it is running, restart it: %s\n' "$restart"
    return 0
  fi
  # Where the release to put back is, when it is not `<lib>.previous`: a release put over itself leaves that one alone.
  UKT_REPLACED=${2:-} "$settler" upgrade --settle "$lib"
}

# Whether the first release is older than the second ("yes", or nothing): by the three numbers before any `+build` or `-pre`.
older() {
  awk -v a="$1" -v b="$2" 'BEGIN {
    sub(/[+-].*/, "", a); sub(/[+-].*/, "", b)
    split(a, x, "."); split(b, y, ".")
    for (i = 1; i <= 3; i++) {
      if (x[i] + 0 < y[i] + 0) { print "yes"; exit }
      if (x[i] + 0 > y[i] + 0) exit
    }
  }'
}

# Everything below runs from one function, called on the script's last line: a download of this
# script that was cut short defines half a function and runs nothing.
main() {
tarball=${UKT_TARBALL:-}
named=${UKT_TARBALL:+yes}
expected=${UKT_SHA256:-}
while [ $# -gt 0 ]; do
  case "$1" in
    --tarball) tarball=${2:?--tarball needs a file or a URL}; named=yes; shift 2 ;;
    --sha256) expected=${2:?--sha256 needs a value}; shift 2 ;;
    -h | --help) sed -n '2,/^[^#]/{/^#/s/^# \{0,1\}//p;}' "$0"; exit 0 ;;
    *) fail "unknown argument: $1" "Run it as: sh install.sh [--tarball <file or URL>] [--sha256 <hex>]" ;;
  esac
done

[ -n "${HOME:-}" ] || fail "HOME is not set." "Set HOME, or set UKT_LIB_DIR and UKT_BIN_DIR."
lib=${UKT_LIB_DIR:-$HOME/.local/lib/uketsugi}
bin=${UKT_BIN_DIR:-$HOME/.local/bin}

detect_platform
[ -n "$platform" ] || fail "$refusal" "$hint"
platform_words "$platform"
read -r BUILT_TARBALL BUILT_SHA256 BUILT_SIZE <<BUILT || true
$built
BUILT

here=$(CDPATH='' cd -- "$(dirname -- "$0")" 2>/dev/null && pwd -P) || here=""
if [ -z "$tarball" ] && [ -n "$BUILT_TARBALL" ]; then
  if [ -n "$here" ] && [ -f "$here/$BUILT_TARBALL" ]; then
    tarball="$here/$BUILT_TARBALL"
  elif [ -n "$BUILT_URL" ]; then
    tarball="$BUILT_URL/$BUILT_TARBALL"
  fi
fi
if [ -z "$tarball" ] && [ -n "$BUILT_TARBALL" ]; then
  # A copy made by a build that was not told where its files would be served: it finds its
  # release only beside itself, which a script read from a pipe never is.
  fail "this copy of the install script was built without the address of its release, so it cannot fetch it." \
    "Put $BUILT_TARBALL in the folder this script is in and run it from there, or pass --tarball <file or URL>."
fi
[ -n "$tarball" ] || fail "no release was named." "Pass --tarball <file or URL>."

# Everything is prepared beside the target, so the last step is a rename and a failure leaves no half install.
mkdir -p "$(dirname -- "$lib")" "$bin"
work="$lib.installing.$$"
trap 'rm -rf "$work"' EXIT
mkdir "$work"

# Fetches $1 to the file $2: a URL with curl or wget, a path by copying. With "shown" as $3 a
# download draws its progress where a person is watching, so a slow line does not look hung.
fetch() {
  case "$1" in
    http://* | https://*)
      if command -v curl >/dev/null 2>&1; then
        if [ "${3:-}" = shown ] && [ -t 2 ]; then
          curl -fL --progress-bar -o "$2" "$1"
        else
          curl -fsSL -o "$2" "$1"
        fi
      elif command -v wget >/dev/null 2>&1; then
        wget -q -O "$2" "$1"
      else
        fail "neither curl nor wget is on this machine." "Install one, or download the release and pass --tarball <file>."
      fi
      ;;
    *) cp -- "$1" "$2" ;;
  esac
}

# Before anything is fetched or changed.
if [ -e "$lib" ]; then store_notice; fi
case "$tarball" in
  http://* | https://*) printf 'Downloading uketsugi%s from %s\n' "${BUILT_SIZE:+ ($BUILT_SIZE)}" "$tarball" >&2 ;;
  *) printf 'Installing uketsugi from the file %s\n' "$tarball" >&2 ;;
esac
fetch "$tarball" "$work/release.tar.gz" shown || fail "the release could not be fetched from $tarball." "Check the path or the network and run the script again."

# The release this script was built with is held to the sum it was built with, named or not.
own=""
if [ -n "$BUILT_TARBALL" ]; then
  case $tarball in "$BUILT_TARBALL" | */"$BUILT_TARBALL") own=yes ;; esac
fi
if [ -z "$expected" ] && { [ -z "$named" ] || [ -n "$own" ]; }; then expected=$BUILT_SHA256; fi
if [ -z "$expected" ]; then
  fetch "$tarball.sha256" "$work/release.sha256" 2>/dev/null ||
    fail "there is no SHA-256 to check the release against." "Pass --sha256 <hex>, or put the release's .sha256 file beside it."
  read -r expected _ <"$work/release.sha256" || true
fi

if command -v sha256sum >/dev/null 2>&1; then
  actual=$(sha256sum "$work/release.tar.gz")
elif command -v shasum >/dev/null 2>&1; then
  actual=$(shasum -a 256 "$work/release.tar.gz")
else
  fail "neither sha256sum nor shasum is on this machine." "Install coreutils so the release can be checked."
fi
actual=${actual%% *}
[ "$actual" = "$expected" ] || fail "the release does not have the expected SHA-256 (expected $expected, found $actual)." \
  "The file is damaged or is not the release this script was made for. Download it again."

mkdir "$work/unpacked"
tar -xzf "$work/release.tar.gz" -C "$work/unpacked" || fail "the release could not be unpacked." "Check that tar and gzip are installed and the disk is not full."
set -- "$work/unpacked"/*
[ $# -eq 1 ] && [ -x "$1/bin/ukt" ] || fail "the tarball is not a uketsugi release." "Download the release again."
release=$1

version=$("$release/bin/ukt" --version 2>&1) || fail "the runtime in the release does not run on this machine: $version" \
  "$needs"

upgrade=no
keep=no
if [ -e "$lib" ]; then
  upgrade=yes
  was=$(sed -n '1s/^uketsugi //p' "$lib/VERSION" 2>/dev/null || true)
  # The same release put over itself leaves `<lib>.previous` alone where it holds another release: that
  # is the way back, and the release replaced is no other. The one replaced stays in the work folder,
  # which the script clears, and is what a new server that does not answer is replaced by.
  held=$(sed -n '1s/^uketsugi //p' "$lib.previous/VERSION" 2>/dev/null || true)
  if [ -n "$was" ] && [ "$was" = "$(printf '%s' "$version" | sed 's/^uketsugi //')" ] && [ -n "$held" ] && [ "$held" != "$was" ]; then keep=yes; fi
  now=$(printf '%s' "$version" | sed 's/^uketsugi //')
  if [ -n "$was" ] && [ "$(older "$now" "$was")" = yes ]; then
    # Nothing is asked: the person ran this knowing which release it is, and is told what it means for the store.
    printf 'Putting uketsugi %s in place of %s, which is newer, in %s.\n' "$now" "$was" "$lib"
    printf 'A newer release may have changed your store in a way this older one cannot read. If your server does not start on it: where the newer release migrated a store kept in your data directory, it made a copy first, in the backups folder there, and `ukt restore <file>` puts it back (none is made where nothing was migrated, and none of a PostgreSQL database, which only your own pg_dump covers); or install the newer release again.\n'
  else
    printf 'Upgrading uketsugi %s to %s in %s.\n' "${was:-(unknown version)}" "$version" "$lib"
  fi
  if [ "$keep" = yes ]; then
    printf 'This release is the one you have, so %s, the release before it, stays at %s.previous, which is where `ukt rollback` goes. If your service (%s) is this install'"'"'s and running, it is restarted on the new release, and\n' "$held" "$lib" "$service"
  else
    printf 'The release you have is kept at %s.previous. If your service (%s) is this install'"'"'s and running, it is restarted on the new release, and\n' "$lib" "$service"
  fi
  printf 'if its server does not answer, the release you have is put back and started again.\n'
  mv -- "$lib" "$work/previous"
fi
if ! mv -- "$release" "$lib"; then
  if [ -e "$work/previous" ]; then mv -- "$work/previous" "$lib"; fi
  fail "the release could not be moved to $lib." "Check that the directory can be written."
fi
# The release it replaced is kept one deep, for `ukt rollback` and for a start that fails.
if [ "$upgrade" = yes ] && [ "$keep" = no ]; then
  rm -rf -- "$lib.previous"
  mv -- "$work/previous" "$lib.previous"
fi

quoted=$(printf '%s' "$lib/bin/ukt" | sed "s/'/'\\\\''/g")
printf '#!/bin/sh\nexec '\''%s'\'' "$@"\n' "$quoted" >"$bin/ukt.$$"
chmod 755 "$bin/ukt.$$"
mv -f -- "$bin/ukt.$$" "$bin/ukt"

if [ "$upgrade" = yes ]; then
  # A new release whose server does not start is put back by this, and the script ends there.
  replaced=""
  if [ "$keep" = yes ]; then replaced=$work/previous; fi
  settle "$lib" "$replaced" || { printf 'Nothing was installed: the release you had is the one that runs.\n' >&2; exit 1; }
fi
printf 'Installed uketsugi %s in %s\n' "$version" "$lib"
printf 'The command is %s\n' "$bin/ukt"
if [ "$upgrade" = yes ]; then printf '`ukt doctor` checks that everything is in order.\n'; fi
case ":${PATH:-}:" in
  *":$bin:"*) if [ "$upgrade" = no ]; then printf '\nNext: ukt setup\n'; fi ;;
  *)
    # The file a new shell of the person's kind reads when it starts.
    shell=${SHELL:-}
    case "${shell##*/}" in
      zsh) startup="$HOME/.zshrc" ;;
      bash)
        # A Mac's Terminal opens login shells, and a login bash reads the first of these three that
        # exists and not the others, so the line goes to that one: a new .bash_profile would stop
        # bash reading the person's own .profile. Elsewhere a bash is not a login shell.
        startup="$HOME/.bashrc"
        if [ "$platform" = darwin-arm64 ]; then
          startup="$HOME/.bash_profile"
          for file in .bash_profile .bash_login .profile; do
            if [ -e "$HOME/$file" ]; then startup="$HOME/$file"; break; fi
          done
        fi
        ;;
      *) startup="$HOME/.profile" ;;
    esac
    printf '\n%s is not on your PATH. Add it for this shell:\n' "$bin"
    printf '  export PATH="%s:$PATH"\n' "$bin"
    printf 'and for new ones:\n'
    printf '  echo '\''export PATH="%s:$PATH"'\'' >> %s\n' "$bin" "$startup"
    if [ "$upgrade" = no ]; then printf '\nNext: ukt setup   (or now: %s setup)\n' "$bin/ukt"; fi
    ;;
esac
}

main "$@"
