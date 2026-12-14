# Building and testing the website

The [live playground](https://alogic0.github.io/zig-markdown-viewer/) runs in
the visitor's browser. The page loads its fonts, scripts and two WebAssembly
modules from GitHub Pages. Editing an example does not send the Markdown to a
server. Reloading clears the edits. Exporting HTML loads the shared stylesheet
and, for typeset math, the math font. The demo replaces images with their alt
text to avoid fetching URLs from the document.

## Preview locally

From the repository root, use the [pinned Zig toolchain](../README.md#build-and-load).

```sh
./tools/build_site.sh
python3 -m http.server 8794 --bind 127.0.0.1 --directory zig-out/site
```

Open <http://127.0.0.1:8794/>. The build combines the files in `site/` with
the extension's renderer, app, sanitizer, style sheets and export modules.
Edit those shared modules at their source. The website stays outside the
Chrome Web Store archive.

## Browser check

Run the check on Linux with Python 3, Chrome and
[zig-cdp](https://github.com/alogic0/zig-cdp). Run `./tools/build_cdp.sh` with
Zig 0.17.0 to install the pinned CLI under `zig-out/cdp/bin/`, or set `ZIG_CDP`
to an existing executable. The runner also checks PATH and the sibling checkout
at `../zig-cdp/zig-out/bin/zig-cdp`.
Set `CHROME_EXE` to override browser discovery. The check starts its own
temporary server for a local build.

```sh
./tools/build_site.sh
python3 -B tests/browser/website.py
```

It checks dark mode through the footer and linked pages, the example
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
git -C "$pages" rm -r -- .
./tools/build_site.sh "$pages"
git -C "$pages" add -- .
git -C "$pages" diff --cached --stat
```

Check the staged paths and ensure the changes match the intended site update.
Then publish the reviewed build and repeat the browser check on the public URL
once GitHub finishes deploying it.

```sh
message_file="$(mktemp)"
printf 'Publish the Markdown playground from %s\n' "$(git rev-parse --short HEAD)" > "$message_file"
git -C "$pages" commit -F "$message_file" && rm "$message_file"
git -C "$pages" push origin HEAD:refs/heads/gh-pages
git worktree remove "$pages"
python3 -B tests/browser/website.py https://alogic0.github.io/zig-markdown-viewer/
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
reader toolbar still lets visitors switch themes. A checksum in the asset
URLs refreshes older copies of the website styles and playground script.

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
