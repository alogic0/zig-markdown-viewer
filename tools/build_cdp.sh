#!/bin/sh
# zig-cdp 0.5.3 requires Zig 0.17.0. Keep it independent of the viewer compiler.
set -eu
cd "$(dirname "$0")/../tests/browser/native"
compiler=${CDP_ZIG_EXE:-"$HOME/.zig/0.17.0/files/zig"}
if [ ! -x "$compiler" ] && [ -z "${CDP_ZIG_EXE:-}" ]; then compiler=zig; fi
if [ "$("$compiler" version)" != 0.17.0 ]; then
    echo "Set CDP_ZIG_EXE to Zig 0.17.0 for zig-cdp" >&2
    exit 1
fi
exec "$compiler" build -p ../../../zig-out/cdp
