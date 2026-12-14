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

With the local server running, open a second terminal at the repository root.
The test uses Node.js, Chrome and `unzip`. Set `CHROME_EXE` if Chrome is
installed somewhere other than `/usr/bin/google-chrome`.

```sh
npm install --prefix zig-out/website-tools --no-save --ignore-scripts playwright-core
export NODE_PATH="$PWD/zig-out/website-tools/node_modules"
node tests/browser/website.cjs
```

It checks the example previews, local editing, copy and reset, keyboard
controls, responsive layout, referral links, and Markdown, Word and offline
HTML output. The test opens Chrome with a temporary profile.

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
node tests/browser/website.cjs https://alogic0.github.io/zig-markdown-viewer/
```

The website and extension have separate release processes. Publishing the
website does not submit an extension package.

## Assets and referrals

The site uses the extension's [favicon and icons](../extension/icons/) for
the browser tab and header. Keep `--brand` and the theme color in sync with
the favicon background. The page and social preview use the same
[notebook illustration](../site/alpine-notebook.webp).

<details>
<summary>Illustration prompt and sources</summary>

The built-in image generator used the [original alpine scene](https://github.com/alogic0/zig-markdown-viewer/blob/4895c41/site/alpine.webp)
and [extension icon](../extension/icons/icon128.png) as references.
The result was encoded as a 1536 × 1024 WebP.

> Turn the alpine artwork in image 1 into a crisp blue ink illustration of a
> landscape rising from an open field notebook. Match the royal blue #2563EB of
> the M superscript z icon in image 2. That icon is a color reference only.
> Preserve the mountain peaks, lake, pines, tiny hiker and round sun. Let the
> lake flow into the pages of a wide open book seen from slightly above, with a
> slender blue cover and gracefully fanned page edges. Set the scene directly on
> the pages, with the spine centered low in the composition. Keep the mountains
> dominant and the book to the lower quarter. Make the sun a solid royal blue
> disk partially hidden behind the peaks, repeated in the water. Use rich cobalt,
> deep ink navy, pale periwinkle and pure white, with clean cut shapes, fine
> engraved shadows and generous white snow. Echo a scientific field sketch with
> just a few delicate pale blue geometric construction lines, small circular
> points and a compass arc behind the peaks. Elegant and legible at a glance.
> Wide 3:2 composition, entire illustration isolated on pure white with a slim
> white margin all around. No warm colors, gradients, text, symbols, logo, frame,
> or UI.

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
