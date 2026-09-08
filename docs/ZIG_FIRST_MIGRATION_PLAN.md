# Zig-First Application Migration Plan

Status: completed for existing application functionality, version 0.17.13.
See [results and remaining browser ownership](ZIG_MIGRATION_RESULTS.md),
[baseline and slice ledger](ZIG_MIGRATION_BASELINE.md). Manual input/accessibility
qualification and exact peak-memory profiling limits are recorded in the results;
extended editor features remain in their separate roadmap.

## Goal

Move as much application functionality as possible into Zig while preserving the
viewer, source viewer, editor, popup, and standalone export behavior. JavaScript
should translate browser events into typed inputs, execute browser operations,
and apply results. Deterministic decisions, document transformations, validation,
application state, and generated markup should belong to Zig.

Success is measured by responsibility ownership and behavioral parity. Moving
JavaScript strings into Zig files does not count as moving functionality to Zig.
Static HTML and CSS can remain assets; rewriting static markup adds no application
capability. Avoid introducing a general DOM framework to reduce JavaScript lines.

This plan applies to the current working tree, including the source viewer and
shell-file redirect work. Preserve those changes during implementation. The
reference `~/prog/zig/virt-dif` demonstrates a simple pointer/length Wasm bridge,
but its JavaScript still owns formatting, rendering, history, and UI state. The
target here moves more application responsibility into Zig than that reference.

## Relationship to existing plans

[Architecture](ARCHITECTURE.md) describes the current implementation.
[Editor keybindings](EDITOR_KEYBINDINGS_PLAN.md) remains the behavioral specification
for commands, keymaps, accessibility, Unicode navigation, undo, and multiple
selections. This plan changes its intended layer ownership:

- Zig owns the command registry, binding resolution, context precedence, command
  availability, customization validation, and logical UI transitions.
- Browser-only commands enter the Zig dispatcher and return typed browser effects.
  JavaScript executes those effects; it does not duplicate command decisions.
- JavaScript observes focus, platform, composition, layout, and capabilities and
  supplies those facts to Zig. It applies theme and preview changes chosen by Zig.
- Native textarea actions remain native-backed until their replacement passes the
  editor plan's input, accessibility, and undo requirements.

Update the affected ownership paragraphs in the editor plan and architecture
document in the first implementation slice. The broader keyboard features remain
separate feature slices; migrating existing behavior does not require shipping
every planned shortcut at once.

## Current inventory and target ownership

| Area and current location | Zig responsibility after migration | Remaining browser adapter responsibility |
| --- | --- | --- |
| `src/renderer.zig`, `src/highlight.zig` | Existing Markdown, math, source highlighting, heading IDs; expose render metadata | Load Wasm and insert validated output |
| `src/editor.zig`, `extension/js/editor.js` | Source, directed selections, commands, search, replacements, revisions, dirty state, history, line index, highlight/search composition | Native input/composition, selection application, file handles, focus and measured scrolling |
| `extension/js/wasm.js` | Typed request/result contracts and validation | Encoding, memory transfer, status decoding, lifetime management |
| `extension/js/content.js`, `extension/js/source.js` | Viewer state, actions, settings transitions, refresh decisions, document metadata, TOC and code-block markup | Extract/fetch source, DOM updates, layout observation, timers, clipboard, downloads |
| `extension/js/popup.js` | Setting validation, recent-document filtering, action availability, display model | Read controls, execute storage/tab operations, locale date formatting |
| `extension/js/source-languages.js` | Canonical language/file registry and eligibility rules | Browser URL parsing and redirect API calls; generated lookup data where justified |
| `extension/js/background.js` | Message validation, routing decisions, refresh/recent update policy, redirect configuration | Register listeners, fetch, tabs, storage, execute redirect updates |
| `extension/js/sanitizer.js`, math policy modules | Allowed vocabulary, attribute/style validation, scheme policy, tree-shape decisions | Browser HTML parsing, URL canonicalization, tree snapshot and mutation |
| `extension/js/standalone.js`, `tools/render_html.zig` | One shared standalone document builder, TOC and export options | Browser resource loading/download; native filesystem IO; small exported-page runtime |

## Target structure

Suggested module boundaries, to be refined as each slice lands:

```text
src/
  app/
    state.zig          viewer/editor/popup state and transitions
    commands.zig       stable IDs, bindings, contexts, dispatch
    settings.zig       defaults, validation, persisted schema migrations
    recent.zig         deduplication, bounds, ordering, filtering
    files.zig          language registry, filename and eligibility rules
    effects.zig        browser requests and completion contracts
  editor.zig           document operations and search
  editor_history.zig   bounded transactions and saved revision
  document_view.zig    heading metadata, TOC, code controls, source decorations
  standalone.zig      shared complete HTML builder
  html_policy.zig     deterministic HTML/MathML validation
  wasm_api.zig        Wasm entry points and explicit wire encoding
  renderer.zig        rendering core, with ABI extracted incrementally
extension/js/
  wasm.js             memory and call adapter
  browser.js          shared browser effects and result application
  content.js          Markdown page initialization and event wiring
  source.js           source page initialization and event wiring
  editor.js           textarea/input/layout adapter
  popup.js            popup controls adapter
  background.js       service-worker lifecycle and browser services
  sanitizer.js        parse/snapshot/apply adapter
  standalone-runtime.js  shared, minimal exported-page interactions
```

Keep parser, typesetter, and highlighting responsibilities in their existing
packages. Viewer application state belongs in this repository. Extract ABI code
without forcing native callers through Wasm-shaped APIs.

## Runtime and boundary contract

1. **One authoritative state per context.** Each page owns its Zig application
   instance. Browser object references stay in a JS handle table. Persistent
   settings/recent data cross contexts through storage and messages, not shared
   Wasm globals. Identify a coordinator for serialized recent-list updates so
   simultaneous tabs cannot overwrite each other's read/modify/write operations.
2. **Events, state, effects.** A normalized event enters Zig; it returns a coherent
   view update plus typed effects such as `read_document`, `write_document`,
   `persist_settings`, `copy_text`, `open_tab`, or `schedule_refresh`. Completion,
   cancellation, and failure return as events with request and document revision
   IDs. Ignore stale fetch/render/save results. Saving revision N must not mark
   later edits saved; refresh must not silently overwrite an edited document.
3. **Preserve browser activation.** Load the core before enabling command controls.
   Dispatch synchronously and invoke gesture-dependent pickers/clipboard actions
   in the originating event turn. Do not await unrelated work before calling the
   browser API. Register service-worker listeners synchronously and manage async
   response lifetimes through the browser adapter.
4. **Small, typed ABI.** Use a bounded set of operations, command enums, versioned
   records, and UTF-8 pointer/length payloads. Specify wire offsets, integer widths,
   endianness, limits, optional values, and result lifetimes explicitly. Do not
   expose native Zig struct layout or return one export per key binding/DOM node.
5. **Ownership.** Define input, persistent state, and transient output allocations
   separately. Release/reset outputs deliberately. Refresh JS memory views after
   calls that may grow memory. Validate enums, ranges, UTF-8, handles, and lengths;
   errors must not partially change source or state. Include an ABI version check.
6. **Efficient updates.** Start with compatible source snapshots, then add edit
   deltas and a maintained line/UTF-16 index. Return source changes only when
   needed; batch metadata and match ranges. Keep UTF-8 bytes and browser UTF-16
   offsets explicitly distinguished. Coalesce layout events; do not cross Wasm
   separately for each line, token, or scroll measurement.
7. **Small-context loading.** Factor policy/state code so popup and service worker
   can use a small Wasm entry point without linking syntax/math engines. Measure
   whether a separate artifact is worthwhile. Build-generated static defaults and
   lookup tables may support synchronous bootstrap, but must derive from Zig and
   must not become a second handwritten implementation of application logic.
8. **Responsive execution.** Measure main-thread work on large documents. Introduce
   a rendering/search worker only if needed, with revision-aware messages and
   cancellation. Keep synchronous command resolution available for event ownership
   and user activation. Do not move work to a worker as an unmeasured prerequisite.

## Implementation phases

### Phase 0 — Inventory and parity baseline

- [x] Record each JS function as browser mechanism, deterministic logic, mixed
  logic, or static/generated data. Assign a destination or a browser-specific
  reason to retain it. Include standalone output and the service worker.
- [x] Record existing behavior for settings, recent files, source eligibility,
  raw HTML, links, editor save/undo, IME, and exported-page controls.
- [x] Capture release-small Wasm bytes, packaged JS bytes, cold initialization,
  render/search latency, bridge calls, retained Wasm memory and sampled browser-family
  peak RSS on reproducible fixtures. Record sampling and baseline comparison limits.
- [x] Use empty, Unicode, CRLF, math-heavy, long-line, and large documents. Record
  machine/browser/build and sample sizes; agree regression budgets from evidence.
- [x] Reconcile ownership with the existing editor plan as described above.

Exit: a checked-in inventory and measured baseline distinguish existing failures
from migration regressions. Existing behavior remains the default contract.

### Phase 1 — Shared policies and settings in Zig

- [x] Add canonical defaults, validated ranges/enums, schema migrations, language
  and special-filename registry, recent-list rules, and filename/export naming.
- [x] Preserve `enabled`/`sourceViewer` independence, local HTML exclusions, remote
  source exclusions, shell redirects, and supported-language fallback behavior.
- [x] Feed browser-parsed URL components to Zig. Preserve percent-decoding and
  malformed-path behavior without attempting a new browser URL parser.
- [x] Add the small policy ABI and generated bootstrap data to normal build and
  packaging paths. Remove duplicated defaults/tables from their JS callers.
- [x] Route recent updates through the coordinator; pass timestamps into Zig.
  Keep locale formatting in the browser and define ordering for equal timestamps.

Exit: native tests cover policies and malformed persisted input; Wasm callers use
the same results; setting/source/recent behavior is unchanged across contexts.

### Phase 2 — Application state, command dispatch, and effects

- [x] Implement typed events/results/effects and explicit state initialization,
  teardown, request IDs, revision IDs, and failure/cancellation handling.
- [x] Move viewer modes, theme/wrap/TOC/preview transitions, search-panel state,
  document status, refresh decisions, and command availability into Zig.
- [x] Define command registry and keybindings in Zig. JS supplies semantic key,
  code, modifiers, composition/AltGraph state, focus facts, and capabilities.
- [x] Return event ownership before JS calls `preventDefault()`. Preserve unknown
  shortcut pass-through, native actions, protected keys, and F6 focus escape.
- [x] Migrate existing commands first. Move customization, palette filtering,
  conflict detection, and shortcut labels into the same core as features arrive.
- [x] Replace repeated JS state branches with a shared result/effect application
  path. Keep native file-handle storage and selected-file verification at IO time.

Exit: event-sequence tests reproduce current actions without a browser; integration
tests prove picker activation, stale completion handling, cancellation, and focus.

### Phase 3 — Editor transactions and document ownership

- [x] Make Zig the authoritative committed document/selection state; textarea
  composition is a temporary browser-owned buffer reconciled at composition end.
- [x] Add edit deltas, line indexing, directed selections, saved-content tracking,
  and bounded history. Dirty state must remain correct after undo and after typing
  back to saved content, including when old history entries have been evicted.
- [x] Route native input, paste, replacement, and programmatic commands through a
  coherent transaction path. Avoid feedback loops when applying Zig results.
- [x] Capture the existing undo behavior before changes. Switch Undo/Redo only
  when every committed mutation participates; do not strand native history during
  the transition or count intermediate IME composition as independent edits.
- [x] Preserve line endings across textarea normalization through an explicit
  source/IO representation. Keep grapheme navigation, line/Markdown operations and
  multiple selections in their separately specified editor feature slices.
- [x] Keep native visual-line/page movement until real browser geometry can drive
  an equivalent implementation. Synchronize its resulting selection into Zig.

Exit: Unicode, IME, undo/redo, reversed selection, CRLF, save-during-edit, and history
limit cases pass; long-document updates do not repeatedly transfer unchanged text.

### Phase 4 — Render metadata and document presentation

- [x] Expose the renderer's existing heading index as ordered metadata with IDs,
  labels, levels, and source spans. Generate TOC markup from it for viewer/export.
- [x] Generate code-block wrappers, language labels, copy controls, line-number
  text, and raw/source presentation in Zig. JS binds delegated events and measures
  gutter/scroll geometry; it does not reconstruct document structure.
- [x] Combine syntax spans and search ranges in Zig before emitting source HTML.
  Remove the JS text-node overlap scan in `decorateSearchMatches`. Preserve
  escaping, match indexes, cross-token matches, and zero-width-match behavior.
- [x] Preserve behavior for raw-HTML headings/code blocks, which may exist only
  after browser parsing. Supply a batched sanitized DOM snapshot to Zig when
  necessary rather than dropping these entries from the TOC or controls.
- [x] Use stable IDs and targeted updates for status/selection changes. Never
  replace the textarea or rebuild a focused control on every view-state change.

Exit: existing HTML/TOC/copy/search behavior passes browser tests, including raw
HTML and math headings; source decorations no longer need JS interval algorithms.

### Phase 5 — Shared standalone HTML generation

- [x] Extract `tools/render_html.zig` document assembly into `src/standalone.zig`;
  replace `extension/js/standalone.js`'s builder with the same native/Wasm module.
- [x] Share TOC generation, option validation, title escaping, styles, code controls,
  font embedding, and download naming. Pass loaded CSS/font bytes as needed rather
  than automatically embedding another font copy into the interactive Wasm binary.
- [x] Preserve the current distinction: native exports escape raw HTML and filter
  URLs; browser exports use browser-sanitized markup with resolved relative URLs.
  Share assembly without silently changing either input policy.
- [x] Consolidate duplicated exported-page JS into one embedded runtime asset.
  Keep DOM events, clipboard, media queries, and measured scrolling there. If
  exported pages later need substantive application rules, reuse a small embedded
  Zig/Wasm core rather than reimplementing them in this runtime.
- [x] Keep one-file offline output. Do not embed the full parser/highlighting Wasm
  solely to operate a theme or TOC toggle. Record these small standalone runtime
  decisions as explicit exceptions in the ownership inventory.

Exit: native/browser exports share assembly and pass offline export tests; intended
policy differences remain covered, and assets/runtime are included exactly once.

### Phase 6 — HTML and math validation policy in Zig

- [x] Move allowed names/namespaces, attribute/style grammars, MathML checks, math
  composite shape rules, and allowed URL-scheme decisions into `html_policy.zig`.
- [x] JS parses in an inert template, resolves URLs with the browser URL API, and
  sends a bounded node/attribute/text snapshot to Zig in batches. Zig returns a
  removal/attribute-normalization plan; JS applies it before DOM insertion.
- [x] Define snapshot IDs/lifetime, traversal limits, oversized-tree handling, and
  fail-closed errors. Do not expose an unvalidated fragment if Wasm fails.
- [x] Preserve raw HTML support and existing namespace/MathML/style restrictions.
  Validate the actual browser-parsed tree; do not substitute string filtering for
  DOM parsing or remove the browser insertion boundary.
- [x] During transition, compare old and new policy outcomes against fixtures;
  investigate differences before switching callers. Remove old handwritten policy
  only after browser validation succeeds. If snapshot cost is excessive, evaluate
  Zig-generated policy tables while documenting the residual JS traversal logic.

Exit: hostile-markup, namespace, URL, and visual-math tests pass with the new policy;
large-tree measurements meet the agreed budget and failure paths remain closed.

### Phase 7 — Final adapter reduction and release qualification

- [x] Consolidate repeated storage, notifications, clipboard, download, focus, and
  view-update mechanisms into small browser helpers.
- [x] Remove superseded JS algorithms and transitional ABI paths after all callers
  migrate. Keep no parallel handwritten source of defaults, keymaps, or policies.
- [x] Audit every remaining JS decision. Move portable rules to Zig and document
  retained browser mechanics, native-input delegation, generated bootstrap data,
  and standalone runtime exceptions with concrete reasons.
- [x] Repeat baseline measurements, review Wasm/package size changes, and update
  architecture and release documentation to describe actual ownership.

Exit: existing user journeys pass; each remaining JS module has a narrow browser
role; core behavior can be exercised through native Zig tests without DOM mocks.

## Verification and delivery

Implement one responsibility at a time, migrating its callers before removing the
old implementation. Each slice must build and preserve behavior independently.
Use the repository-selected compiler through `./build.sh`; do not upgrade Zig as
part of this migration. Start with focused tests and run broader gates when the
ABI, rendering, packaging, or browser policy changes.

Existing verification entry points:

```sh
./build.sh test
./build.sh check-wasm-size
node --test tests/wasm.test.mjs tests/editor.test.cjs
node --test tests/settings.test.cjs tests/source-languages.test.cjs
node --test tests/standalone.test.cjs tests/mathml-policy.test.cjs tests/html-math-policy.test.cjs
node --test tests/branding.test.cjs
./build.sh chromium-source-e2e
./build.sh chromium-editor-e2e
./build.sh chromium-math-e2e
./build.sh package-extension
```

Add native tests for each extracted rule and bridge tests for ABI validation,
memory growth, repeated output release, stale events, and malformed messages.
Adapt tests that currently assert JS source strings to exercise behavior or
generated-contract parity. Use `node --check` on changed adapter files. Extend
browser coverage for popup settings/recent files and service-worker restart;
retain manual keyboard-layout, IME, and assistive-technology checks where browser
automation cannot establish real input behavior.

Review intentional release-small size changes before running
`./build.sh update-wasm-size-baseline`; do not blindly update a failing baseline.
Use pinned-dependency builds for release evidence. Sibling-repository development
builds are supplementary and must follow existing dependency pinning rules.

For implementation commits, follow `AGENTS.md`: read the package version, select
the applicable patch/minor increment while retaining the major component, run the
version setter, and include its updated files. Write the full commit message to a
temporary file, commit with `git commit -F`, and remove that file using plain `rm`
after success. This planning document alone does not change the package version.

## Completion criteria

- Existing functionality is preserved across Markdown/source viewers, editor,
  popup, background service, native CLI, and standalone output.
- Zig owns deterministic application policies, state transitions, command
  decisions, document operations, and generated document presentation.
- Native and Wasm entry points share those implementations; remaining generated
  JavaScript data has a single Zig source and reproducible build verification.
- Browser adapters own browser objects and effects with explicit state/result
  contracts, rather than duplicating application rules.
- Input, accessibility, DOM validation, and asynchronous save/refresh correctness
  are verified; agreed latency/memory budgets and reviewed artifact sizes hold.
- Every remaining handwritten JS algorithm has a documented browser-specific or
  standalone-runtime justification. No reduction target is satisfied by merely
  embedding JavaScript source inside Zig.
