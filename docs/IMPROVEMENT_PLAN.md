# Zig Markdown Viewer improvement plan

The six numbered improvements from the 2026-12-10 review were complete by 0.24.3. Their entries below record the original findings and acceptance criteria. Heading search, Mermaid class diagrams and reading font controls followed through 0.27.0. Versions 0.28.0 through 0.31.0 added the four milestones below. [Rendering measurements](RENDERING_BENCHMARK.md)

## 1. Help users enable local-file access

At review time, the popup asked users to enable file access even after they had enabled it. Opening a local Markdown file before granting access showed the original document without guidance.

- Check file access from the extension on first install and whenever the popup opens. On a fresh install with access disabled, show a short welcome page explaining the **Allow access to file URLs** toggle. Put an **Open extension settings** button on that page and in the popup while access is disabled. Use the installed extension's ID to open its details page.
- Keep enabling access optional for people who only read remote Markdown. Show the welcome page once. Recheck permission when the user returns from settings.
- **Acceptance.** In a clean Chromium profile, follow the button, enable access, and open a local Markdown document. Verify that the popup guidance disappears, revoking access brings it back, upgrading skips the welcome page, and remote Markdown works with the toggle off. Extend the existing Chromium popup checks and smoke-test the actual settings handoff.

## 2. Show the reading experience in the README

At review time, the README started with architecture and build instructions. A 1280×800 store image and desktop and mobile diagram captures under `zig-out/` provided candidates for the first screenshot.

- Review the existing images at README width. Choose or recapture one that shows a readable document with math, a diagram, and its table of contents. Track the selected image under `docs/`, add descriptive alt text, and place it after the opening description.
- Use the same fixture for store screenshots. A second image can show the editor with a regex match and live preview if those features would otherwise be invisible. Keep store copy aligned with the shipped build. [Store submission guide](CHROME_WEB_STORE.md)
- **Acceptance.** View the rendered README at desktop and phone widths. Its image must load from a clean checkout and show legible content without exposing personal paths or recent files.

## 3. Recognize YAML and TOML frontmatter

In 0.21.13, a YAML header containing `title: Example` produces a level-two heading and an entry in the table of contents. TOML delimiters appear in the first paragraph.

- Add opt-in recognition of a leading metadata block to `zig-markdown-parser`. For the first version, recognize matching `---` or `+++` delimiter lines and a metadata key/value inside. Preserve the original byte span. Document the supported boundary with fixtures for ordinary thematic breaks, Setext headings, and unclosed blocks.
- In the shared viewer renderer, present the original metadata as escaped text inside a collapsed **Document metadata** disclosure. This supports nested values without having to interpret or flatten them. Exclude the metadata from the heading index and keep body offsets relative to the original source.
- **Acceptance.** Exercise LF and CRLF inputs and a non-ASCII title. Opening the disclosure must reveal the metadata, the first body heading must navigate to its original source position, and raw view and editor save must retain the original contents. Check the viewer, editor preview, browser export, and native standalone output.

## 4. Render GitHub alerts

At review time, all five markers appeared literally inside ordinary blockquotes. This work added recognition in the Markdown parser and presentation in the shared renderer and stylesheet.

- Recognize `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, and `[!CAUTION]` on the opening line of an eligible quote. Give each alert a visible text label and preserve Markdown inside its body.
- **Acceptance.** Add fixtures for all five kinds, multiple paragraphs, lists, ordinary quotes, unknown markers, and quoted examples inside code fences. Verify that labels survive sanitization and remain readable in light, dark, and print views. Check browser and native standalone exports with the same fixture.

For slices 3 and 4, develop against the sibling parser with `./build.sh dev test`. Commit the parser change in its own repository, then integrate its published revision and package hash in the viewer. Run the pinned `./build.sh test` and `node --test tests/wasm.test.mjs tests/standalone.test.cjs` for each integration. [Component boundaries and dependency workflow](ARCHITECTURE.md)

## 5. Improve print pagination

The print stylesheet already keeps diagrams and display math together. Focus on code and tables in both the viewer and exported HTML.

- Keep short code blocks and individual table rows together when they fit on a page. Let long blocks and multi-page tables flow across pages. Check horizontal overflow on wide examples.
- **Acceptance.** Print a fixture with a short block near a page boundary, a block longer than one page, a multi-page table, display math, and a diagram. Inspect Chromium's PDF output from the viewer and from the exported file. All lines and rows must be visible, with no clipped diagram or unnecessary blank page.

## 6. Publish reproducible measurements

The release-small renderer measured 947,492 bytes at the review baseline. The migration report measured a 48,000-byte “large” fixture on 0.17.13. A 5 MB timing needs a new measurement. [Historical measurements](ZIG_MIGRATION_RESULTS.md)

- Use `tools/benchmark_wasm.cjs` for renderer timing and `./build.sh chromium-migration-benchmark` for browser render and validation timing. Include an explicit 5,000,000-byte fixture if reporting a 5 MB result. Record the input, version, hardware, runtime, sample count, and median. Report renderer and application Wasm sizes separately.
- **Acceptance.** Reproduce the figures from the documented commands on the revision named in the report. Put one or two figures in the README with the fixture size and a link to the methodology. Label browser render and validation timing precisely so readers can distinguish it from time to visible paint.

## Implemented release milestones

| Slice | Viewer version | Behavior | Acceptance checks |
| --- | --- | --- | --- |
| 7. Open recent document | 0.28.0 | The toolbar button or Alt+Shift+R opens recent history in a private extension tab. The picker searches filenames and paths. | Empty history, duplicate filenames, local and remote documents, Escape and preservation of unsaved edits. The picker is inaccessible to web pages. |
| 8. Go to line | 0.29.0 | The editor toolbar or Ctrl/Cmd+G jumps to a one-based line in the current buffer. When Find is open, the shortcut advances to the next match. | First and last lines, empty final line, invalid input, Unicode, mixed line endings, unsaved edits and focus after jumping or cancelling. |
| 9. Plain-text export | 0.30.0 | The viewer downloads UTF-8 text with paragraphs, lists, link destinations, code indentation and tab-separated table cells. Math and diagrams retain their source. | Chromium downloads identical text from rendered and raw views. The fixture checks the filename, Unicode, text structure and absence of viewer controls. |
| 10. Mermaid state diagrams | 0.31.0 | The viewer pins Mermaid engine 0.11.0 for flat `stateDiagram-v2` diagrams with aliases, start/end markers and labeled transitions. | Escaped labels, distinct marker geometry, source fallback for unsupported or over-limit input, editor preview, native and browser HTML exports, and print. |

## Completed milestones after 0.31.0

| Slice | Deliverable | Acceptance |
| --- | --- | --- |
| 11. Command palette and keyboard shortcuts | Implemented in 0.32.0. The editor toolbar opens the searchable command palette and the footer opens the read-only shortcut reference. Both use the command registry. | Chromium covered keyboard access, command availability, execution on unsaved text and focus restoration. The reference shows platform bindings and where they apply. |
| 12. Mermaid entity-relationship diagrams | Implemented in 0.33.0 using Mermaid engine 0.12.0. The [order schema](../tests/fixtures/diagrams.md) exercises entity attributes, keys and the cardinality at each end of a relationship. | Verified repeated diagrams, literal fallback, live editor preview, native and browser HTML exports, theme colors and printed PDFs. |
| 13. Editable Word export | Implemented in 0.34.0. The viewer downloads editable Word headings, lists, links, tables and code. Math and Mermaid remain editable as source. | Chromium downloaded identical files from rendered and raw views, including internal footnote links and merged table cells. LibreOffice opened and resaved the [sample](../tests/fixtures/editable-docx.md). A separate test exported a 42,000-row report. |
| 14. Community launch materials | [Ziggit draft and replay instructions](COMMUNITY_LAUNCH.md), with a 12-second captioned recording of the tracked moving-average example. | Recorded in Chromium, checked video playback and rebuilt the native HTML example. Publication is a maintainer decision. |

## Completed editor milestones

| Milestone | Behavior | Verification |
| --- | --- | --- |
| 15. Group ordinary input for Undo | Implemented in 0.35.0. Consecutive typing or same-direction deletion at the caret forms one undo step. | Tests cover pauses, selection changes, save, paste, composition and changing deletion direction. Undo and redo restore the text, caret and saved state. |
| 16. Edit lines and selections | Implemented in 0.36.0. Insert above or below, move, duplicate, delete, indent or outdent in either editor. | Tests cover selected lines, mixed line endings, file boundaries, a final empty line and one-step undo. Chromium checks the preview and gutter. |
| 17. Format Markdown | Implemented in 0.37.0. Toggle emphasis, strong emphasis, code, links, lists, quotes, fences and heading levels using editor commands. | Native and Chromium tests cover empty and backward selections, multiline input, nested backticks, links, preview rendering and undo. |
| 18. Edit matching occurrences | Implemented in 0.38.0. Select the next or all literal occurrences and edit the selected ranges together. | Chromium covers typing, deletion, cut/copy/paste, secondary highlights, undo/redo, Escape and switching to native composition in both editors. |
| 19. Customize editor shortcuts | Implemented in 0.39.0. Record and remove bindings, check conflicts in context and restore defaults. | Tests cover cross-tab persistence and dispatch, labels, cancellation, protected keys and recovery from invalid stored data. |
| 20. Unicode-aware navigation | Implemented in 0.40.0. Move by complete grapheme, word, logical line, document or Markdown heading, and extend selections in either direction. Keep browser wrapping and visual page movement synchronized with the editor. | The Unicode 16 conformance suite covers 1,093 official grapheme cases in both directions. Chromium checks reverse selection, wrapped lines, pages, heading jumps, a rebound movement key and scrolling to both ends. |

The [editor roadmap](EDITOR_KEYBINDINGS_PLAN.md) defines the key bindings. Release qualification and publication follow the [release checklist](RELEASING.md).
