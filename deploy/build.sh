#!/usr/bin/env bash
# Builds the release for Linux on x86-64 and for macOS on Apple silicon into deploy/dist/, on Linux:
#
#   uketsugi-<version>-linux-x64.tar.gz           the Node runtime found on this machine, the built
#                                                 server with its production dependencies, the
#                                                 dashboard's files, the plugins harnesses install,
#                                                 the `ukt` launcher, and the LICENSE and NOTICE
#   uketsugi-<version>-darwin-arm64.tar.gz        the same files, but for Node's own program, which is
#                                                 the macOS build of the same version, and VERSION
#   <each archive>.sha256                         its SHA-256, as `sha256sum` prints it
#   install.sh                                    deploy/install.sh with both names, SHA-256s and sizes set
#
# Usage: deploy/build.sh
# A release that people install with `curl …/install.sh | sh` must be built with UKT_RELEASE_URL
# set to the URL the install script is served under (and `ukt upgrade` fetches it from). The install
# script fetches the archive from there too, unless UKT_ARCHIVE_URL names where the archives are: a
# release served under `latest` must name its own version's address, so that no script ever asks for
# another release's archive (UKT_RELEASE_URL=.../releases/latest/download
# UKT_ARCHIVE_URL=.../releases/download/v<version>).
# Built without it, install.sh installs only from a tarball beside it, and the build ends by saying
# so. The macOS Node is fetched from nodejs.org (UKT_DARWIN_NODE_TARBALL names a copy already at
# hand) and must have the SHA-256 pinned below.
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
out="$root/deploy/dist"

# The macOS runtime: the Node.js of this exact version, as nodejs.org publishes it, whose
# `SHASUMS256.txt` gives the digest. Its own signature is what lets it run on a Mac, so the
# program is copied unchanged. The version is the one this machine builds the rest with.
darwin_node_version=v24.21.0
darwin_node_file="node-$darwin_node_version-darwin-arm64.tar.gz"
darwin_node_sha256=bed7eea5325e1108f32ce5228ddd6a5f0f08a499ee42aa7442aea583702f6057

if [ "$(uname -s)-$(uname -m)" != "Linux-x86_64" ]; then
  echo "build.sh: this builds the linux-x64 release from the Node on this machine; this machine is $(uname -s)-$(uname -m)." >&2
  exit 1
fi

node_bin=$(node -p 'process.execPath')
node_version=$(node -p 'process.version')
version=$(node -p 'require(process.argv[1]).version' "$root/packages/cli/package.json")

# Before anything is built: the macOS runtime must be the version of this machine's, and its
# download must have the pinned digest.
if [ "$node_version" != "$darwin_node_version" ]; then
  echo "build.sh: the macOS release carries Node $darwin_node_version, and this machine's Node is $node_version. Build with Node $darwin_node_version, or change the version and digest pinned in this script together." >&2
  exit 1
fi
darwin_node=${UKT_DARWIN_NODE_TARBALL:-}
if [ -z "$darwin_node" ]; then
  darwin_node="$out/node-cache/$darwin_node_file"
  if [ ! -f "$darwin_node" ]; then
    mkdir -p "$out/node-cache"
    echo "build.sh: fetching $darwin_node_file from nodejs.org"
    curl -fsSL -o "$darwin_node.part" "https://nodejs.org/dist/$darwin_node_version/$darwin_node_file"
    mv "$darwin_node.part" "$darwin_node"
  fi
fi
darwin_node_actual=$(sha256sum "$darwin_node" | cut -d' ' -f1)
if [ "$darwin_node_actual" != "$darwin_node_sha256" ]; then
  echo "build.sh: $darwin_node does not have the pinned SHA-256 (expected $darwin_node_sha256, found $darwin_node_actual); nothing was built." >&2
  exit 1
fi
# A release is built from the commit the tag v<version> names, and says only <version>. Any other
# build (a candidate, a tree with edits, a copy with no git to ask) says <version>+<commit>, so
# that `ukt --version` never takes it for the release, and its files are named so as well.
label=$version
if ! git -C "$root" diff --quiet HEAD -- 2>/dev/null || [ "$(git -C "$root" rev-parse HEAD 2>/dev/null)" != "$(git -C "$root" rev-parse "v$version^{commit}" 2>/dev/null || echo none)" ]; then
  label="$version+$(git -C "$root" rev-parse --short=7 HEAD 2>/dev/null || echo local)"
fi
name="uketsugi-$label-linux-x64"
darwin_name="uketsugi-$label-darwin-arm64"
stage="$out/$name"
darwin_stage="$out/$darwin_name"

rm -rf "$stage" "$darwin_stage" "$out/$name.tar.gz" "$out/$name.tar.gz.sha256" \
  "$out/$darwin_name.tar.gz" "$out/$darwin_name.tar.gz.sha256" "$out/install.sh"
mkdir -p "$stage/bin" "$stage/node/bin"

echo "build.sh: building every package"
# A release is a production build whatever environment calls this script: under a test runner's
# NODE_ENV the dashboard would be bundled for development.
NODE_ENV=production pnpm -C "$root" build

echo "build.sh: collecting the command line and its production dependencies"
pnpm -C "$root" --filter @uketsugi/cli deploy --prod "$stage/app" >/dev/null
# pnpm links the files from its store. A release holds copies of its own: the store is changed by
# every other install on this machine, and a file that changes while it is packed fails the tar.
find "$stage/app" -type f -links +1 -exec sh -c \
  'for f; do cp -p -- "$f" "$f.unlinked" && mv -- "$f.unlinked" "$f"; done' sh {} +

# The plugins harnesses install are the server package's own files. A person points a harness at
# them, so they sit at the top of the release, where the path is short and stays the same from
# one release to the next, and the server finds them through a link. They are moved before
# anything is stripped: what a plugin's folders are called is the plugin's own business.
server_package=$(cd "$stage/app/node_modules/@uketsugi/server" && pwd -P)
mv "$server_package/plugins" "$stage/plugins"
ln -s "$(realpath --relative-to="$server_package" "$stage/plugins")" "$server_package/plugins"
# Claude Code shows a plugin's version in `claude plugin list`, and "unknown" where the manifest has none.
node "$root/scripts/stamp-plugin.ts" "$stage/plugins" "$label"

# What a running server never reads: sources and tests of our own packages, and the source maps
# and type declarations of everyone's.
find "$stage/app" -type d \( -name src -o -name test -o -name scripts \) -path '*@uketsugi*' -prune -exec rm -rf {} +
rm -rf "$stage/app/src" "$stage/app/test"
find "$stage/app" -type f \( -name '*.map' -o -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' \
  -o -name 'tsconfig*.json' -o -name '*.tsbuildinfo' \) -delete

# Nor pnpm's own record of the install (`.modules.yaml` names this machine's store) or the
# `.bin` shims (scripts that name the build folder): the launcher runs node on the program's
# entry file, and nothing runs a package's command by name.
find "$stage/app" -type d -name .bin -prune -exec rm -rf {} +
rm -f "$stage/app/node_modules/.modules.yaml"
# A link that leads out of the release (`@uketsugi/cli`, the package itself, reaches the source tree
# the build ran in) leads nowhere once unpacked, and its length says how deep the build was.
outside_links() {
  local inside link
  inside=$(realpath "$stage")
  while IFS= read -r link; do
    case "$(realpath -m "$link")/" in "$inside"/*) ;; *) printf '%s\n' "$link" ;; esac
  done < <(find "$stage" -type l)
}
outside_links | xargs -r rm -f

# The server serves the dashboard from the `web` package's dist beside its own package.
mkdir -p "$server_package/../web"
cp -R "$root/packages/web/dist" "$server_package/../web/dist"

cp "$node_bin" "$stage/node/bin/node"
node_license="$(dirname "$node_bin")/../LICENSE"
if [ -f "$node_license" ]; then cp "$node_license" "$stage/node/LICENSE"; fi
# The licence travels with every copy, and the notice with it: the build stops where either is missing.
cp "$root/LICENSE" "$root/NOTICE" "$stage/"
install -m 755 "$root/deploy/ukt" "$stage/bin/ukt"
printf 'uketsugi %s\nnode %s\nplatform linux-x64\n' "$label" "$node_version" >"$stage/VERSION"
# Where `ukt upgrade` fetches this release's install script: where the build was told it is served.
if [ -n "${UKT_RELEASE_URL:-}" ]; then printf '%s\n' "${UKT_RELEASE_URL%/}" >"$stage/INSTALL_URL"; fi

# A release holds nothing of the machine that built it. Text files and links are searched for this
# build's folder, the home of whoever built it and their user and host name, so that no later
# change to the build can carry one into a release. Node's own binary is a program, not searched.
patterns=()
for trace in "$root" "$HOME" "/tmp/claude-" "$(id -un)@" "$(uname -n)"; do
  if [ "${#trace}" -ge 4 ]; then patterns+=(-e "$trace"); fi
done
traces=$(grep -rIlF "${patterns[@]}" "$stage" || true)
linked=$(outside_links; find "$stage" -xtype l -o -type l -lname '/*')
if [ -n "$traces$linked" ]; then
  echo "build.sh: the release holds something of this machine, and is not packed:" >&2
  printf '%s\n' "$traces" "$linked" | sed '/^$/d;s/^/build.sh:   /' >&2
  exit 1
fi

# The launcher must start on the shipped runtime before anything is packed.
"$stage/bin/ukt" --version >/dev/null

# The macOS release is the Linux one with Node's own program and the VERSION file of its platform:
# no other file differs, since the runtime is the only native file in a release.
cp -a "$stage" "$darwin_stage"
darwin_unpacked=$(mktemp -d)
trap 'rm -rf "$darwin_unpacked"' EXIT
tar -xzf "$darwin_node" -C "$darwin_unpacked" --strip-components=2 "node-$darwin_node_version-darwin-arm64/bin/node"
install -m 755 "$darwin_unpacked/node" "$darwin_stage/node/bin/node"
printf 'uketsugi %s\nnode %s\nplatform darwin-arm64\n' "$label" "$node_version" >"$darwin_stage/VERSION"

echo "build.sh: packing"
# Files carry the commit's time and the archive no name or time of its own, so that the same commit
# built in another folder gives the same archive (given the same Node runtime and pnpm).
stamp=$(git -C "$root" log -1 --format=%ct 2>/dev/null || date +%s)
pack() {
  tar -C "$out" --sort=name --owner=0 --group=0 --numeric-owner --hard-dereference --mtime="@$stamp" \
    -cf - "$1" | gzip -9n >"$out/$1.tar.gz"
  (cd "$out" && sha256sum "$1.tar.gz" >"$1.tar.gz.sha256")
}
pack "$name"
pack "$darwin_name"
sum=$(cut -d' ' -f1 "$out/$name.tar.gz.sha256")
darwin_sum=$(cut -d' ' -f1 "$out/$darwin_name.tar.gz.sha256")
megabytes() { echo $(( ($(stat -c %s "$out/$1.tar.gz") + 500000) / 1000000 )); }
url=${UKT_RELEASE_URL:-}
url=${url%/}
archive_url=${UKT_ARCHIVE_URL:-$url}
archive_url=${archive_url%/}
sed -e "s|^BUILT_URL=.*|BUILT_URL=\"$archive_url\"|" \
  -e "s|^BUILT_LINUX_X64=.*|BUILT_LINUX_X64=\"$name.tar.gz $sum $(megabytes "$name") MB\"|" \
  -e "s|^BUILT_DARWIN_ARM64=.*|BUILT_DARWIN_ARM64=\"$darwin_name.tar.gz $darwin_sum $(megabytes "$darwin_name") MB\"|" \
  "$root/deploy/install.sh" >"$out/install.sh"
chmod 755 "$out/install.sh"

echo "build.sh: $out/$name.tar.gz ($(du -h "$out/$name.tar.gz" | cut -f1), sha256 $sum)"
echo "build.sh: $out/$darwin_name.tar.gz ($(du -h "$out/$darwin_name.tar.gz" | cut -f1), sha256 $darwin_sum)"
# The last thing said, so that it is not missed: whether this install.sh can be published.
if [ -n "$url" ]; then
  echo "build.sh: for publishing. Serve the files under $url and the install line is:"
  echo "build.sh:   curl -fsSL $url/install.sh | sh"
else
  {
    echo "build.sh: NOT FOR PUBLISHING. UKT_RELEASE_URL was not set, so this install.sh does not know"
    echo "build.sh: where its release is served: \`curl …/install.sh | sh\` fails with it. It installs only"
    echo "build.sh: from the tarball beside it (sh install.sh), which is what the container image and a"
    echo "build.sh: local try need. For a release people install by a piped line, build it again with"
    echo "build.sh:   UKT_RELEASE_URL=<the URL the files are served under> deploy/build.sh"
  } >&2
fi
