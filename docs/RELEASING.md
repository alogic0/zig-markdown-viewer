# Release Checklist

Zig Markdown Viewer releases publish one source tag and the deterministic
Chrome extension ZIP generated from that exact commit.

## Prepare

- Confirm `main` is clean and synchronized with its remote.
- Read the synchronized package version with `./build.sh version`, then update
  every version location with `./build.sh version set MAJOR.MINOR.PATCH`. Choose a
  patch/minor increment and preserve the major component; only the user changes it.
- Move the release notes from `Unreleased` into the dated changelog section.
- Confirm each GitHub dependency has a full commit ID and a Zig package hash in
  `build.zig.zon`. Check the packaged engine notices when updating dependencies.
- Confirm `PRIVACY.md` and `docs/CHROME_WEB_STORE.md` still describe the actual
  permissions, storage, requests, and data flow.

## Verify

Install the [verification tools](../README.md#verification) on Linux.
Use Zig 0.17.1 for both the viewer and the pinned zig-cdp tools.

When publishing changes developed with `./build.sh dev`, push the changed
dependency repositories first, then refresh the three development pins.

```sh
./build.sh pin-deps
```

```sh
zig fmt --check build.zig src tools tests/browser/native/*.zig tests/browser/native/build.zig.zon
./tools/build_cdp.sh
./build.sh test test-editor
./build.sh chromium-unit
./build.sh check-wasm-size
./build.sh chromium-math-e2e
./build.sh chromium-source-e2e
./build.sh chromium-editor-e2e
./build.sh chromium-diagrams-e2e
./build.sh chromium-print-e2e
./build.sh chromium-migration-benchmark
./build.sh benchmark-wasm > zig-out/benchmark-wasm.json
./tools/build_site.sh
./zig-out/cdp/bin/website
./build.sh package-extension
unzip -t zig-out/dist/zig-markdown-viewer-0.46.4.zip
sha256sum zig-out/dist/zig-markdown-viewer-0.46.4.zip
```

Build the package a second time and confirm that its SHA-256 is identical.
The print check uses Poppler's `pdftotext` to inspect Chromium's PDFs from
the viewer and the standalone export. It also verifies downloaded text and
Word files. Open `zig-out/print/editable.docx` in a word processor to check
editing, merged cells and internal links against `tests/fixtures/editable-docx.md`.
Release builds package the checked-in files from `extension/icons`; they do not
regenerate the logo. Run `./build.sh update-logo` only when intentionally
changing the logo formula or colors, and review and commit the resulting icon
changes separately before preparing a release.

Load the extracted ZIP in a clean profile. Follow the [reviewer walkthrough](CHROME_WEB_STORE.md#reviewer-instructions)
before enabling any automatic access. Check that cancelling a site request
leaves the document unchanged. Grant one site, then all sites, and revoke
access. Reload each time to verify the result. Check an upgrade separately
because Chrome can preserve old grants, settings and recent entries.

Smoke-test a local and remote Markdown
document, settings persistence, raw mode, theme switching, table-of-contents
navigation, code copying, printing, and standalone HTML export.

Open a supported local source file. Verify highlighting, wrapping, copying,
raw download, auto-refresh, and disabling the source-viewer setting. Confirm a
remote URL ending in a supported source extension remains on its website.

Chromium is the required browser for this checklist and for visual-math
regression review. Firefox coverage is deferred and is not a release gate for
the current development phase.

The Zig migration's [qualification report](ZIG_MIGRATION_RESULTS.md) records current
ownership, benchmark limits and pre-existing vendored formatting differences. Verify
that the ZIP includes both `app.wasm` and `renderer.wasm`, and manually qualify real
IME input, international keyboard layouts and assistive technology before publishing
input-related changes.

## Publish

1. Push the release commit and require the GitHub Actions matrix and package job
   to pass.
2. Create an annotated `vMAJOR.MINOR.PATCH` tag at the verified commit and push
   the tag.
3. Confirm the tag workflow creates a GitHub Release from the matching
   changelog section and attaches the verified ZIP and SHA-256 checksum.
4. Check the public policy and support links. Record the previous week's
   store impressions, installs, uninstalls and user counts by version.
5. Upload the same ZIP to the Chrome Web Store dashboard, complete the listing
   and privacy fields from `docs/CHROME_WEB_STORE.md`, and submit for review.
6. After publication, install the store build in a clean Chrome profile and
   repeat the core smoke test. Compare the same dashboard metrics a week
   later and review feedback about opening the first document.

Never rebuild an artifact for an existing tag. Correct a released defect with
a new version and changelog entry.
