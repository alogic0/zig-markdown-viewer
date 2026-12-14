#!/bin/sh
# Build an independent Pages tree. Only the shared rendering modules ship here.
set -eu
cd "$(dirname "$0")/.."
./build.sh --release=small
ext=zig-out/extension
out=${1:-zig-out/site}
mkdir -p "$out/fonts" "$out/engine/fonts" "$out/licenses"
cp site/index.html site/site.css site/playground.js site/mark.svg site/alpine.webp "$out/"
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
