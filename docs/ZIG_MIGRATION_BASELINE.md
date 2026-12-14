# Zig migration baseline and ownership inventory

Captured 2026-09-08 at version 0.16.1 (baseline commit `03b2619`).

## Reproduction and budgets

The [archived samples and machine information](ZIG_MIGRATION_BASELINE.json)
come from the original server-side JavaScript harness. They exclude DOM
layout and process peak RSS. All three Chromium end-to-end checks passed
before migration. For current runs in Chrome, use the
[rendering benchmark](RENDERING_BENCHMARK.md).

Renderer: 894,081 bytes. Packaged JavaScript: 101,449 bytes.

| Fixture | Bytes | Median render ms | Median search ms | Retained Wasm bytes |
| --- | ---: | ---: | ---: | ---: |
| empty | 0 | 0.005 | 0.169 | 1703936 |
| unicode | 2950 | 0.354 | 0.490 | 2162688 |
| crlf | 1550 | 0.270 | 1.910 | 2162688 |
| math | 4600 | 1.210 | 0.770 | 2228224 |
| long_line | 50008 | 1.590 | 6.106 | 3670016 |
| large | 48000 | 3.949 | 564.668 | 4456448 |

Provisional regression gates: investigate a median latency increase above 20% and 1 ms on the same machine; investigate linear-memory growth above 25%; review every renderer size change. Small-context policy Wasm should stay below 64 KiB initially. These are review thresholds, not claims about UI responsiveness. Real IME, international keyboards, and assistive technology require manual qualification before native editing is replaced.

## Behavior contract

- Settings retain defaults and independent viewer switches. Invalid persisted values fall back to validated defaults.
- Recent files contain metadata only, newest first, deduplicated by URL and bounded to 20. Cross-tab read/modify/write currently races; serialize updates in the policy slice.
- Local supported sources retain their URL; shell files use the dedicated page; HTML and remote source stay excluded.
- Browser Markdown retains sanitized raw HTML and resolved links. Native exports escape raw HTML.
- Native textarea typing, composition, directed selection and visual navigation stay available. Programmatic substitution currently lacks unified undo.
- Original-file save verifies name and saved contents before overwrite; cancellation leaves state intact.
- Standalone output remains offline with theme, TOC, copy and scroll controls.

## Function ownership

B = browser mechanism, D = deterministic logic, M = mixed controller requiring extraction, S = small standalone runtime exception. Anonymous callbacks inherit their enclosing operation. Wasm transport stays in JS.

### `background.js`

| Function | Class | Destination |
| --- | --- | --- |
| `configureShellRedirect` | M | Zig application/document/policy module |
| `openEditor` | B | Browser IO, layout or Wasm transport |
| `closeEditor` | B | Browser IO, layout or Wasm transport |
| `fetchDocument` | B | Browser IO, layout or Wasm transport |

### `content.js`

| Function | Class | Destination |
| --- | --- | --- |
| `storageGet` | B | Browser IO, layout or Wasm transport |
| `storageSet` | B | Browser IO, layout or Wasm transport |
| `fileName` | D | Zig application/document/policy module |
| `extractSource` | B | Browser IO, layout or Wasm transport |
| `fetchSource` | B | Browser IO, layout or Wasm transport |
| `setFavicon` | B | Browser IO, layout or Wasm transport |
| `sanitize` | M | Zig application/document/policy module |
| `buildShell` | M | Zig application/document/policy module |
| `openEditor` | B | Browser IO, layout or Wasm transport |
| `applySettings` | M | Zig application/document/policy module |
| `cycleTheme` | M | Zig application/document/policy module |
| `renderCurrent` | M | Zig application/document/policy module |
| `enhanceCodeBlocks` | M | Zig application/document/policy module |
| `standaloneTocHtml` | M | Zig application/document/policy module |
| `closeMobileToc` | M | Zig application/document/policy module |
| `exportStyles` | B | Browser IO, layout or Wasm transport |
| `downloadStandalone` | M | Zig application/document/policy module |
| `buildToc` | M | Zig application/document/policy module |
| `updateScrollButton` | M | Zig application/document/policy module |
| `updateActiveTocLink` | M | Zig application/document/policy module |
| `updateScrollState` | M | Zig application/document/policy module |
| `notify` | B | Browser IO, layout or Wasm transport |
| `saveRecent` | M | Zig application/document/policy module |
| `startAutoRefresh` | M | Zig application/document/policy module |
| `refreshSource` | M | Zig application/document/policy module |
| `restoreRawDocument` | M | Zig application/document/policy module |
| `initialize` | M | Zig application/document/policy module |

### `editor.js`

| Function | Class | Destination |
| --- | --- | --- |
| `safeSourceUrl` | M | Zig application/document/policy module |
| `sourceFileName` | D | Zig application/document/policy module |
| `fileName` | D | Zig application/document/policy module |
| `storageGet` | B | Browser IO, layout or Wasm transport |
| `storageSet` | B | Browser IO, layout or Wasm transport |
| `fetchSource` | B | Browser IO, layout or Wasm transport |
| `notify` | B | Browser IO, layout or Wasm transport |
| `isDirty` | D | Zig application/document/policy module |
| `hasLocalSource` | D | Zig application/document/policy module |
| `updateDocumentState` | M | Zig application/document/policy module |
| `setPreviewVisible` | M | Zig application/document/policy module |
| `textareaSelection` | B | Browser IO, layout or Wasm transport |
| `revealSourceOffset` | B | Browser IO, layout or Wasm transport |
| `revealActiveSearchMatch` | B | Browser IO, layout or Wasm transport |
| `selectSourceRange` | B | Browser IO, layout or Wasm transport |
| `renderNow` | M | Zig application/document/policy module |
| `syncSourceScroll` | B | Browser IO, layout or Wasm transport |
| `syncSourceFocus` | B | Browser IO, layout or Wasm transport |
| `renderLineNumbers` | D | Zig application/document/policy module |
| `syncPairedScroll` | B | Browser IO, layout or Wasm transport |
| `handleSourceScroll` | B | Browser IO, layout or Wasm transport |
| `handlePreviewScroll` | B | Browser IO, layout or Wasm transport |
| `decorateSearchMatches` | M | Zig application/document/policy module |
| `updateActiveSearchHighlights` | M | Zig application/document/policy module |
| `searchOptions` | M | Zig application/document/policy module |
| `updateSearchStatus` | M | Zig application/document/policy module |
| `resetSearchState` | M | Zig application/document/policy module |
| `updateSearch` | M | Zig application/document/policy module |
| `moveSearch` | M | Zig application/document/policy module |
| `substitute` | M | Zig application/document/policy module |
| `setReplacementOpen` | M | Zig application/document/policy module |
| `openSearch` | M | Zig application/document/policy module |
| `closeSearch` | M | Zig application/document/policy module |
| `renderSourceHighlight` | M | Zig application/document/policy module |
| `scheduleRender` | M | Zig application/document/policy module |
| `setDocument` | M | Zig application/document/policy module |
| `markdownPickerOptions` | M | Zig application/document/policy module |
| `chooseFileToOpen` | B | Browser IO, layout or Wasm transport |
| `requestOpenFile` | M | Zig application/document/policy module |
| `writeFile` | B | Browser IO, layout or Wasm transport |
| `saveAs` | B | Browser IO, layout or Wasm transport |
| `saveOriginal` | B | Browser IO, layout or Wasm transport |
| `save` | M | Zig application/document/policy module |
| `returnToViewer` | M | Zig application/document/policy module |
| `requestReturnToViewer` | M | Zig application/document/policy module |
| `handleGlobalKeydown` | M | Zig application/document/policy module |
| `handleSearchKeydown` | M | Zig application/document/policy module |
| `handleReplaceKeydown` | M | Zig application/document/policy module |
| `handleKeydown` | M | Zig application/document/policy module |
| `cycleTheme` | M | Zig application/document/policy module |
| `bindActions` | M | Zig application/document/policy module |
| `initialize` | M | Zig application/document/policy module |

### `html-math-policy.js`

| Function | Class | Destination |
| --- | --- | --- |
| `parseClasses` | D | Zig application/document/policy module |
| `parseStyle` | D | Zig application/document/policy module |
| `sameKeys` | D | Zig application/document/policy module |
| `allowsElement` | D | Zig application/document/policy module |
| `allowsGlyphText` | D | Zig application/document/policy module |
| `allowsVisualTree` | M | Zig application/document/policy module |
| `allowsTree` | M | Zig application/document/policy module |
| `allowsStyle` | M | Zig application/document/policy module |

### `mathml-policy.js`

| Function | Class | Destination |
| --- | --- | --- |
| `allowsColumnLines` | D | Zig application/document/policy module |
| `allowsElement` | D | Zig application/document/policy module |
| `allowsTree` | M | Zig application/document/policy module |

### `popup.js`

| Function | Class | Destination |
| --- | --- | --- |
| `storageGet` | B | Browser IO, layout or Wasm transport |
| `storageSet` | B | Browser IO, layout or Wasm transport |
| `setupTabs` | M | Zig application/document/policy module |
| `setupSettings` | M | Zig application/document/policy module |
| `updateOutput` | M | Zig application/document/policy module |
| `renderRecent` | M | Zig application/document/policy module |
| `initialize` | M | Zig application/document/policy module |

### `sanitizer.js`

| Function | Class | Destination |
| --- | --- | --- |
| `sanitize` | M | Zig application/document/policy module |
| `secureUrl` | M | Zig application/document/policy module |

### `source-languages.js`

| Function | Class | Destination |
| --- | --- | --- |
| `fileName` | D | Zig application/document/policy module |
| `languageForUrl` | D | Zig application/document/policy module |
| `shellRedirectRule` | M | Zig application/document/policy module |

### `source.js`

| Function | Class | Destination |
| --- | --- | --- |
| `storageGet` | B | Browser IO, layout or Wasm transport |
| `storageSet` | B | Browser IO, layout or Wasm transport |
| `fetchSource` | B | Browser IO, layout or Wasm transport |
| `extractSource` | B | Browser IO, layout or Wasm transport |
| `installAssets` | B | Browser IO, layout or Wasm transport |
| `buildShell` | M | Zig application/document/policy module |
| `sourceButton` | M | Zig application/document/policy module |
| `notify` | B | Browser IO, layout or Wasm transport |
| `applySettings` | M | Zig application/document/policy module |
| `render` | M | Zig application/document/policy module |
| `showError` | M | Zig application/document/policy module |
| `cycleTheme` | M | Zig application/document/policy module |
| `toggleWrap` | M | Zig application/document/policy module |
| `copySource` | B | Browser IO, layout or Wasm transport |
| `downloadSource` | B | Browser IO, layout or Wasm transport |
| `startAutoRefresh` | M | Zig application/document/policy module |
| `refreshSource` | M | Zig application/document/policy module |
| `saveRecent` | M | Zig application/document/policy module |
| `bindActions` | M | Zig application/document/policy module |
| `restoreRawDocument` | M | Zig application/document/policy module |
| `initialize` | M | Zig application/document/policy module |

### `standalone.js`

| Function | Class | Destination |
| --- | --- | --- |
| `updateTocToggle` | S | Shared standalone runtime |
| `closeMobileToc` | S | Shared standalone runtime |
| `updateThemeToggle` | S | Shared standalone runtime |
| `copyText` | S | Shared standalone runtime |
| `updateScrollState` | S | Shared standalone runtime |
| `escapeHtml` | D | Zig application/document/policy module |
| `finiteNumber` | D | Zig application/document/policy module |
| `buildHtml` | D | Zig application/document/policy module |
| `downloadName` | D | Zig application/document/policy module |

### `wasm.js`

| Function | Class | Destination |
| --- | --- | --- |
| `constructor` | B | Browser IO, layout or Wasm transport |
| `render` | B | Browser IO, layout or Wasm transport |
| `renderSource` | B | Browser IO, layout or Wasm transport |
| `setEditorSource` | B | Browser IO, layout or Wasm transport |
| `setEditorSelection` | B | Browser IO, layout or Wasm transport |
| `moveEditor` | B | Browser IO, layout or Wasm transport |
| `searchEditor` | B | Browser IO, layout or Wasm transport |
| `moveEditorSearch` | B | Browser IO, layout or Wasm transport |
| `clearEditorSearch` | B | Browser IO, layout or Wasm transport |
| `substituteEditor` | B | Browser IO, layout or Wasm transport |
| `editorSearchState` | B | Browser IO, layout or Wasm transport |
| `releaseEditor` | B | Browser IO, layout or Wasm transport |
| `withInput` | B | Browser IO, layout or Wasm transport |
| `renderBytes` | B | Browser IO, layout or Wasm transport |
| `throwLastError` | B | Browser IO, layout or Wasm transport |
| `load` | B | Browser IO, layout or Wasm transport |


## Completed migration slices

- 0.16.2: shared settings defaults/type/range validation in a separate 62,600-byte application Wasm. Viewer, source, editor, popup and background callers migrated. Existing unversioned storage is normalized in memory; legacy keys are ignored. Native, ABI, all JavaScript tests and three Chromium suites pass.

- 0.16.3: language registry, local-source eligibility, shell redirect policy and recent-document rules now execute in Zig. Service-worker coordination prevents lost concurrent visits and orders clear requests with visits. All native, focused ABI and Chromium tests pass. Application Wasm is 72,657 bytes: the 64 KiB provisional threshold is intentionally exceeded by the added registry/JSON output; it remains far smaller than the renderer. Unicode lowercase normalization uses the host string API to preserve the former search semantics.

- 0.16.4: existing editor shortcuts resolve through a typed Zig registry with composition/AltGraph/dialog guards. Theme, wrapping, TOC/mobile behavior, preview, search panels and refresh interval transitions are owned by persistent Zig view state. Three Chromium suites and focused native/ABI tests pass. Future shortcut customization remains governed by the editor feature roadmap.

- 0.17.0: bounded Zig undo/redo (200 snapshots / 16 MiB), saved-content comparison independent of history eviction, line counts and gutter text, directed-selection restoration and CRLF file serialization. Native input and complete composition commits join the same history as substitution. Native, ABI and Chromium editor tests pass. Renderer grows from 894,081 to 898,380 bytes. Snapshots are an intermediate implementation; edit-delta transport and line indexing are next. Mixed line endings currently serialize using CRLF when any CRLF was loaded; preserve finer-grained endings in the delta slice.

- 0.17.1: indexed byte/UTF-16/line lookup and per-line ending metadata preserve mixed LF/CRLF/CR through edits, saved snapshots and undo. The prior mixed-ending limitation is resolved. Renderer: 902,467 bytes. Large-fixture search median: 6.869 ms versus 564.668 ms at baseline; raw samples are in `ZIG_MIGRATION_INDEX_BENCHMARK.json`. Native offset/mixed-ending tests, Wasm tests and Chromium editor tests pass.

- 0.17.2: normal insertion/backward/forward deletion sends native input deltas; unsupported input and composition use one committed snapshot. Preview and highlighting render directly from Zig-owned source, eliminating their repeated source transfers. During composition, native text is visible while the highlight mirror is hidden. Native delta/Unicode tests, ABI tests and Chromium editor tests pass. Renderer: 903793 bytes.

- 0.17.3: Zig request IDs reject stale loads, refreshes, recent-list reads, pickers and saves. Document replacement invalidates pending effects. Browser file writes are serialized and save completion marks only its captured file bytes saved. Native/ABI request tests and Chromium save-during-typing, source-toggle and other editor tests pass.

### Source search decoration (0.17.4)

Zig composes indexed search marks with trusted syntax spans before returning editor
source HTML. The browser no longer splits text nodes or scans overlapping ranges;
it only updates active-match classes and measures scrolling. Native coverage checks
entity escaping, Unicode, and matches spanning syntax tokens. Native/Wasm tests and
Chromium editor regressions pass. Renderer size is 904,725 bytes (+932 bytes).

### Browser document presentation (0.17.5)

TOC markup, escaped raw presentation, and code-control wrappers now come from the
small Zig core. The browser supplies one heading/code snapshot, including headings
and code originating in sanitized raw HTML, then moves existing DOM nodes into the
returned wrappers and delegates clipboard events. Native policy tests and Chromium
visual math/export checks pass. Renderer size is unchanged.

### Shared standalone assembly (0.17.6)

Native and browser exporters now call `src/app/standalone.zig`. One runtime asset
provides offline browser interactions; its duplicated Zig/JS literals are removed.
CSS/font bytes enter assembly from each host, so the application Wasm does not
include another font. Download naming and option/title validation live in Zig.
Native raw HTML escaping and browser DOM sanitization remain separate input policies.
Native tests, seven standalone bridge/runtime tests, and Chromium visual math plus
offline export pass.

### Ordered renderer heading metadata (0.17.7)

The renderer returns ordered IDs, labels, levels and half-open UTF-8 source spans
with HTML from the same parse. Browser TOCs use these labels, supplementing them
with browser-parsed raw HTML headings. Native exports consume metadata through the
same Zig TOC builder; the HTML heading scan is removed. Native tests check duplicate
slugs, ordering and Unicode spans; Chromium math/export passes. The combined render
ABI owns HTML and metadata under one transient output lifetime.

### Browser-parsed HTML and math policy (0.17.8)

Zig now validates MathML vocabulary/attributes, visual math classes/styles/glyphs,
composite shape, task inputs, removed elements/attributes and allowed URL schemes.
JavaScript parses an inert template, snapshots nodes and browser-resolved URLs in
one call, and applies returned mutations before insertion. No fragment is returned
on core failure or size/depth violations. IDs are transient snapshot indexes;
limits are 100,000 nodes, 256 levels/attributes and the ABI's 8 MiB JSON input.

All 7,546 differential element/attribute cases agree with the previous JS policy.
Actual Chromium DOM comparisons also agree for generated visual math, raw headings/
code, hostile elements/attributes, relative/external/script URLs, raster/SVG data
URLs, task inputs and malformed MathML/composites. Durable browser regressions
include failure injection and oversized trees. All 79 JavaScript tests and Chromium
editor/visual math tests pass.

The 10,000-node policy fixture (899,456 JSON bytes, five samples) takes 22.73 ms
median including JSON/bridge work in the original JavaScript harness, with 15,400,960 bytes retained Wasm linear
memory; this is not browser peak memory. Raw samples are in
`ZIG_MIGRATION_POLICY_BENCHMARK.json`. Application Wasm is 135,228 bytes, a reviewed
22,993-byte increase for validation. Renderer size is unchanged.

### Portable actions and shared browser mechanisms (0.17.9)

Zig owns editor save/open/return decisions, document and search status, search-seed
limits, filename rules, picker descriptors, popup output formatting, and background
message routing. Background listeners register synchronously and execute validated
effects after core startup. Browser URL parsing, file verification and API errors
remain at the IO boundary. Native visual selections are synchronized to Zig.

`browser.js` now shares storage/messages, notifications, downloads, URL observations
and settings application. Chromium source coverage opens the real popup, changes
a persisted setting, filters recent files and clears them through the coordinator.
Editor/source/math browser checks and all JavaScript tests pass; fresh-instance tests
exercise message routing without previous application state.

### Final contract and duplication cleanup (0.17.10)

The combined renderer result uses a versioned 12-byte little-endian header with
HTML/metadata lengths followed by UTF-8 HTML and heading JSON. HTML no longer needs
JSON escaping/decoding. Named editor navigation resolves against the Zig command
enum, removing the handwritten JS command-number table. Native/browser exports
share code-control markup and filename cleanup, including browser-compatible Unicode
whitespace rules. Raw-HTML heading labels retain their previous normalization.
Native tests, all 81 JavaScript tests, and Chromium editor/math tests pass. Renderer
size is 910,198 bytes.

### Batched search results and worker lifecycle (0.17.11)

Search returns a versioned 24-byte little-endian header followed by packed UTF-16
start/end pairs. JavaScript reads the batch without calling Wasm per match. The
legacy scalar exports remain compatible for existing ABI consumers and tests.
Chromium editor and all 81 JavaScript tests pass. Source/popup qualification now closes
the real service-worker target, observes a new worker boot ID through a test-only
listener, and verifies post-restart recent-file coordination. Renderer size is
910,768 bytes; application Wasm is 144,157 bytes.

### Dense long-line search and browser measurements (0.17.12)

Browser qualification exposed repeated offset scans on one long line containing
10,000 matches. The index now records sparse UTF-8/UTF-16 checkpoints every 128 bytes
as well as line starts. Conversions scan at most 131 bytes from a checkpoint. Native
coverage compares every byte/UTF-16 offset around multibyte checkpoint boundaries.
The same Chromium dense-match fixture falls from 670.9 ms to 17.8 ms median.

`./build.sh chromium-migration-benchmark` measures initial application/renderer
loading, the renderer plus inert-DOM validation pipeline, regex search and retained
Wasm memory on all six fixtures. It records Linux browser-process-family RSS and
summed live-process high-water marks, explicitly not a simultaneous peak-RSS claim.
Native and Chromium editor checks pass. Renderer is 911,131 bytes (+363 bytes).

### Release qualification and package contract (0.17.13)

The package validator now requires `app.wasm` as well as `renderer.wasm`; native
coverage rejects an otherwise valid archive missing the application core. The
completed plan, final function ownership audit, renderer and browser measurements and
qualification limits are recorded in `ZIG_MIGRATION_RESULTS.md`. Linux browser
process-family RSS is sampled every 20 ms, with shared-page/sampling limits stated.

The pinned native, JavaScript and Chromium checks, project-owned formatting, JS syntax checks
and ZIP integrity pass. Four unchanged vendored regex files remain outside the
project-owned formatting result. Repeated package builds produce the same ZIP.
Version 0.17.13 SHA-256:
`c9c45b3441192f9fe3c2aad2e8279e10b6144949565b85a30ed065009071a52d`.
