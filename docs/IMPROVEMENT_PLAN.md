# Zig Markdown Viewer improvement plan

This plan follows the review of version 0.21.13 on 2026-12-10. Start with the path from installing the extension to reading a local document. Then address Markdown constructs that currently produce misleading output. Land each numbered improvement separately, with a commit in each affected repository.

## 1. Help users enable local-file access

The popup always tells users to enable file access, even after they have enabled it. A user who opens a local Markdown file before granting access sees the original document and gets no guidance there.

- Check file access from the extension on first install and whenever the popup opens. On a fresh install with access disabled, show a short welcome page explaining the **Allow access to file URLs** toggle. Put an **Open extension settings** button on that page and in the popup while access is disabled. Use the installed extension's ID to open its details page.
- Keep enabling access optional for people who only read remote Markdown. Show the welcome page once. Recheck permission when the user returns from settings.
- **Acceptance.** In a clean Chromium profile, follow the button, enable access, and open a local Markdown document. Verify that the popup guidance disappears, revoking access brings it back, upgrading skips the welcome page, and remote Markdown works with the toggle off. Extend the existing Chromium popup checks and smoke-test the actual settings handoff.

## 2. Show the reading experience in the README

The README starts with architecture and build instructions. The current build has a 1280×800 store image and desktop and mobile diagram captures under `zig-out/`. These provide candidates for the first screenshot.

- Review the existing images at README width. Choose or recapture one that shows a readable document with math, a diagram, and its table of contents. Track the selected image under `docs/`, add descriptive alt text, and place it after the opening description.
- Use the same fixture for store screenshots. A second image can show the editor with a regex match and live preview if those features would otherwise be invisible. Keep store copy aligned with the shipped build. [Store submission guide](CHROME_WEB_STORE.md)
- **Acceptance.** View the rendered README at desktop and phone widths. Its image must load from a clean checkout and show legible content without exposing personal paths or recent files.

## 3. Recognize YAML and TOML frontmatter

In 0.21.13, a YAML header containing `title: Example` produces a level-two heading and an entry in the table of contents. TOML delimiters appear in the first paragraph.

- Add opt-in recognition of a leading metadata block to `zig-markdown-parser`. For the first version, recognize matching `---` or `+++` delimiter lines and a metadata key/value inside. Preserve the original byte span. Document the supported boundary with fixtures for ordinary thematic breaks, Setext headings, and unclosed blocks.
- In the shared viewer renderer, present the original metadata as escaped text inside a collapsed **Document metadata** disclosure. This supports nested values without having to interpret or flatten them. Exclude the metadata from the heading index and keep body offsets relative to the original source.
- **Acceptance.** Exercise LF and CRLF inputs and a non-ASCII title. Opening the disclosure must reveal the metadata, the first body heading must navigate to its original source position, and raw view and editor save must retain the original contents. Check the viewer, editor preview, browser export, and native standalone output.

## 4. Render GitHub alerts

All five markers currently appear literally inside ordinary blockquotes. Implement recognition in the Markdown parser and presentation in the shared renderer and stylesheet.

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

## Follow-up work

| Opportunity | Next decision or deliverable |
| --- | --- |
| Keyboard navigation | Start with heading search using the existing heading index. Reuse the popup's recent-file filtering when adding recent documents. Coordinate with the existing editor palette proposal for `Primary+Shift+P`. Verify keyboard selection, Escape, focus restoration, and duplicate heading labels. [Editor keybindings plan](EDITOR_KEYBINDINGS_PLAN.md) |
| More Mermaid diagrams | Choose one of `classDiagram`, `stateDiagram-v2`, or `erDiagram` using real document examples. Implement and test that subset in the independent `zig-mermaid-viewer` repository. Integrate its pin and verify source fallback, SVG policy, and standalone output with `./build.sh chromium-diagrams-e2e`. [Mermaid adoption](MERMAID_ADOPTION.md) |
| Additional exports | Qualify browser Save as PDF in slice 5. Collect examples that need markup-free text or editable DOCX. Use those examples to decide which format to add and how it should represent links, tables, math, and diagrams. |
| Firefox | Start with a compatibility check for manifest loading, background startup, local-file access, source redirects, and editor open/save. Record working flows and blockers before committing to a supported build. |
| Community launch | After the screenshot and measurements are ready, prepare a short demo and a reproducible example for Ziggit, r/Zig, or Show HN. Link to installation instructions and describe the supported Markdown and diagram subsets. Choose the venue when preparing the release. |
