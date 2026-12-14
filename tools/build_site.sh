#!/bin/sh
# Build a Pages tree with the extension's branding and rendering modules.
set -eu
cd "$(dirname "$0")/.."
./build.sh --release=small
ext=zig-out/extension
out=${1:-zig-out/site}
mkdir -p "$out/icons" "$out/fonts" "$out/engine/fonts" "$out/licenses"
cp site/index.html site/site.css site/playground.js site/alpine-notebook.webp "$out/"
cp "$ext/icons/favicon.svg" "$ext/icons/icon32.png" "$ext/icons/icon128.png" "$out/icons/"
cp site/fonts/*.woff2 site/fonts/*-LICENSE.txt "$out/fonts/"
cp "$ext/app.wasm" "$ext/renderer.wasm" "$ext/css/content.css" "$out/engine/"
for module in app wasm sanitizer mathml-policy html-math-policy standalone docx; do
    cp "$ext/js/$module.js" "$out/engine/"
done
sed 's|chrome-extension://__MSG_@@extension_id__/css/fonts/|fonts/|g' "$ext/css/math.css" > "$out/engine/math.css"
cp "$ext/css/fonts/ZigMathSTIX.woff2" "$ext/css/fonts/OFL.txt" "$out/engine/fonts/"
cp "$ext/licenses/"*.txt LICENSE "$out/licenses/"
touch "$out/.nojekyll"
printf 'Website built in %s\n' "$out"
