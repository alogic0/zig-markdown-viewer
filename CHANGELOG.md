# Changelog

All notable changes to Zig Markdown Viewer are documented here. Releases use
[Semantic Versioning](https://semver.org/).

## [Unreleased]

- The viewer now uses Mermaid engine 0.14.0. Existing diagrams retain their
  automatic layout, theme colors and source fallback.
- Browser checks and the website preview now build with the viewer's Zig
  0.17.1 compiler.
- The optimized build shares its section reader with `zig-wasm-tools` and
  rejects malformed Wasm section lengths and invalid custom section names.
- Zig applications can import the native `renderer` module to turn Markdown
  or source code into HTML fragments. The browser entry points and editor
  state stay in the Wasm build.

- The site build uses compiled Zig templates for examples and gives each
  set of scripts, fonts, styles and Wasm modules its own versioned directory.
- The playground loads less JavaScript and a smaller application module.
  Each example keeps its own draft until you reload the page.
- Zig now formats Word downloads and editor shortcut labels. The native
  renderer, extension and playground share the offline HTML builder.
- Try the [live Markdown editor](https://alogic0.github.io/zig-markdown-viewer/)
  without installing the extension. Edit examples with math, Mermaid and code,
  then download the result as Markdown, Word or standalone HTML.
- The website, privacy policy, license and exported website examples open in
  the viewer's dark theme.
- Browser checks, JavaScript unit tests and the Wasm benchmark now use
  [zig-cdp](https://github.com/alogic0/zig-cdp) and Chromium.

## [0.44.2] - 2026-12-14

Choose **Try a sample** to explore a note with math, a Mermaid diagram and
highlighted code. **Open Markdown file** opens your own document in the
editor with live preview. Both work offline without automatic file access.

### Highlights for readers upgrading from 0.21.13

- **Choose where Markdown opens.** On a raw web document, select **View once**
  or **Always on this site**. New installations start without automatic
  website access. Chrome can retain previous grants on upgrade. Review them
  under **Web access**, or turn off **All websites** to remove them all.
- **Control recent history.** Turn off **Remember recent files** in Settings
  to clear the list and stop recording visits. New web addresses with queries
  or fragments stay out of the list.
- **Share a document.** Use **Download or print** to save standalone HTML,
  plain text or an editable Word file. HTML keeps math and diagrams rendered.
  Word keeps their source editable and turns images into links.
- **Navigate and edit.** Search headings and recent documents, customize
  keyboard shortcuts, edit multiple selections and run formatting commands.
- **Read technical notes.** View GitHub alerts, collapsible frontmatter and
  Mermaid class, state and entity-relationship diagrams.

[Chrome Web Store](https://chromewebstore.google.com/detail/zig-markdown-viewer/iailjfihfppidhdaclkhgjihgnkafkdd) · [Privacy policy](https://github.com/alogic0/zig-markdown-viewer/blob/main/PRIVACY.md) · [Report an issue](https://github.com/alogic0/zig-markdown-viewer/issues)

<details>
<summary>All changes since the previous GitHub release (0.7.7)</summary>

### Added

- Turn off **Remember recent files** to clear and stop saving local history. New web addresses with queries or fragments are excluded from Recent files.

- Open a file with the native picker or try the bundled interactive sample from the welcome page and popup without granting automatic file access. Show the HTML editing action only for eligible tabs.

- View web Markdown once from the popup, allow one site or opt into automatic viewing on all sites. New installs start with local files only. Review or remove website grants under **Web access**.

- Move or extend source selections by grapheme, word, logical line, page and document. Jump between Markdown headings and use the command palette for navigation.

- Select the next or all matching occurrences in either source editor and edit them together.

- Format Markdown selections with bold, italic, inline code and links. Apply lists, quotes, fences or heading levels from the command palette.

- Insert, move, duplicate, delete, indent and outdent lines in either source editor.

- Undo consecutive typing or same-direction deletions in the editor as a single step.

- Download an editable Word document from rendered or raw Markdown. The export
  preserves heading styles, emphasis, lists, tables, links and code indentation.
  Math and Mermaid diagrams appear as editable source.

- Render Mermaid entity-relationship diagrams with entity attributes and keys,
  labeled relationships, and crow’s-foot cardinalities at both ends of each relationship.

- Search and run editor commands from **Commands** or **Ctrl/Cmd+Shift+P**.
  **Keyboard shortcuts** shows each binding and its context. Record, remove or
  restore bindings there. Changes persist in the Chrome profile and update open editors.

- Render flat Mermaid `stateDiagram-v2` diagrams with labeled transitions,
  self-loops, and distinct start and end markers in the viewer, editor, and HTML exports.

- Download a Markdown document as UTF-8 plain text from the rendered or raw
  view. The export preserves list numbering, code indentation, link targets,
  table rows, and the source of math and Mermaid diagrams.

- Jump to a line in the current Markdown or HTML editor buffer with **Go to line**
  or **Ctrl/Cmd+G**. When Find is open, the shortcut selects the next match.

- Open recent documents from the Markdown viewer or editor with **Alt+Shift+R**
  or the toolbar. Search filenames and paths in a separate extension tab while
  keeping the original document and any unsaved changes in place.

- Add the cookbook's A− and A+ reading controls to Markdown, source files,
  and standalone HTML. The extension remembers the size across documents.

- Render Mermaid `classDiagram` fences with attributes, methods, inheritance,
  and labeled associations in the viewer, editor preview, and standalone HTML.

- Search document headings with **Go to heading** or **Alt+Shift+H** in the
  viewer and Markdown editor, including headings outside the sidebar's first three levels.

- Render the five GitHub alert types with visible labels and formatted bodies
  in the viewer, editor preview, and exported documents.

- Display leading YAML and TOML frontmatter in a collapsible metadata section
  in the viewer, editor preview, and standalone HTML. Keep it out of the table of contents.

- Show local-file access instructions on first install and in the popup while
  access is disabled, with a button to open the extension's own settings.

- Qualify Mermaid flowcharts and sequence diagrams through browser sanitization,
  with document-local marker IDs, accessible source metadata, themed scrolling
  and literal fallback for unsupported, malformed or over-limit input.

- A JavaScript on/off button in the HTML preview header. Scripts start disabled
  for each document, run in an isolated sandbox when enabled, and stop when disabled.

- Edit local `.html` and `.htm` files from the browser context menu or extension
  popup, with Zig source highlighting, a sandboxed HTML preview with scripts
  disabled, and HTML-aware open/save pickers.

- A small Zig application Wasm core for shared settings, file/recent policies,
  command resolution, view state, request tokens and browser effect decisions.
- Zig-owned editor undo/redo, saved-content tracking, mixed-line-ending preservation,
  native edit deltas and indexed Unicode offsets, including dense long-line searches.
- Shared Zig TOC/code-control/standalone assembly and batched browser-parsed HTML,
  MathML and visual-math validation with fail-closed limits.

- An experimental Markdown editor with local open/save, live sanitized preview,
  and guarded return to the originating viewer tab.
- Zig/Wasm Markdown source highlighting behind the editor's accessible textarea.
- A stateful Zig/Wasm editor engine for Unicode-safe cursor, word, line,
  document, and Markdown-heading navigation; JavaScript now only adapts that
  engine to the native browser textarea and file APIs.
- Custom `Ctrl/Command+F` editor search with case-sensitive, Unicode whole-word,
  and regular-expression modes, highlighted results, counts, diagnostics, and
  wrapping next/previous navigation backed by the shared MIT-licensed Zig
  regex parser and NFA/VM engine.
- A responsive editor line-number gutter that remains aligned while the source
  scrolls and expands for documents with larger line counts.
- A toolbar control that hides the editor preview to give the source pane the
  full workspace and restores the synchronized split preview on a second click.
- Zig/Wasm-backed search substitution with active-match and replace-all modes,
  literal Unicode replacements, numbered regex capture references (`$0`, `$1`,
  `$2`, …), live result updates, and a `Ctrl/Command+H` shortcut.

### Changed

- Group HTML, plain-text and Word exports with **Print…** under one **Download or print** button. The reading toolbar places **A+** above **A−**.

- Build the viewer with Zig 0.17.1. Update editor search to zig-regex 0.2.4,
  Mermaid rendering to 0.12.0, and syntax highlighting to zig-native-syntax
  0.2.3 with bundled Ziggy and Scripty parsers and zig-html-tokenizer 0.2.0 for
  HTML, XML, CSS and SuperHTML templates. Viewer builds no longer fetch Scripty
  or Tracy. Editor regex searches now accept literal punctuation in character
  classes such as `[.+]`.

- Share the package-version synchronization engine while retaining viewer-specific
  metadata locations; preserve original file permissions on updates and rollback.

- Consume the independent `zig-regex` package for editor search, removing the
  private regex subtree. Add `test-editor` for focused native integration checks.
- Replace the checked-in regex and Mermaid archives with GitHub commit pins and
  Zig package hashes in `build.zig.zon`. The original integration established
  a 971,746-byte renderer baseline.

### Fixed

- Preserve literal backticks when toggling Markdown code and fences. Editing a link finds its destination even after an unmatched bracket on the same line.

- Keep the selected command and its wrapped shortcut visible in short editor windows.

- In native standalone HTML, keep a metadata disclosure separate from the
  copy controls of code blocks later in the document.

- Improve Chromium print pagination for code blocks and table rows in the
  viewer and standalone HTML, including long code samples and wide content.

- Let the browser render HTML responses at Markdown URLs, including redirects
  and error pages. Viewer styles and recent history apply only to accepted documents.

- Pin Mermaid engine 0.9.1 after browser geometry checks caught horizontal
  edge labels obscured by node boxes; reserve measured label width in the
  shared layout and verify the rendered labels clear the nodes.

- Reject separate SVG roots that reuse a diagram marker namespace, including
  forged raw markup; cover external resources, active content and missing/local
  marker ownership through the production browser sanitizer.
- Keep repeated large diagram renders from growing Wasm memory across the
  pinned compiler allocator's 32 KiB resize boundary. The renderer workaround
  adds 76 bytes and is covered by a repeated 72-node workload.
- Document the supported Mermaid subset and make wide diagrams scrollable with
  the shared light/dark/forced-colors presentation and visible scrollbars.

- Honor inline regex case modes when editor search starts in case-sensitive mode.

- Keep the source folder below the filename after saving and show Saved/Unsaved
  beside the filename instead of replacing the folder with save status.

- Highlight JavaScript inside HTML `<script>` blocks, including HTML editor
  source, fenced HTML examples, and HTML blocks within Markdown source.

- Remove persisted redirects from older extension versions on startup and
  settings changes, so ordinary HTML/HTM navigation stays in Chrome after upgrades.

- Show only Save as until the editor has a writable file handle, and display the
  local document directory instead of the initial save-permission message.

- Kept supported local source files at their original `file:` address while
  highlighting them in place, and left local HTML/HTM documents to Chromium.
- Made ordinary editor Save open Chromium's save picker with the original local
  filename suggested, reject a different or externally changed file, and
  reserve Save As for an explicitly new destination.
- Kept the editor caret, syntax-highlight layer, and line-number gutter on the
  same integer-pixel line grid so the caret does not drift between source lines.
- Kept the source editor at full workspace height when search or Preview is
  hidden instead of allowing the footer grid row to collapse the editing area.
- Honored greedy regex quantifiers when a higher-priority match path can keep
  consuming, while preserving lazy-quantifier and leftmost-match priority.
- Collapsed replacement controls by default for `Ctrl/Command+F` and added a
  highlighted toggle that expands or hides them; `Ctrl/Command+H` still opens
  search with replacement controls expanded.
- Synchronized source and preview scrolling proportionally in both directions,
  including exact bottom-to-bottom alignment for documents of unequal height.
- Constrained the desktop editor grid to the viewport so both panes are real
  scroll containers and the final rendered block remains reachable.
- Kept only the source pane's center-divider scrollbar visible while retaining
  wheel, touch, and synchronized scrolling from the preview pane.
- Made the current editor search match a brighter yellow so it stands apart
  from the other highlighted results.
- Rendered search-result text in a fixed dark color for contrast against both
  yellow highlight strengths.
- Kept the active editor search result inside the visible source viewport when
  next/previous navigation moves vertically or across long lines.
- Avoided constructing an invalid JavaScript memory view when an editor or
  replacement operation sends an empty buffer to Wasm.
- Release verification reuses the checked-in extension icons instead of
  regenerating the formula logo during every release.

### Removed

- The experimental Insert/Navigate mode switch and modal-navigation shortcuts;
  the source textarea now remains in standard editable mode.

</details>

## [0.7.7] - 2026-09-01

### Added

- A configurable source-file viewer that intercepts supported top-level local
  files and renders them through the existing Zig/Wasm syntax backends with
  theme, wrap, copy, download, auto-refresh, and recent-file controls.
- A Chromium local-file integration gate for source interception and native
  syntax highlighting.
- A Zig `version` command that reads `build.zig.zon`, reports every tracked
  file that differs, and updates every viewer-version location with atomic file
  replacement after validating a canonical semantic version.
- A Chromium end-to-end visual-math gate covering the release-small Wasm
  renderer, production sanitizer, packaged font, browser geometry, hostile
  markup removal, and standalone-export font embedding.
- Atomic document-local `markdown-viewer` settings fences with fixed `center`
  or `start` block-math alignment.
- `./build.sh dev` for temporary parser, typesetter, and syntax sibling
  overrides and `./build.sh pin-deps` for validated exact GitHub revision
  updates across all three packages.
- Centered multi-row formulas through the bounded AMS `gathered` environment.
- First-, middle-, and last-aligned display rows through bounded AMS `multline`.
- Two-column equation alignment through bounded AMS `split` rows.
- Explicit bounded alignment-pair groups through the AMS `alignedat` environment.
- Generic bounded AMS arrays with validated left, center, and right columns.
- Bounded interior array separators with a strict solid/none column-line
  browser policy.
- Acute, grave, check, breve, ring, and stretchable over-arrow accents.
- Triple- and quadruple-dot accents plus stretchable left and right harpoons.
- Ten scoped math size commands with an exact fixed-value browser allowlist.
- Scoped math colors with twelve compiled names and no arbitrary CSS input.
- Portable document-local math macros through restricted, atomic
  `math-macros` declaration fences.
- Math matrices, fenced matrix variants, cases, and aligned equations through
  the bounded `zig-math-typesetter` AMS profile.
- Caller-provided, bounded math macros can be configured per native renderer
  operation and are compiled once for all expressions in the document.
- Scoped roman, bold, italic, sans-serif, monospace, double-struck, and script
  mathematical alphabets.
- Bold and italic Greek alphabets, styled fractions, binomial coefficients,
  angle/floor/ceiling/double-vertical fences, custom operator names, wide
  accents, and explicit math styles.
- Logic, relation, large-operator, arrow, binary-operator, constant, and dot
  commands; `\pmod`, stretchable braces, bounded multi-line `\substack`
  limits, compact AMS `smallmatrix`, and scoped `\mathfrak`.
- Explicit `\limits` and `\nolimits` placement overrides for large and named
  operators.
- Custom display-limit operators through `\operatorname*{name}` and grouped
  expression operators through `\mathop{body}`.

### Changed

- Updated `zig-native-syntax` to the revision aligned with
  `zig-markdown-parser` 0.2.0.
- Visual HTML emits ordinary math glyphs as readable Unicode while retaining
  private-use font mappings only for exact stretchy variants and assembly
  pieces that do not have distinct Unicode characters.
- Pinned `zig-math-typesetter` at `15e9d9b` after the bounded `split` slice.
- Extended the inert MathML policy with only the fixed alignment, column-line,
  accent, size, and color attribute values emitted by the typesetter.
- Updated `zig-math-typesetter` to 0.4.0 and replaced the viewer-local macro
  declaration scanner with its allocator-owned public API.
- Updated `zig-math-typesetter` to 0.3.0 for the optional bounded AMS table
  profile.
- Extended the inert MathML policy with table elements and fixed aligned-cell
  values required by the AMS profile.
- Extended the inert MathML policy with only the fixed
  `mathvariant="normal"` value on `mi` required by roman identifiers.
- Extended the inert MathML policy with `mstyle` and only the fixed fraction,
  accent, stretching, display-style, and script-level values emitted by the
  typesetter.
- Updated `zig-math-typesetter` to 0.2.0 for Greek accents, named operators,
  `\relax`, and generic token-macro expansion.
- Replaced the extension and popup mark with the `M^{\,z}` formula and added a
  reproducible SVG generator backed by `zig-math-typesetter` with configurable
  foreground and background colors. The logo update step also regenerates every
  checked-in Chrome icon size for the normal build to install.

### Fixed

- Chromium integration cleanup now retries while browser profile entries
  disappear concurrently after the browser exits.
- Chromium visual-math integration now waits on a bounded real-time DevTools
  completion marker instead of relying on Chromium's virtual-time DOM dump,
  exposes asynchronous test phases, and reports browser-process, timeout, and
  assertion failures as workflow annotations.
- Chromium integration scripts use portable POSIX tools instead of assuming
  that `rg` is installed on GitHub's hosted Ubuntu runner.
- Visual HTML identifiers now use the same default mathematical italics as
  MathML, and the shared display wrapper owns block spacing so both backends
  occupy comparable document flow.
- Visual HTML inline formulae now use the layout tree's recorded depth for their
  surrounding text baseline, and AMS display rows retain enough height and
  depth to keep operator limits clear of adjacent rows.
- AMS aligned environments retain display-style limit semantics in both MathML
  and visual HTML, including underneath limits for `\operatorname*` and
  `\mathop` unless `\nolimits` explicitly requests a side script.
- Visual HTML math now applies the typesetter's exact glyph scale and explicit
  box positions, preventing scripts, fractions, roots, limits, and table rows
  from collapsing or overlapping in Chromium.
- Document-local `start` alignment now places shrink-wrapped MathML and visual
  HTML display blocks at the document's start edge, and preserves the
  renderer's left/right alignment inside MathML table columns instead of
  retaining browser-centered layout.
- Aligned, aligned-at, and split formulas whose rows all start with `&` no
  longer reserve an empty leading column or indent their visible content.
- Manifest-injected math styles now load `ZigMathSTIX` from the extension
  origin instead of resolving the font path beside the viewed Markdown file.

### Removed

- Extension-level math macro settings and their stored definitions; portable
  `math-macros` fences are now the browser integration.

## [0.2.0] - 2026-08-30

### Added

- Local inline and fenced display math rendering through `zig-math-typesetter`
  and an allowlisted MathML Core subset, with escaped literal fallback.

### Security

- MathML is accepted at the browser boundary only when its namespace,
  elements, attributes, and fixed spacing widths match the typesetter's inert
  output contract.

## [0.1.0] - 2026-08-29

### Added

- Local-first rendering for Markdown, Markdown Extra-style tables, task lists,
  footnotes, strikethrough, autolinks, and smart punctuation.
- Source-preserving syntax highlighting for 95 quality-reviewed language
  backends through `zig-native-syntax`.
- Responsive table of contents with active-heading tracking, raw/rendered
  switching, light/dark/system themes, code copying, printing, and scroll-to-top.
- Standalone HTML export with embedded CSS and JavaScript.
- Native `zig-md-render` command for rendering Markdown without WebAssembly.
- Local preferences, recent-document navigation, and optional auto-refresh.
- Deterministic, validated Chrome extension release archives.

### Security

- Raw HTML is escaped by the Zig renderer and rendered output is sanitized
  before insertion into the document.
- Unsafe link and image schemes are removed.
- The extension contains no remotely executed code, telemetry, advertising, or
  runtime dependency on a developer-operated service.
- Release Wasm removes compiler name and DWARF metadata, preventing local
  checkout paths from entering published artifacts.

[Unreleased]: https://github.com/alogic0/zig-markdown-viewer/compare/v0.44.2...HEAD
[0.44.2]: https://github.com/alogic0/zig-markdown-viewer/compare/v0.7.7...v0.44.2
[0.7.7]: https://github.com/alogic0/zig-markdown-viewer/compare/v0.2.0...v0.7.7
[0.2.0]: https://github.com/alogic0/zig-markdown-viewer/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/alogic0/zig-markdown-viewer/releases/tag/v0.1.0
