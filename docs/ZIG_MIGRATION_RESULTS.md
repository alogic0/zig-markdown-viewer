# Zig-first migration results

Completed for existing application functionality on 2026-09-08, version **0.17.13**.
Each implementation slice has its own commit on `feature/editor-prototype`; the
slice ledger is in [the baseline report](ZIG_MIGRATION_BASELINE.md). No dependencies,
major version, extension permissions or remote services were changed.

## Ownership delivered

| Responsibility | Authoritative implementation |
| --- | --- |
| Settings, file registry, recent ordering/filtering, names | `src/app/settings.zig`, `files.zig`, `recent.zig`, `services.zig`, `text.zig` |
| Command resolution, viewer/search state, request tokens, browser effect decisions | `src/app/commands.zig`, `state.zig`, `requests.zig`, `services.zig` |
| Committed source, directed selections, undo/redo, dirty/saved content, native edit deltas | `src/editor.zig`, `editor_history.zig`, `editor_endings.zig` |
| Line and sparse UTF-16 indexing; search, replacement and decoration composition | `src/editor_index.zig`, `editor.zig`, `highlight.zig` |
| Ordered heading IDs/labels/levels/source spans; TOC/code controls | `src/renderer.zig`, `src/app/presentation.zig` |
| Shared native/browser standalone assembly and export naming | `src/app/standalone.zig` |
| Browser-parsed HTML/MathML/visual-math policy and URL schemes | `src/app/html_policy.zig`, `math_policy.zig` |

The small `app.wasm` serves popup and service worker without linking the Markdown,
syntax or math engines. Viewer/editor contexts also load `renderer.wasm`. Each core
owns its domain state; JavaScript stores browser objects and projections. Recent
writes are serialized by the service worker. Save revision identity is captured
source plus line endings; asynchronous requests carry monotonically increasing
scope tokens. A save marks only its captured content saved, leaving later edits dirty.
Synchronous rendering needs no asynchronous render revision queue.

History is bounded to 200 entries/16 MiB, including newline metadata. Transport uses
native input deltas where supported and snapshot reconciliation for composition or
unsupported input events. This is not a piece-table implementation. Native visual
navigation and composition remain delegated to Chromium; committed changes all join
Zig history. Extended keyboard customization, palettes, Markdown commands, grapheme
movement and multiple selections remain separate features in the editor roadmap.

## Retained JavaScript audit

Every current named function/method is inventoried in
[the final JS audit](ZIG_MIGRATION_JS_AUDIT.json); anonymous callbacks inherit their
module's browser role. The original baseline inventory remains historical.

- **`app.js`:** Wasm JSON encoding, output ownership and typed operation wrappers. Browser Unicode lowercase/trim supplies existing recent-search semantics without another Unicode database.
- **`wasm.js`:** Wasm byte/UTF-16 wire encoding, memory views, status translation and versioned result decoding. Native inputType values are translated into ABI edit kinds; command-name decisions now execute in Zig.
- **`browser.js`:** Chrome storage/messages, DOM notifications and settings projection, browser URL parsing/decoding, Blob downloads and browser resource lifetime.
- **`background.js`:** Synchronous service-worker registration, promise serialization of storage and redirect IO, tab/file fetch APIs and error delivery. Zig services decide message routes and request descriptors; registry/settings/recent policy come from the same core.
- **`content.js`:** Page-source extraction, shell construction and event wiring, CSS/font loading, browser-parsed heading/code snapshots, applying Zig markup/view state, clipboard, timers and request completion checks. Scroll/active-TOC selection uses measured rectangles. Static toolbar icons and short control labels stay with DOM projection.
- **`source.js`:** Local-page/bootstrap detection, browser asset installation, source fetch/clipboard/download, applying Zig highlights/settings, timer and stale-completion mechanics. The source shell and SVG icons are static UI.
- **`editor.js`:** Native textarea/input/composition/selection observation, applying Zig source/history/search/status results, live DOM validation, measured overlay/gutter/paired scrolling, debouncing, focus/dialogs and writable file handles. Name/content verification remains at actual file IO; promise queues serialize writes. Short labels project Zig flags. Native visual navigation stays with Chromium.
- **`popup.js`:** Reading controls and applying validated settings/recent items, static tab/panel visibility, storage/tab effects and locale date formatting. Checkbox inversion represents the existing Wide control; range values enter Zig validation.
- **`source-languages.js`:** Browser URL parsing and percent decoding; language eligibility and redirect rules call Zig. No handwritten language registry remains.
- **`sanitizer.js`:** Inert template parsing, bounded iterative DOM observation and browser URL canonicalization, one batched Zig validation call, then mutation application. No validation policy tables/grammars remain.
- **`mathml-policy.js`:** Compatibility wrapper over Zig element/tree validation for integration tests and consumers; namespace string is a browser platform identifier.
- **`html-math-policy.js`:** Compatibility wrapper over Zig visual element/glyph/tree validation. Observes closest composite and attributes; no class/style/glyph allowlists remain.
- **`standalone.js`:** Browser URL decomposition and calls to shared Zig document assembly and naming.
- **`standalone-runtime.js`:** Explicit offline runtime exception: DOM theme/TOC toggles, media queries, clipboard fallback, measured active-heading scrolling. One source asset is embedded by both native/browser builders; no parser Wasm is embedded in exported HTML.

## Measurements

The archived measurements used Zig `0.17.0-dev.1756+613c03321`, release-small
Wasm, the former server-side JavaScript runtime (v20.20.0) and Chrome 152
on Linux with an AMD Ryzen 7 7840HS. Each fixture ran five times.
The renderer reports cover [before](ZIG_MIGRATION_BASELINE.json) and
[after](ZIG_MIGRATION_FINAL_BENCHMARK.json).

| Fixture | Render ms, before → after | Search ms, before → after | Final retained renderer bytes |
| --- | ---: | ---: | ---: |
| empty | 0.005 → 0.007 | 0.169 → 0.175 | 1,703,936 |
| unicode | 0.354 → 0.453 | 0.490 → 0.505 | 2,162,688 |
| crlf | 0.270 → 0.346 | 1.910 → 0.591 | 2,162,688 |
| math | 1.210 → 1.446 | 0.770 → 0.898 | 2,293,760 |
| long_line | 1.590 → 1.513 | 6.106 → 6.018 | 3,670,016 |
| large | 3.949 → 4.863 | 564.668 → 7.090 | 4,980,736 |

Renderer: 894,081 → 911,131 bytes (+1.9%). Application core:
144,157 bytes, including standalone assembly/runtime and DOM/math policy. Combined
Wasm is 1,055,288 bytes. Packaged JavaScript: 101,449 → 89,710 bytes
(−11.6%). Ownership is the primary result; UI assets and browser mechanics remain.
The initial 64 KiB policy-core threshold was deliberately exceeded as shared
registry, standalone assembly and validation moved in; the popup still avoids the
911 KiB renderer and typesetting dependencies.

The large fixture now transfers 1,000 ordered heading records as well as HTML.
Its final render increase is under 1 ms; retained renderer memory is 11.8% above
baseline, below the provisional 25% review threshold. Search uses a constant number
of Wasm calls instead of two calls per match. The original long-line literal-query
fixture had no matches; an added dense 10,000-match browser fixture exposed quadratic
conversion work, fixed with sparse checkpoints (670.9 → 17.8 ms median).

[Browser measurements](ZIG_MIGRATION_BROWSER_BENCHMARK.json) additionally include
inert DOM parsing, snapshot encoding, Zig policy and mutation application. Initial
page-context load was 20.6 ms for app and 19.5 ms for renderer (OS cache may be warm).
Median large-document render/validation was 50.1 ms; math-heavy was 14.5 ms. These
are not visible-layout measurements and there is no equivalent pre-migration browser
sample, so no browser speedup is claimed. Large-document DOM validation remains the
main measured UI cost. Worker rendering is deferred: DOM observation/application
must still run in the browser, and moving only the ~5 ms renderer would not remove
that cost. Future optimization should measure DOM snapshot reuse first.

The standalone 10,000-node policy benchmark is in
[policy measurements](ZIG_MIGRATION_POLICY_BENCHMARK.json). Browser memory records
include retained linear memory and 20 ms samples of summed browser-family RSS.
The sampled process-family peak was 1,257,644,032 bytes;
shared pages count per process, and shorter peaks may be missed. End-of-run resident
bytes and summed live-process high-water marks are also included. There is no
pre-migration process-memory sample, so these do **not** establish a before/after
process-memory regression. Exact peak profiling remains a measurement limitation.

For a current run in Chromium, use the [browser prerequisites](../README.md#verification) and these commands.

```sh
./build.sh test
./tools/build_cdp.sh
./build.sh benchmark-wasm
./build.sh chromium-migration-benchmark
```

## Qualification

- Pinned native tests and all 81 JavaScript tests pass.
- Chromium editor tests cover native-scrollbar boundaries, selection/caret stability,
  source HTML highlighting, search/replacement, undo/redo, composition reconciliation,
  original-file checks and save-during-typing.
- Chromium source tests cover preserved URLs, shell redirects, HTML exclusion,
  settings switches, concurrent recent visits, real popup setting/filter/clear flows,
  and stopping/restarting the actual service worker before another recent write.
- Chromium math tests cover hostile markup, namespace/style policy, glyph geometry,
  raw heading/code preservation, failed-core/oversized-tree rejection and offline export.
- All 7,546 old/new element-policy comparisons agreed; parsed Chromium trees agreed
  for generated math and hostile-markup fixtures before removing old JS rules.
- Packaging rejects an archive missing either Wasm core. Repeated package builds
  produce identical ZIP bytes. Extension JS syntax checks, project-owned Zig
  formatting, package size gate and ZIP
  integrity pass. Full-tree formatting reports four unchanged vendored regex files
  (`regex/hir.zig`, `regex/nfa.zig`, `regex/unicode.zig`, `parser.zig`); these also differ
  from the pinned formatter in the pre-migration baseline and were not rewritten.

Actual IME devices, international keyboard layouts and assistive technologies still
need manual release qualification. Automated composition events do not substitute
for that check. Native visual navigation was retained. No release tag, remote push
or store publication was performed.

Package: `zig-out/dist/zig-markdown-viewer-0.17.13.zip`. SHA-256:
`c9c45b3441192f9fe3c2aad2e8279e10b6144949565b85a30ed065009071a52d`.
