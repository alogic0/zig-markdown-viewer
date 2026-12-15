# Shared Mermaid engine adoption

Viewer 0.46.4 pins Mermaid engine 0.14.0 at commit
`fa8c1b600ad54d930c28462501e0d5fded99d97f`.
Viewer 0.33.0 adopted Mermaid engine 0.12.0 at commit
`ea013f48432bada81760bc365cd272be78607ede`. The initial adoption used
engine 0.9.0 at `37b4d4960ad85b4455fb03cc45f58164fd48bb46` and viewer
0.20.1 at `3ed583e`.

## Contract and ownership

The independent engine repository owns parsing, measured wrapping and layout.
The viewer owns fenced-block admission, document-local marker identities, inert
SVG validation, existing theme/scroll behavior, accessible metadata and literal
code fallback. Generated diagrams must survive the same sanitizer in the viewer,
editor preview and standalone export. Invalid, empty, unsupported or over-limit
fences retain their source as code. External SVG resources and active content
remain forbidden; ordinary user-selected linked Markdown images retain their
existing policy.

Normal builds fetch the engine from its GitHub repository. Zig verifies the
source at the pinned commit against the package hash in [the viewer manifest](../build.zig.zon).

## Engine update in 0.46.4

The viewer continues to use automatic layout and its own themed SVG export.
The new engine also offers placement hints and standalone SVG exports for
other hosts. Both options remain unused in the viewer.

On Linux with Zig 0.17.1 and Chrome 158, `./build.sh chromium-diagrams-e2e`
produced byte-identical light and dark screenshots at 1280×900 and 390×844
before and after the update. Each run rendered six diagrams, preserved three
literal fallback blocks and rejected the same 14 invalid SVG cases. The
fixture used 6,291,456 bytes of linear memory in both runs.

The release-small renderer grew from 1,003,322 to 1,005,016 bytes
(+1,694 bytes, 0.17%). The app stayed at 223,301 bytes. The exact renderer
size check runs with `./build.sh test`.

## Entity-relationship diagrams in 0.33.0

An `erDiagram` fence accepts named entities with optional attribute blocks.
Rows can carry a type, name, keys (`PK`, `FK`, `UK`) and a quoted comment.
Cardinality symbols at either end show exactly one, zero or one, one or more,
or zero or more. The solid `--` line indicates an identifying relationship.
The dotted `..` line indicates a non-identifying relationship.

The [order schema fixture](../tests/fixtures/diagrams.md) contains two
relationships, including one with a quoted label. Browser checks cover the
symbols, box and label bounds, separate marker IDs and theme colors. The
print fixture checks that entity names, attributes and relationships stay on
one page. Unsupported directives and incomplete attribute blocks display the
original Markdown fence as code.

## State diagrams in 0.31.0

A `stateDiagram-v2` fence can introduce states in transitions or give a state
a display name with `state "Reading file" as Reading`. The engine supports
labeled transitions, cycles, self-loops and graph direction. A transition
from `[*]` draws a solid initial disk. A transition to `[*]` draws a separate
final disk inside a ring. Both count toward the 128-node limit. The viewer
retains the original fence for composite and concurrent states, notes, and
diagrams exceeding the node, edge or source limits.

The mixed-diagram fixture checks escaped labels, marker geometry and distinct
colors in light, dark, forced-color and print modes. The editor fixture checks
changes in the live buffer. The print fixture exercises both the viewer and
exported HTML.

## Class diagrams in 0.26.0

A `classDiagram` fence can declare a class, list its attributes and methods,
or introduce classes in a relationship. For example, `Document <|-- MarkdownDocument`
draws an inheritance triangle at `Document`, and `MarkdownDocument --> Renderer : uses`
draws a labeled association. The engine also supports undirected associations,
reversed arrows, and graph direction. Multiplicities, namespaces, stereotypes,
and other relationship types preserve the fence as source.

The viewer attaches a “Class diagram” title and the original source as its
description. The engine draws compartments and inheritance arrows using SVG
elements already accepted by the sanitizer. Class labels use Arial or Liberation
Sans to match the engine's font metrics. The browser fixture checks compartment
bounds, the inheritance arrow tip and standalone export on desktop and mobile.
The print fixture verifies that both classes and the members stay on one PDF
page. The packed renderer is 956,472 bytes, up 5,114 bytes from 0.25.0.

## Delivery

- [x] Read existing policies and run the baseline native/WASM checks.
- [x] Verify/fix flowcharts, sequence messages, notes, long labels, cycles,
  self/parallel links and mixed documents through actual browser sanitization.
- [x] Verify local marker ownership, literal fallback, escaped labels, themes,
  narrow scrolling, native HTML and standalone export.
- [x] Pin the reviewed source by commit ID and Zig package hash.
- [x] Build the editor and renderer size gate from a copied checkout with no
  sibling libraries and an initially empty global package cache.
- [x] Check source-integrity admission: changed, missing and unexpected files
  under `src/`, and an outside symlink, all differ from the pinned package hash.
- [x] Correct support/maintenance documentation and add native/WASM/browser CI.
- [x] Run native/Wasm/browser checks, record measurements and create a reproducible
  local extension package. Publishing is outside this task.

## Initial measurements in 0.21.0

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
HTML with three diagrams and three fallback blocks. The nine JavaScript test files in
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

The native gate passes 31/31 steps, all 86 JavaScript tests pass, and both Chromium
viewports pass. The shared stylesheet now supplies visible global scrollbar
tokens and forced-colors behavior; `DESIGN.md` records existing visual ownership.

## Final engine pin and package (0.21.3)

Screenshot review exposed a horizontal cycle/parallel-link label painted behind
its node boxes. Engine 0.9.1 now expands horizontal rank gaps to the measured
edge-label width with padding. Its LR/RL regression and all 32 engine tests pass
in Debug and ReleaseSafe. The browser now checks actual edge-text boxes against
node boxes; this regression fails on 0.9.0 and passes with the pinned 0.9.1.
That release recorded the engine revision, archive SHA-256 and package hash.
Its MIT notice shipped in `extension/licenses/zig-mermaid-viewer.txt`.

Final renderer size is 971,960 bytes, an additional 138 bytes for the spacing
fix. The size report was reviewed and the normal gate remains enabled. The
application core is 156,941 bytes. The repeated 72-node Wasm workload stabilizes
at 7,077,888 bytes of linear memory. The browser fixture remains at 6,225,920
bytes; neither workload is a universal memory bound.

Verification includes all 86 JavaScript tests, the editor's ReleaseSafe native tests,
and all five Chromium suites (18/18 build steps). Diagrams are checked at
1280×900 and 390×844, including keyboard scrolling, reduced motion, standalone
export, print and both light/dark themes under forced colors. The native CLI
also produces three diagrams and three literal fallback blocks from the same
fixture. Zig formatting, JavaScript syntax, DESIGN.md lint and the strict static
UI audit pass.

A copied source checkout with no engine sibling and an initially empty global
cache passes 37/37 native/size/package steps and 144/144 tests. The final ZIP is
also rebuilt in a separate copied checkout and compared byte for byte. It has
35 entries, both qualified Wasm modules, version 0.21.3 and the engine notice.
Its SHA-256 is
`0c9d6e37d183071a114c173b616c056c0889c19fa020b88095bce11149073b4e`.
