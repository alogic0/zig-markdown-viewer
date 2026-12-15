#!/bin/sh
# Generate the site with the repository's pinned compiler.
set -eu
cd "$(dirname "$0")/.."
out=${1:-zig-out/site}
./build.sh site --release=small --prefix "$out" -Dsite-at-prefix=true
printf 'Website built in %s\n' "$out"
