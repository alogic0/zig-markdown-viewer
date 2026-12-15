#!/bin/sh
set -eu
cd "$(dirname "$0")/../tests/browser/native"
# Keep the browser-specific override and reuse the viewer's compiler check.
if [ -n "${CDP_ZIG_EXE:-}" ]; then
    export ZIG_EXE="$CDP_ZIG_EXE"
fi
exec ../../../build.sh -p ../../../zig-out/cdp "$@"
