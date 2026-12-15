# Zig Markdown Viewer

Read and edit Markdown in Chrome. Preview math, Mermaid diagrams and highlighted
code as you write. Share a standalone HTML page or an editable Word document.

**[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/zig-markdown-viewer/iailjfihfppidhdaclkhgjihgnkafkdd)** · [Try the live editor](https://alogic0.github.io/zig-markdown-viewer/?utm_source=github) · [Privacy](PRIVACY.md) · [Build from source](#build-and-load)

This page describes the development version. The store version may have fewer
features while an update is pending.

[![Zig Markdown Viewer showing a temperature equation, a Mermaid flowchart, highlighted Zig code, and a table of contents](docs/images/viewer-desktop.png)](docs/images/viewer-desktop.png)

[Narrow window](docs/images/viewer-phone.png) · [12-second demo](docs/images/reader-demo.mp4) · [Example Markdown](docs/examples/moving-average.md)

## Open your first document

- Choose **Try a sample** in the popup to explore a note with an equation, a
  diagram and code. Choose **Open Markdown file** for a live preview of your own
  file. Both work offline without enabling automatic file access.
- To read files you drag into Chrome or open directly, choose **Open extension
  settings** and enable **Allow access to file URLs**. Open or reload a local
  `.md`, `.markdown`, `.mkd` or `.mdx` file.
- On a raw Markdown link, click the extension and choose **View once** or
  **Always on this site**. A site covers one scheme and hostname across ports.
  Regular HTML pages keep their original view.

New installations start with automatic website access off. Chrome can keep
previous grants on upgrade. In **Web access**, remove a site or turn off
**All websites** to remove all web grants. Reload open pages after revoking
access. In **Settings**, turn off **Remember recent files** to clear the list
and stop saving new visits.

## Rendering and performance

In Chrome 158 on a Ryzen 7 7840HS, version 0.45.5 rendered a 5 MB prose
fixture in **164 ms**. Including validation, the median was **236 ms**
before layout and paint. Both measurements use five runs.
[Benchmark methodology and results](docs/RENDERING_BENCHMARK.md)

The renderer uses revision-pinned `zig-markdown-parser`,
`zig-math-typesetter`, and `zig-native-syntax` packages. Markdown parsing,
TeX-like math typesetting, and all source highlighting run in the same
WebAssembly module without a JavaScript rendering library or runtime network
dependency.

A separate small `app.wasm` owns settings, file/recent policies, commands, viewer
state, presentation, standalone assembly and HTML/math validation. The renderer
also owns editor source, undo/redo, saved content and indexed search. JavaScript
adapts browser input, DOM/layout and Chrome APIs. See the
[completed Zig migration report](docs/ZIG_MIGRATION_RESULTS.md) for ownership,
benchmarks and verification limits.

## Build and load

For the browser demo, see [Building and testing the website](docs/WEBSITE.md).

Use Zig 0.17.1. The build fetches Mermaid and regex from the GitHub commits
pinned in `build.zig.zon` and verifies their Zig package hashes.
`zig-regex` supplies the public regex package used by editor search; see
[shared regex adoption](docs/SHARED_REGEX.md) for the contract and checks.
See [Mermaid adoption](docs/MERMAID_ADOPTION.md) for diagram ownership and limits.
The optimized build uses the pinned `zig-wasm-tools` section reader on the
host. The Viewer removes the `name` and `.debug_*` custom sections and copies
every other section unchanged.

```sh
./build.sh --release=small
```

Then open `chrome://extensions`, enable Developer mode, choose **Load
unpacked**, and select `zig-out/extension`.

Build the deterministic Chrome Web Store/GitHub release archive with:

```sh
./build.sh package-extension
```

The validated package is written to
`zig-out/dist/zig-markdown-viewer-0.46.4.zip` with `manifest.json` at the ZIP
root.

Read the package version or update every viewer-version location with:

```sh
./build.sh version
./build.sh version set 0.3.2
```

`./build.sh version get` is the explicit form of the default read command. The
setter accepts a canonical numeric `MAJOR.MINOR.PATCH` compatible with the Zig
package and Chrome manifest. The reader treats `build.zig.zon` as authoritative
and reports one short error for every tracked file whose version differs.
The engine comes from the independent `zig-package-version` snapshot in
[tools/vendor](tools/vendor/README.md); this project retains the exact file list
and bump policy. `./build.sh test-package-version` checks its source digests and
configured fields; add `-Dnative-test-optimize=ReleaseSafe` for native Safe checks.

All scripts and fonts ship with the viewer. Zig package dependencies used
by optional highlighting backends are pinned by `zig-native-syntax`.

Run the focused native editor checks without building the renderer:

```sh
./build.sh test-editor
./build.sh test-editor -Dnative-test-optimize=safe
```

Regenerate the SVG logo from the default `$M^{\,z}$` formula with:

```sh
./build.sh update-logo
```

Logo regeneration is an explicit branding operation and is not part of a
normal build, `package-extension`, or the release checklist. Those commands use
the checked-in files under `extension/icons` unchanged.

The generator renders through `zig-math-typesetter` and updates
`extension/icons`, rasterizing the four Chrome icon sizes with Chrome or
Chromium. A subsequent normal `./build.sh` copies those source assets into
`zig-out/extension/icons`. Set `CHROME_EXE` when the browser executable is not
on `PATH`. Formula and six-digit hex colors can be overridden with
`-Dlogo-formula`, `-Dlogo-background`, and `-Dlogo-foreground`.

```sh
./build.sh \
  -Dlogo-formula='$M^{\,z}$' \
  -Dlogo-background='#2563eb' \
  -Dlogo-foreground='#f8fafc' \
  update-logo
```

## Native standalone HTML tool

Render Markdown directly with the native Zig parser and syntax backends:

```sh
./build.sh render-html -- document.md -o document.html
```

The installed executable is also available as `zig-out/bin/zig-md-render` after
a normal build. If `-o` is omitted, the tool replaces a Markdown extension with
`.html`. The output embeds the viewer CSS and JavaScript, table of contents,
theme switch, and code-copy controls in one file. Raw HTML is escaped and unsafe
link and image URL schemes are removed.

Use `./build.sh render-html --help` for theme, wide-screen, wrapping, and
table-of-contents options. This native tool imports the same Zig rendering core
as the extension; it does not instantiate the WebAssembly renderer.

## Use the native renderer in a Zig project

With Zig 0.17.1, add the Viewer to your package dependencies. For sibling
checkouts, use `.markdown_viewer = .{ .path = "../zig-markdown-viewer" }`.
Import its `renderer` module from your build script.

```zig
const viewer = b.dependency("markdown_viewer", .{ .target = target, .optimize = optimize });
exe.root_module.addImport("renderer", viewer.module("renderer"));
```

Call the module to render an HTML fragment. The native API shares Markdown,
highlighting, math and diagram rendering with the extension. It leaves the
surrounding page, styles and output files to the caller.

```zig
const renderer = @import("renderer");
const html = try renderer.renderAllocOptions(allocator, source, .{
    .escape_raw_html = true,
    .safe_urls = true,
});
defer allocator.free(html);
```

Both options default to false in `renderAlloc`. Enable them to escape raw
HTML and filter unsafe links and image URLs. To collect an ordered JSON array
of headings, also pass a writer as `.heading_metadata`. The writer and any
`.math_macros` remain yours. Use `renderSourceAlloc(allocator, language, source)`
for a highlighted source fragment. All three functions return owned slices.
`renderer.version` identifies the Viewer release used to build your program.

Run `./build.sh test-renderer` in the Viewer checkout for focused examples.

## Included behavior

- Common Markdown plus tables, task lists, footnotes, strikethrough,
  autolinks, smart punctuation, and highlighted fenced code
- GitHub alerts for notes, tips, important information, warnings, and cautions.
  Start a top-level blockquote with a marker such as `> [!TIP]` on its own line.
- YAML (`---`) and TOML (`+++`) frontmatter in a collapsed **Document metadata**
  section. A header starts on the first line, contains a recognizable key,
  and ends with a matching delimiter on its own line. Expanding it shows the
  original metadata. Body headings retain their original source positions.
- inline `$...$` math and display math in `math`, `tex`, or `latex` fences,
  rendered locally as inert MathML Core by default or as optional fixed-vocabulary
  visual HTML/CSS paired with MathML accessibility, with literal-source fallback;
  the AMS profile supports bounded `array` columns and vertical separators,
  matrices, compact matrices,
  cases, `aligned`, `alignedat`, `split`, `gathered`, and `multline` equations,
  while
  `\mathrm`, `\mathbf`, `\mathit`, `\mathsf`, `\mathtt`, `\mathbb`,
  `\mathcal`, and `\mathfrak` provide scoped mathematical alphabets; styled
  fractions, binomials, extended fences, custom side- and display-limit
  operators through `\operatorname`, `\operatorname*`, and `\mathop`, narrow
  diacritic, wide-arrow, and harpoon accents, braces, multi-line limits,
  explicit limit placement, math styles, fixed scoped sizes, fixed named
  colors, and an expanded set of symbols and operators are also supported
- bounded custom math macros declared in `math-macros` fences, validated once
  per document without enabling mutable definitions inside math expressions
- document-local math backend and block-math alignment through an atomic
  `markdown-viewer` settings fence
- a curated set of quality-verified `zig-native-syntax` backends, with escaped
  plain-text fallback for experimental, unsupported, or unknown fence languages
- local and remote `.md`, `.markdown`, `.mkd`, and `.mdx` files served as
  Markdown or plain text. When one of these URLs serves an HTML page, the
  browser displays the original page with its own styles and scripts
- supported local non-HTML source-code files, enhanced without replacing the
  original `file:` URL (local `.sh` files open in an extension viewer page to
  prevent Chrome from downloading them); the source viewer provides theme, wrapping, copy,
  raw-download, auto-refresh, and recent-file controls while local HTML/HTM and
  remote source URLs remain under the browser or originating website's control
- safe handling of raw HTML before DOM insertion
- relative link and image resolution
- automatic heading anchors and responsive table of contents
- **Go to heading** in the viewer and Markdown editor. Press **Alt+Shift+H**
  or use the toolbar button, type part of a heading, and choose with the arrow
  keys and Enter. Escape returns to where you were. Choosing a heading in raw
  view shows it in the rendered document. In the editor, it moves the caret in
  the current source, including unsaved changes.
- light, dark, and system themes
- **A+** increases and **A−** decreases document text and code size in 2 px steps from 12 to 32 px.
  The Markdown and source toolbars share the popup's saved font size. Standalone
  HTML opens at the exported size and lets its reader adjust it.
- raw/rendered toggle, touch-accessible code-copy buttons, and scroll-to-top
- In rendered or raw view, open **Download or print** to save standalone HTML,
  plain text or a Word document, or choose **Print…** to print the current view
  or save it as a PDF. Code and tables can span printed pages.
- **Standalone HTML (.html)** includes the viewer styles and controls for
  contents, text size and theme.
- **Plain text (.txt)** saves a UTF-8 file.
  It preserves list nesting and numbering, code indentation, link destinations,
  and tab-separated table cells. Math and diagrams appear in their source form.
- **Word document (.docx)** saves an editable document. Headings, formatted
  text, lists, links, and tables become Word elements.
  Code keeps its indentation, TeX and Mermaid stay editable as source, and images
  become text links. Footnote links navigate within the exported file.
  [Example Markdown](tests/fixtures/editable-docx.md)
- **Open recent document** in the viewer or editor with the toolbar button or
  **Alt+Shift+R**. Search by filename or path. Use the arrow keys and Enter to
  open a result in the new tab, or Escape to return. The original tab keeps
  its place and any unsaved edits. The extension popup shares this history.
  To clear the list and stop recording new visits, turn off **Remember recent
  files** in Settings. New web addresses with queries or fragments are skipped.
- optional auto-refresh
- In either source editor, **Ctrl/Cmd+D** selects the word at the caret or adds
  the next matching occurrence. **Ctrl/Cmd+Shift+L** selects all matches. Type,
  delete, cut or paste across the selections in one undo step. Copy joins the
  selections with newlines. **Escape** keeps just the primary selection.
- In Markdown source, select text and use **Ctrl/Cmd+B** for bold,
  **Ctrl/Cmd+I** for italic, or **Ctrl/Cmd+K** for a link. The link command
  selects the destination for typing, including when editing an existing link.
  The command palette also offers inline code, lists, block quotes, fences
  and heading levels. Each formatting change is one undo step.
- **Commands** or **Ctrl/Cmd+Shift+P** opens the editor command palette.
  Search by name, category, or shortcut, then press Enter to run a command.
  Open **Keyboard shortcuts** in the editor footer or press **Ctrl/Cmd+Shift+/**
  to see each binding and its context. Select a command and choose **Edit** to
  record, remove or restore its shortcut. Changes apply to all open editor tabs
  and persist in this Chrome profile.
- In Markdown and HTML source, **Alt+Up/Down** moves the current or selected lines.
  **Alt+Shift+Up/Down** duplicates the selection or current line. **Ctrl/Cmd+Enter**
  inserts a line below, **Ctrl/Cmd+Shift+Enter** inserts above, and **Ctrl/Cmd+Shift+K**
  deletes the selected lines. **Tab** and **Shift+Tab** indent and outdent by two
  spaces. **F6** and **Shift+F6** remain available to move focus to browser controls.
- In editor source, left and right arrows move by displayed characters. Hold
  **Shift** to extend a selection. **Ctrl+Left/Right** (**Option** on macOS)
  moves by word. Up, Down and Page Up/Down use Chromium’s visual lines.
  **Ctrl/Cmd+Alt+Up/Down** jumps between parsed Markdown headings.
- **Go to line** in the Markdown and HTML editors. Press **Ctrl/Cmd+G** in the
  source and enter a line number, starting at 1. When Find is open, the same
  shortcut selects the next match.
- a Manifest V3 service worker and settings popup
- an experimental syntax-highlighted Markdown and HTML editor with local open/save,
  a collapsible live preview, line numbers, and customizable Unicode/regex
  search with expandable substitution and numbered capture-group references
  (`$0`, `$1`, `$2`, …; `$$` inserts a literal dollar sign)
- explicit editing of local `.html`/`.htm` files through **Edit with Zig Markdown
  Viewer** in the right-click menu or **Edit current HTML file** in the extension
  popup; HTML previews use a separate sandbox with scripts disabled by default
- a **JavaScript: off/on** button in the HTML preview header; enabling it runs
  scripts in the isolated preview, and opening another document resets it to off

Fenced `mermaid` blocks render locally as themed SVG in the viewer, editor
preview and standalone HTML. The engine supports five diagram types.

- `graph` and `flowchart` support wrapped labels, cycles, and self or parallel links.
- `sequenceDiagram` supports messages, notes and activations.
- `classDiagram` supports class declarations, attributes, methods, inheritance
  and labeled associations. A relationship such as `Document <|-- MarkdownDocument`
  can introduce both classes. Composition, cardinality and namespaces fall back
  to the original code block.
- `stateDiagram-v2` supports flat states, aliases, labeled transitions, cycles
  and self-loops. Use `[*] --> Ready` for an initial state and `Done --> [*]`
  for a final state. Composite states, parallel regions and notes display as source.
- `erDiagram` supports entities, attributes, primary/foreign/unique keys, and
  identifying or non-identifying relationships. For example,
  `CUSTOMER ||--o{ ORDER : places` draws one customer and zero or more orders
  with a solid relationship line and crow’s-foot notation.

The viewer also preserves the source of malformed, empty or over-limit diagrams.
Each diagram has a 32 KiB source limit, up to 128 nodes and 256 links or events,
and 2 MiB of scratch memory. [Mermaid support and verification](docs/MERMAID_ADOPTION.md)

### Math macros

Declare portable, document-wide math macros in a fenced block. Backtick and
tilde fences are equivalent, and valid declaration blocks are omitted from the
rendered document:

~~~markdown
```math-macros
\newcommand{\R}{R}
\newcommand{\f}[2]{#1f(#2)}
```

$\f{x}{y} \in \R$
~~~

Only the restricted `\newcommand{\name}[N]{replacement}` form is accepted.
Arbitrary `\def`, `\gdef`, and mutation commands remain unsupported. If any
declaration is malformed or invalid, the document-local table is rejected
atomically and its fences remain visible as code.

### Document settings

Display math is centered by default. A document can align every display formula
to the start of its text direction with one settings fence:

```markdown
~~~markdown-viewer
math-block-alignment = start
~~~
```

Select the optional visual HTML/CSS backend in the same document-local fence:

```markdown
~~~markdown-viewer
math-backend = html
math-block-alignment = start
~~~
```

`math-backend` accepts `mathml` (the default) or `html`.
`math-block-alignment` accepts `center` or `start`. Exactly one complete
settings fence is allowed. Unknown or duplicate keys, invalid values,
duplicate fences, and oversized settings leave the fences visible as ordinary
code and preserve the defaults. Inline math is unaffected by block alignment.

See [Highlighting quality](docs/HIGHLIGHTING_QUALITY.md) for the
supported-language registry, admission criteria, and parser/tokenizer policy.

The [privacy policy](PRIVACY.md) describes local document processing, stored
settings, recent-document metadata, and permission use. Release maintainers
should follow the [release checklist](docs/RELEASING.md) and use the canonical
[Chrome Web Store submission text](docs/CHROME_WEB_STORE.md).

## Verification

Run the native tests and the renderer size check with Zig 0.17.1.

```sh
./build.sh test
./build.sh test-editor -Dnative-test-optimize=safe
./build.sh check-wasm-size
```

Browser checks run on Linux with Chrome or Chromium and
[alogic0/zig-cdp](https://github.com/alogic0/zig-cdp). Set `CHROME_EXE`
if needed. The [website build, preview and tests](docs/WEBSITE.md) use
Zig and shell. The extension tests also use Python 3, and the print
check uses Poppler's `pdftotext`.

Run `./tools/build_cdp.sh` once per checkout and after a browser tool update.
It builds the pinned CLI, test driver and website runner under `zig-out/cdp/bin/`
with the same Zig 0.17.1 compiler as the viewer. Set `ZIG_EXE` to select a
compiler for both builds. `CDP_ZIG_EXE` still overrides the compiler path for
the browser tools only. The browser tools stay outside the extension package.

```sh
./tools/build_cdp.sh
./build.sh chromium-unit
./build.sh chromium-source-e2e
./build.sh chromium-editor-e2e
./build.sh chromium-math-e2e
./build.sh chromium-diagrams-e2e
./build.sh chromium-print-e2e
./tools/build_site.sh
./zig-out/cdp/bin/website
```

`chromium-unit` builds the Wasm modules, checks script syntax and discovers
every `tests/*.test.js` suite. To rerun a single suite after building, use
`python3 -B tests/browser/unit.py wasm.test.js`. These tests run in a
temporary Chrome profile with local fixtures.

The normal test step rebuilds the release-small renderer used by Chromium
and compares its exact byte size with
[`tools/renderer_wasm_size.txt`](tools/renderer_wasm_size.txt). The check prints
a signed difference and rejects unreviewed growth or shrinkage. Binary-size
checks prevent accidental growth; they do not prohibit justified growth.
Intentional changes are accepted after reviewing `./build.sh wasm-size-report`
and running `./build.sh update-wasm-size-baseline` to record the new size.

## Local dependency development

Use the sibling `zig-math-typesetter`, `zig-markdown-parser`, and
`zig-native-syntax` checkouts without changing the committed GitHub
dependencies. This is the default workflow for ongoing integration work:

```sh
./build.sh dev test
./build.sh dev chromium-math-e2e
```

`dev` accepts the same build step and options as the normal wrapper and adds
Zig package overrides for all three sibling checkouts. Its aggregate `test`
step skips the exact pinned-dependency Wasm size comparison because local
dependency revisions can legitimately differ; use `./build.sh dev
wasm-size-report` to inspect their size. The explicit `check-wasm-size` step and
normal `./build.sh test` retain the release baseline gate.

Only at the pre-push boundary for a viewer change that depends on sibling
revisions, push the changed repositories and refresh those three dependencies'
exact GitHub revision and package hash with:

```sh
./build.sh pin-deps
./build.sh test
```

`pin-deps` preflights `zig-markdown-parser`, `zig-math-typesetter`, and
`zig-native-syntax` before changing the viewer manifest. It refuses any dirty
worktree or HEAD commit that is not present on an `origin` branch or tag.

Chromium is the current browser target for visual-math development and
regression review. Firefox coverage is deferred and is not part of the current
development gate. The Chromium step loads the release-small Wasm renderer and
production content scripts, sanitizer policies, CSS, and WOFF2 asset; it also
checks rendered geometry and the standalone-export font embedding path. Set
`CHROME_EXE` if Chrome or Chromium is not discoverable on `PATH`.

The separate `chromium-source-e2e` step checks that local Zig files retain their
URL, HTML remains browser-rendered, and local `.sh` navigation opens highlighted
source instead of downloading. It also checks that disabling the extension or
source viewer removes the shell redirect.

The `chromium-editor-e2e` step loads the extension editor with a long Markdown
document and verifies scrolling, bottom visibility, the custom `Ctrl+F` search
UI, line-number alignment, Zig/Wasm regex matching, result highlighting,
navigation, literal and numbered-group substitution, and diagnostics.

The `chromium-diagrams-e2e` step checks actual Wasm rendering and SVG sanitization,
marker ownership, literal fallback, label geometry, themes, narrow scrolling and
standalone export. It writes screenshots and a measurement report to `zig-out`.

The `chromium-print-e2e` step prints the live viewer and its exported HTML to
PDF and checks page breaks and visible content. It requires Chromium and
Poppler's `pdftotext`. The PDFs are written under `zig-out/print/`.

## Provenance

The extension ships Mermaid's MIT license in `extension/licenses/zig-mermaid-viewer.txt`
and the regex engine's MIT license, provenance and Unicode notice in
`extension/licenses/zig-regex.txt`.

HTML, XML, CSS and SuperHTML template highlighting use `zig-html-tokenizer`.
The extension includes its MIT license and named character reference matcher
notice in `extension/licenses/zig-html-tokenizer.txt`.

Ziggy document and schema highlighting use the Ziggy 0.3.0 tokenizers and
schema parser bundled in `zig-native-syntax`. Their MIT license ships in
`extension/licenses/ziggy.txt`. Scripty files and embedded SuperHTML expressions
use the Scripty parser bundled in the same package. Its MIT license ships in
`extension/licenses/scripty.txt`.

The extension is an independent implementation inspired by the local [Markview](https://github.com/markview-app/markview)
extension's user experience. `zig-markdown-parser`, [Zine](https://zine-ssg.io), [SuperHTML](https://github.com/kristoff-it/superhtml), and
Markview retain their own licenses and copyrights. The visual math backend
packages a modified STIX Two Math font under the adjacent SIL Open Font License
in `extension/css/fonts/OFL.txt`.

Changes are recorded in [CHANGELOG.md](CHANGELOG.md). The project is licensed
under the [MIT License](LICENSE).

### Editor grapheme tables

The grapheme segmenter uses Unicode 16.0.0. To regenerate its compact property
table and check both movement directions against the official test data, set
`UCD_DIR` to the extracted Unicode Character Database directory and run

```sh
./build.sh generate-editor-graphemes -- "$UCD_DIR"
zig run --dep grapheme -Mroot=tools/check_grapheme_conformance.zig -Mgrapheme=src/editor_grapheme.zig -- "$UCD_DIR/auxiliary/GraphemeBreakTest.txt"
```

The extension ships the Unicode license in `licenses/unicode.txt`.
