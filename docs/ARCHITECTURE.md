# Architecture

```text
Chrome developer text file
        | Markdown                         | supported local source
        v                                  v
content script                  in-place source content script
        |                                  |
        +---- app.wasm: policy/state -------+---- chrome.storage.local
                         |                        (serialized recent writes)
        |                                  |
        +----------------+-----------------+
                         v
renderer.wasm ---- zig-markdown-parser
        |
        +-------- zig-math-typesetter ---- safe MathML or visual HTML + MathML
        |
        +-------- zig-native-syntax ---- optional native tokenizers/parsers
        |
        v
safe renderer output -> Markdown or source UI
```

Static content scripts match only local files. For a one-time web view,
the popup uses activeTab to check the document type and injects the packaged
viewer into that document. For automatic viewing, the worker derives dynamic
Markdown matches from Chrome's current HTTP and HTTPS grants and the manifest's
local Markdown paths. It updates the registration on startup and permission
changes. The worker can show a newly approved page even if Chrome dismisses
the popup during the permission prompt.

The welcome page and popup also open a bundled sample or a single file
selected with Chrome's native picker. The picker passes the handle by
structured clone to the service worker. The worker opens an editor tab and
hands the handle to it over a temporary BroadcastChannel. The sample and
picker bypass Recent files. The worker serializes visits and clears, checking
the stored history preference before writing. The Zig recent policy skips
new web addresses with a query or fragment.

The viewer can open a dedicated extension editor page for a Markdown document.
Local HTML/HTM pages offer explicit editing through a browser context menu and
the extension popup. Zig owns the menu URL patterns, local-file eligibility,
document language, preview resource policy, and picker types. Both entry points recheck the tab URL and
preserve its ID for returning from the editor. HTML mode shares the Zig text,
history, search and save engine and selects the HTML syntax backend. Its preview
uses a sandboxed iframe without same-origin access; scripts are off by default.
The preview header can enable JavaScript for the current document through a
manifest-declared sandbox page with its own CSP and no extension API access.
The editor sends one HTML document to that page after loading it. The sandbox
accepts only its parent's message, removes the receiver, and writes the preview
document. Every render replaces the frame, so disabling scripts also discards
running timers and handlers. Opening another document resets script permission.
Zig owns the toggle state, labels, sandbox flags and resource policy. Browser parsing
and serialization affect only the preview, never saved source. HTML preview
scrolling is independent, and relative local assets remain subject to Chromium's
file-origin restrictions. Opening HTML normally still leaves rendering to Chrome.
The editor keeps source changes in an accessible textarea mirrored over Zig/Wasm
Markdown source highlighting. HTML spans identified by the Markdown backend are
also passed to the HTML backend for tag, attribute, string, and comment colors;
their byte offsets are mapped back into the original source before escaping.
HTML script-tag captures also delimit JavaScript highlighting, including module
scripts and unfinished bodies. Explicit non-JavaScript script types stay plain.
This composition runs in Zig for editor source and fenced HTML examples.
The renderer WebAssembly module owns committed editor source, directed selection,
saved source/newline metadata, bounded history, a line/sparse UTF-16 index, Unicode
word classification, navigation and editing commands. Normal native input enters as
deltas; composition and unsupported input reconcile as one committed snapshot. It also compiles literal and regular-expression
searches,
applies Unicode case and whole-word options, returns bounded UTF-16 match
ranges, and substitutes literal UTF-8 replacement text through the Wasm ABI.
The regex parser, HIR, NFA, and VM come from the independent `zig-regex`
package through its public `regex` module. The package retains the original
MIT and Unicode data notices; this application owns search limits, match
iteration, UTF-16 projection and replacement syntax. JavaScript is the browser
adapter: it intercepts
`Ctrl/Command+F` and `Ctrl/Command+H`, presents accessible controls, inserts syntax/search markup composed in Zig,
synchronizes the native textarea's
selection, preserves IME behavior, renders the Markdown preview through the shared
sanitizer, keeps the presentation-only line-number gutter aligned with the
native textarea, and obtains a writable file handle only through an explicit
Chromium file picker. Initially the toolbar offers only **Save as** and shows
the local source directory. **Save** appears once a writable handle is available.
For a document opened from a `file:` URL, Ctrl/Command+S without a handle opens
Chromium's save picker with the original filename suggested and verifies the
selected file's name and unchanged contents before overwriting it. The picker
remembers its last directory because Chromium cannot derive a writable directory
handle from a `file:` URL. Remote and new documents require **Save As**.

The Zig command registry owns defaults, shortcut conflicts and context matching.
The renderer moves by Unicode 16 extended grapheme, word, logical line and
document. Markdown heading commands use parser spans, including Setext headings.
Shift keeps the selection anchor. Chromium handles wrapped-line and page movement
using textarea layout, including when invoked from the palette or a custom key.
The [editor roadmap](EDITOR_KEYBINDINGS_PLAN.md) describes the command model.

## Local project boundaries

- `zig-markdown-parser` owns Markdown syntax, source spans, and deterministic
  document rendering, including source-preserving inline and block math nodes.
- `zig-math-typesetter` parses the supported delimiter-free TeX-like subset,
  normalizes its semantic tree, and emits one complete inert MathML fragment
  by default. An explicit document-local backend can instead emit its bounded,
  fixed-vocabulary visual HTML paired with the same MathML for accessibility.
  Diagnostics produce escaped literal source instead of partial MathML. Native
  renderer integrations may pass caller-owned definitions through
  `RenderOptions.math_macros`; the renderer validates and compiles that table
  once per document. The viewer also collects restricted `math-macros` fenced
  declarations before rendering and treats a valid document-local table as
  authoritative for that document. It does not accept mutable definitions
  inside math expressions.
- The Markdown renderer accepts at most one atomic `markdown-viewer` settings
  fence. Its fixed keys select MathML or visual HTML output and center or start
  alignment for display math. Valid settings compile to enum choices and fixed
  HTML wrapper classes; invalid settings remain visible and cannot add CSS,
  HTML, or MathML attributes.
- `zig-native-syntax` supplies core and optional backends, quality metadata, aliases,
  and a configured registry of verified enabled backends. The viewer consumes that
  registry without maintaining a second allowlist. Its safe HTML renderer emits only
  escaped source and stable `syntax-*` span classes; experimental, unsupported, and
  unknown languages remain escaped plain text.
- Zine is the parser's upstream integration and behavior reference. Zine page
  metadata, directives, templates, and asset pipelines do not belong in a
  document-viewer extension.
- SuperHTML provides the HTML, XML, and CSS tokenizers selected by the optional
  native-syntax backends and is compiled into the same WebAssembly module.

The registry and promotion requirements are defined in
[Highlighting quality](HIGHLIGHTING_QUALITY.md).

## WebAssembly ABI

`extension/js/wasm.js` exposes document rendering to the reader and the
website. The editor also loads `editor-wasm.js` for selections, editing,
occurrences, history and search. Both adapters use the same renderer binary.
The popup loads only the application core.

The content script allocates UTF-8 source with `allocateSource` and calls
`renderMarkdownDocument`. Its output starts with three little-endian u32 values:
ABI version 1, HTML byte length and metadata byte length. UTF-8 HTML then ordered
heading JSON follow. Heading records contain ID, label, level and half-open source
byte spans. JavaScript decodes the result before `releaseSource`; output remains
owned by the renderer until the next output operation or `releaseOutput`. The older
`renderMarkdown` entry point remains compatible with existing scalar ABI consumers.

The viewer opens heading search from the rendered document, including heading
levels four through six and headings supplied as raw HTML. The Markdown editor
requests `editorHeadings` on demand. It parses the current source with the same
heading rules and maps each source position to the textarea's UTF-16 offset.
The picker therefore works while live preview is hidden.

The editor stores up to 10,000 directed occurrence selections in Zig. The textarea
shows the primary selection and the highlight layer paints the others. One edit
updates all selected ranges and records one history entry. Composition, search,
line operations and formatting resume at the primary selection.

Editor search returns one `editorSearchSnapshot`: six little-endian u32 fields
(version, count, active index, truncation flag, selection start, selection end),
then count UTF-16 start/end u32 pairs. `0xffffffff` means no active match. Source,
line-number and file-content outputs share the explicit renderer output lifetime.

`app.wasm` ABI version 2 accepts UTF-8 JSON through `appAllocate`/`appDispatch` and
returns UTF-8 JSON for operations 1–17 and 19, with explicit status/output length and
`appRelease` ownership. JSON inputs are bounded to 8 MiB. Operations 1–7 cover settings, file registry, redirect,
recent policy, commands, view transitions and request lifecycle; 8–10 presentation/
standalone/naming; 11–14 tree/MathML/visual/glyph policy; 15–16 UI and message effects.
Operation 17 formats platform-specific shortcut labels, accessibility attributes,
conflicts and availability for the current editor state. The palette, shortcut
reference, toolbar and footer share this catalog. The compact response skips
raw bindings. Operation 19 validates overrides stored under the versioned
`editorKeybindings` key in `chrome.storage.local`. Each override identifies a
command and its default binding slot. The editor serializes writes to this key
with a Web Lock and reloads the active map when another tab changes it.
For Word exports, `appAllocateDocx` accepts up to 128 MiB of UTF-8 document
data. Operation 18 reads a `W1` snapshot of the sanitized DOM in preorder.
NUL separates fields and an empty tag ends a child list. The adapter replaces
embedded NULs in values before writing the snapshot. Zig bounds tree depth
and node count, builds WordprocessingML and returns ZIP bytes. This replaces
the four XML parts accepted by ABI version 1. The JavaScript adapter copies
the result before releasing Wasm memory.
No native Zig struct layout crosses either ABI. Memory views are reacquired after
calls that can grow memory. `browser.js` shares browser mechanisms across pages.

The source content script uses the same buffer with the registered language
bytes first and source bytes second, then calls `renderSource`. That entry point
bypasses Markdown parsing and emits one escaped `<pre><code>` tree using only
stable `syntax-*` spans. It replaces the local source document in place, so the
address bar retains the original `file:` URL. Its fixed language map excludes
HTML and HTM, which remain ordinary browser-rendered pages. Disabling the source
viewer restores raw source without redirecting. Remote source-code navigations
remain under the originating website's control.

Local `.sh` navigation is the exception: Chrome treats shell MIME types as
downloads before content scripts can run. A dynamic declarativeNetRequest
rule redirects only local `.sh` main-frame requests to `source.html`, carrying
the original URL in the fragment. The same source script reads, highlights,
and records that original URL. Disabling either the extension or source viewer
removes the rule; existing viewer pages switch to raw source.

Document-local declarations use only
`\newcommand{\name}[N]{replacement}` syntax. The viewer collects their fenced
contents, while `zig-math-typesetter` owns declaration parsing, byte-spanned
diagnostics, source lifetime, and the existing name, replacement, collision,
and resource-limit validation. All declaration fences are hidden only when the
complete table is valid; otherwise the table is disabled and the fences render
as ordinary code.

Raw HTML is preserved by the syntax renderer for source fidelity. The browser
parses an inert template and sends one bounded node/attribute/text snapshot plus
browser-resolved URL facts to Zig. Zig returns a mutation plan, applied before any
nodes enter the live page. Snapshot IDs live only for that synchronous operation;
invalid parents, excessive depth/size and core failures expose no fragment. Scripts, embedded
documents, active media, forms, unsafe URL schemes, event handlers, and active
attributes are removed. MathML is accepted only when its namespace, element
tree, root metadata, and the exact fixed attribute values emitted for spacing,
table alignment, bounded solid/none column lines, roman identifiers, styled and
binomial fractions, accents, stretchable annotations, explicit math styles,
scoped sizes, and named colors match the typesetter's strict allowlist. Relative
links and images are resolved against the Markdown document URL after
validation. Visual math is accepted only as an exact two-child composite: a
hidden fixed-class span tree followed by valid MathML. Its sanitizer permits
only the typesetter's class vocabulary, canonical bounded `em` dimensions and
position offsets, and exact glyph font scales. Ordinary glyph text is limited
to the metric set's reviewed Unicode ranges; font-internal stretchy variants
are limited to Plane 15 private-use scalars mapped by the packaged WOFF2 font.

Standalone export runs the source through the same renderer and sanitizer. The browser supplies sanitized markup and loaded CSS/font bytes to the shared
`src/app/standalone.zig` builder. The native tool uses the same assembly and TOC/code
controls, while escaping raw HTML and validating URLs before assembly. One
`standalone-runtime.js` asset supplies the exported-page interactions. The exported
controls toggle the contents sidebar, switch themes and adjust the reading font.
The Markdown viewer, source viewer and standalone exports share the font buttons
and their limits from the Zig presentation module. The exported page uses
resolved image links and runs independently of the extension and WebAssembly.

Plain-text downloads run the current Markdown source through the same parser.
The renderer returns semantic HTML with code, TeX and diagram source intact.
The browser reads paragraphs, links, lists and table cells from a detached,
sanitized fragment and saves the result as UTF-8. This also handles inline HTML
and character references without adding a second HTML parser.

Word downloads read the same sanitized fragment. The browser reports resolved
URLs, text, ordered rows, spans and list attributes. Zig maps the snapshot to
paragraphs, formatted runs, links, lists and tables. Math, diagram source and
code stay editable. The Wasm module packages the XML parts with the same
deterministic ZIP writer used by the extension packaging tool.
Footnote links and backlinks refer to internal Word bookmarks. Images use their
alternative text and URL. The exporter maps up to nine list levels and 63 table
columns. For a wider or overlapping HTML grid, it writes the cell contents in
reading order.

The editor's line and Markdown commands assemble a transaction from spans of
the original source and newly inserted text. Each original newline retains its
recorded file encoding. The renderer applies the transaction with its directed
selection and history entry before the browser refreshes the source, gutter,
search matches and preview.

## Local dependency development workflow

Ongoing viewer development uses the sibling `zig-math-typesetter`,
`zig-markdown-parser`, and `zig-native-syntax` checkouts through `./build.sh dev
<step>`. This keeps local integration moving without rewriting immutable
GitHub dependencies after every dependency commit. Every changed sibling
repository is pushed before `./build.sh pin-deps` is run for a viewer change
that depends on those revisions.

Chromium is the active compatibility and visual-regression browser for the
HTML math backend. Firefox coverage is intentionally deferred and is not a
current development or release requirement.

`./build.sh dev chromium-math-e2e` runs the release-small Wasm renderer in
Chromium with the production content script, sanitizer policies, styles, and
packaged font. It verifies the visual/MathML composite boundary, retained safe
dimensions, script scaling, non-overlapping fraction layers, non-empty glyph
geometry, inline baseline anchoring, horizontal glyph-baseline consistency,
radical-rule joins, display-limit placement, aligned-row spacing,
hostile-markup filtering, font loading, and standalone-export embedding.

`./build.sh chromium-source-e2e` opens local `.html` and `.zig` files and verifies
that Chromium keeps both original file URLs, leaves HTML to the browser, and
displays native syntax highlighting for the Zig source. It also exercises popup
HTML editing, raw-source saving, preview isolation, switching back to Markdown,
script execution on/off and reset when opening another HTML document,
and context-menu registration across a real service-worker restart.

The repeatable equal-scale HTML/MathML screenshot procedure is documented in
[`MATH_VISUAL_COMPARISON.md`](MATH_VISUAL_COMPARISON.md). Use it instead of
comparing interactive browser tabs whose page zoom levels may differ.

## Zig application ownership

The migration is complete for existing behavior; see
[results and remaining browser functions](ZIG_MIGRATION_RESULTS.md).
`src/app` owns deterministic settings, file/recent policy, command resolution,
viewer/search transitions, request IDs, portable action decisions, presentation,
standalone assembly and HTML/math validation. Popup and service worker load only
the small application core. Viewer/editor also load the renderer core; browser
objects stay in JavaScript. The service worker serializes recent storage updates.
Captured file contents/newlines identify saved revisions, while request tokens
reject completions after a new document or superseding operation.

Editor source/highlighting containers are stable. Native textarea scrollbars and
the highlight overlay share viewport dimensions, preserving caret and selection
alignment at document boundaries. Native visual navigation, real IME and browser
accessibility mechanics remain browser-owned.
