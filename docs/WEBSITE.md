# Building and testing the website

The [live playground](https://alogic0.github.io/zig-markdown-viewer/) runs in
the visitor's browser. The page loads its fonts, scripts and two WebAssembly
modules from GitHub Pages. Editing an example does not send the Markdown to a
server. Reloading clears the edits. Exporting HTML loads the shared stylesheet
and, for typeset math, the math font. The demo replaces images with their alt
text to avoid fetching URLs from the document.

## Build the website

From the repository root, use the [pinned Zig 0.17.1 toolchain](../README.md#build-and-load).

```sh
./tools/build_site.sh
```

The wrapper runs the native `site` build step with the pinned compiler.
You can also use `./build.sh site --release=small`. For a fresh output
directory pass its path to `./tools/build_site.sh`. An existing installation
can retain older files, including previous asset revisions.

The build combines the files in `site/` with the extension's renderer,
sanitizer, style sheets and export modules. The site and the standalone
`site-engine` step share a smaller `app.wasm`. It includes document
validation and HTML and Word export. The extension build also includes
settings, editor commands, shortcuts, permissions and recent files.
It writes the Pages tree to `zig-out/site/`. Edit the shared modules at
their source. The website stays outside the Chrome Web Store archive.

Edit the four Markdown examples under `site/examples/`. The native generator
streams the compiled `site/example-button.gui.html` and
`site/example-editor.gui.html` templates into the index. The first example
is editable while Wasm loads. Each textarea keeps its draft until reload.
The [zg-gui static site API](https://github.com/alogic0/zg-gui/blob/main/docs/static-sites.md)
runs only during the build. The browser uses the existing scripts and Wasm
modules. To try a sibling checkout use
`./build.sh site --release=small --fork ../zg-gui`.

## Preview locally

On Linux, run `./tools/build_cdp.sh` once per checkout and after updating
the browser tools. It builds the native website runner with the pinned
[zig-cdp](https://github.com/alogic0/zig-cdp) and
[zig-http-fixture](https://github.com/alogic0/zig-http-fixture) libraries.
The runner uses the same Zig 0.17.1 compiler as the site build.
Set `ZIG_EXE` to select the compiler for both.

```sh
./tools/build_cdp.sh
./zig-out/cdp/bin/website --serve
```

Open <http://127.0.0.1:8794/>. To choose a different port, pass it after
`--serve`. The preview serves a snapshot of the generated site. After
edits, rebuild the site and restart the preview. Press Ctrl+C to stop it.

## Browser check

Install Chrome or Chromium and build the runner as described above.
Set `CHROME_EXE` to select a browser executable. The local check starts
and stops its own server on an available loopback port.

```sh
./tools/build_site.sh
./zig-out/cdp/bin/website
```

It checks the revision of the loaded assets, dark mode through the footer
and linked pages, the example
previews, local editing, clipboard, keyboard controls, responsive layout,
referral links, and Markdown, Word and offline HTML downloads. It uses
a temporary Chrome profile.

## Update GitHub Pages

The repository serves the root of the `gh-pages` branch. Only publish the
generated files there. Review version-specific copy in `site/index.html`
against the public store listing before updating it. Start on a clean
`main` at the commit you tested, and use a separate checkout for the build.

```sh
git fetch origin gh-pages
pages="$(mktemp -d)"
git worktree add --detach "$pages" origin/gh-pages
./tools/build_site.sh "$pages"
git -C "$pages" add -- .
git -C "$pages" diff --cached --stat
```

Check the staged paths and ensure the changes match the intended site update.
Keep the preceding revision available for visitors with cached HTML. Remove
older, unreferenced asset directories when those pages have expired.
Then publish the reviewed build and repeat the browser check on the public URL
once GitHub finishes deploying it.

```sh
message_file="$(mktemp)"
printf 'Publish the Markdown playground from %s\n' "$(git rev-parse --short HEAD)" > "$message_file"
git -C "$pages" commit -F "$message_file" && rm "$message_file"
git -C "$pages" push origin HEAD:refs/heads/gh-pages
git worktree remove "$pages"
./zig-out/cdp/bin/website https://alogic0.github.io/zig-markdown-viewer/
```

The website and extension have separate release processes. Publishing the
website does not submit an extension package.

## Assets and referrals

The page selects the extension reader's dark theme with
`data-zig-markdown-theme="dark"`. The reader stylesheet supplies the background,
panels, borders, text, accents and code colors. Keep the browser theme color
in sync with `--zig-md-bg` and the install button's `--brand` color in sync
with the [extension icon](../extension/icons/favicon.svg).

The build generates dark reader pages from `PRIVACY.md` and `LICENSE`.
The playground's standalone HTML downloads also open in dark mode. Their
reader toolbar still lets visitors switch themes. The assembler puts fonts,
scripts, stylesheets and both Wasm files under `assets/<sha256>/`. The hash
covers their destination paths and contents. URLs in the source page use
`@assets@/`. The script resolves its Wasm and export resources relative to
its own location. Icons, the social image and linked pages keep stable URLs.

The page and social preview use the same [star atlas illustration](../site/orbit-atlas.webp).
The four demo tabs explore a model moon's orbit through notes, equations,
diagrams and code.

<details>
<summary>Illustration prompt</summary>

The built-in image generator produced the artwork. It was encoded as a
1536 × 1024 WebP and uses the screen blend mode against the reader background.

> Draw a scientific illustration for the dark landing page of a Markdown viewer.
> A luminous, meticulously engraved ringed planet floats above the center fold of
> an open astronomy book. The planet, tilted like Saturn with beautifully
> detailed elliptical rings and finely banded clouds, is the large focal point.
> Give it a curved lit upper left rim and pronounced shadow modeling in stipple
> and tight parallel hatching. Two small, distinctly spherical moons and slim
> dotted orbital paths, tiny calibration ticks and a few glinting pinpoint stars
> suggest a precise celestial mechanics plate. A single fine plumb line connects
> the planetary system to the book. The wide open book in the bottom quarter is
> elegantly drawn in perspective from a little above, with thin dimensional page
> edges, delicate star chart diagrams on its pages, a dark blue cover and a fine
> luminous line along the crease. Make it feel like the illustration has unfolded
> from the pages. Timeless 19th century astronomy atlas engraving reimagined in
> crisp silver-white and vivid cobalt and icy blue ink on pitch black. Delicate
> craftsmanship, graphic and confident, a strong iconic silhouette readable at
> small sizes. Only use blue and white inks on absolute flat pure black #000000.
> Keep large dark areas inside the drawing. Landscape 3:2 canvas, illustration
> fills most of the canvas, fully visible and neatly centered with a slim clear
> black margin on all four sides. Keep the extreme outer edges solid black for
> seamless integration into the page. No type, no letters, no labels, no numbers,
> no logos, no borders, no panels, no mountains, no people, no atmospheric fog,
> no lens flares, no background texture or starfield, no other objects.

</details>

Inter and IBM Plex Mono come from the Latin subsets in
`@fontsource-variable/inter` and `@fontsource/ibm-plex-mono` (both 5.2.5).
Their licenses are in [site/fonts](../site/fonts/). The extension supplies
the math font and its license.

Each **Add to Chrome** link uses the campaign `playground` and medium
`referral`. The only source values forwarded from the page URL are
`github`, `ziggit`, `reddit` and `hackernews`. Other visits use
`project_site`. These labels identify the link used to reach the store.
The page has no analytics script or visitor counter.
