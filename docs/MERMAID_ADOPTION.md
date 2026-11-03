# Shared Mermaid engine adoption

Status: integrated locally in viewer 0.21.0, with the final regex distribution
pin in 0.21.1. Viewer baseline: `3ed583e`, version 0.20.1. Reviewed engine:
`37b4d4960ad85b4455fb03cc45f58164fd48bb46`, version 0.9.0.

## Contract and ownership

The independent engine repository owns parsing, measured wrapping and layout.
The viewer owns fenced-block admission, document-local marker identities, inert
SVG validation, existing theme/scroll behavior, accessible metadata and literal
code fallback. Generated diagrams must survive the same sanitizer in the viewer,
editor preview and standalone export. Invalid, empty, unsupported or over-limit
fences retain their source as code. External SVG resources and active content
remain forbidden; ordinary user-selected linked Markdown images retain their
existing policy.

Normal builds use an immutable reviewed source snapshot, preserving the
engine as a separate package and repository. No nested Git repository or GUI
framework dependency is introduced. Snapshot updates are explicit and include
revision, version, license, archive SHA-256 and Zig package hash. Zig checks the
admitted source tree against the package hash on a fresh fetch. Snapshot records
are in [`vendor/README.md`](../vendor/README.md).

## Delivery

- [x] Read existing policies and run the baseline native/WASM checks.
- [x] Verify/fix flowcharts, sequence messages, notes, long labels, cycles,
  self/parallel links and mixed documents through actual browser sanitization.
- [x] Verify local marker ownership, literal fallback, escaped labels, themes,
  narrow scrolling, native HTML and standalone export.
- [x] Pin the reviewed source with a package hash and archive checksum.
- [x] Build the editor and renderer size gate from a copied checkout with no
  sibling libraries and an initially empty global package cache.
- [x] Check source-integrity admission: changed, missing and unexpected files
  under `src/`, and an outside symlink, all differ from the pinned package hash.
- [x] Correct support/maintenance documentation and add native/WASM/browser CI.
- [x] Run native/Wasm/browser checks, record measurements and create a reproducible
  local extension package. Publishing is outside this task.

## Measurements

Before integration the renderer was 961,524 bytes, 4,698 bytes above the recorded
956,826-byte baseline. The combined shared-regex/diagram build is 971,746 bytes.
After reviewing the marginal-size report, the baseline was deliberately updated
to that value; `./build.sh test test-editor -j2 --summary all` passes with its
normal size check enabled (34/34 steps, 124 executed tests, other suites cached).

`./build.sh chromium-editor-e2e chromium-diagrams-e2e -j2 --summary all` passes
12/12 steps. The diagram fixture covers three valid diagrams and three literal
fallback blocks at 1280×900 and 390×844, including standalone export. Renderer
initial linear memory is 1,376,256 bytes and observed fixture memory is
6,225,920 bytes; these are fixture measurements, not a worst-case bound. The
renderer uses a 32 KiB source limit, 128 nodes, 256 edges and a 2 MiB per-diagram
scratch arena before falling back to source code.

The native `zig-md-render` executable renders the same fixture into standalone
HTML with three diagrams and three fallback blocks. The nine Node test files in
the release checklist pass 84/84 tests; visual-math, source-viewer and migration
browser checks also pass. A copied checkout passes `test-editor check-wasm-size`
(11/11 steps, 18/18 tests) after fetching dependencies into an initially empty
global cache. Its only sibling directories are its owned caches.

Two `./build.sh package-extension --release=small -j2 --summary all` runs produce
the same 34-entry extension ZIP with both Wasm files and version 0.21.0:
`0a67e158c4cbae961346b5d2d2889f58e391133488f3c3ad6e038a66f008b1c9`.
No store upload, push, real IME/accessibility qualification or cross-platform
browser run was performed; the CI changes are prepared locally.

The final 0.21.1 package with the tagged regex distribution also passes 43/43
combined native/browser/size/package steps and the ReleaseSafe editor check.
Two final ZIP builds match:
`85b9f3cac597c2ea211b60e15c2c9b47005d4804163e1a53ca6380409f7a0f8e`.
The ZIP's two Wasm files are byte-identical to those qualified in 0.21.0, and
the size baseline remains 971,746 bytes.

## Follow-up qualification (0.21.2)

The real-browser suite now rejects 14 hostile/colliding SVG cases per viewport,
including active content, external paints/markers, duplicate/missing markers,
mixed namespaces and malformed metadata. Separate SVG roots cannot reuse a
marker namespace; all colliding roots are removed. Ordinary HTML cannot claim
the reserved marker IDs. Labels and descriptions preserve literal escaped
markup. The narrow viewport also exercises native keyboard scrolling, and both
viewports check print overflow and system forced colors. Screenshots and JSON
measurements are written to `zig-out/diagrams-*` and `zig-out/diagram-e2e.json`.

The Wasm suite checks source/node/edge limit fallback, recovery and repeated
72-node rendering. This exposed Zig 0.17's BrkAllocator accepting a shrink from
a page allocation into a small slot. The renderer's allocator adapter refuses
that transition so normal copy/free preserves its size classes. The workaround
adds 76 bytes: the reviewed renderer baseline is now 971,822 bytes. The browser
fixture still observes 6,225,920 bytes of renderer memory. These are workload
measurements, not a universal memory bound.

The native gate passes 31/31 steps, all 86 Node tests pass, and both Chromium
viewports pass. The shared stylesheet now supplies visible global scrollbar
tokens and forced-colors behavior; `DESIGN.md` records existing visual ownership.
