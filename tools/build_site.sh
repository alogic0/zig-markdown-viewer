#!/bin/sh
# Build a Pages tree with the extension's branding and rendering modules.
set -eu
cd "$(dirname "$0")/.."
./build.sh site-engine --release=small
ext=extension
out=${1:-zig-out/site}
mkdir -p "$out/icons" "$out/fonts" "$out/engine/fonts" "$out/licenses"
cp site/site.css site/playground.js site/orbit-atlas.webp "$out/"
cp "$ext/icons/favicon.svg" "$ext/icons/icon32.png" "$ext/icons/icon128.png" "$out/icons/"
cp site/fonts/*.woff2 site/fonts/*-LICENSE.txt "$out/fonts/"
cp zig-out/site-engine/app.wasm zig-out/site-engine/renderer.wasm "$ext/css/content.css" "$out/engine/"
modules='app wasm sanitizer standalone docx'
for module in $modules; do
    cp "$ext/js/$module.js" "$out/engine/"
done
sed 's|chrome-extension://__MSG_@@extension_id__/css/fonts/|fonts/|g' "$ext/css/math.css" > "$out/engine/math.css"
cp "$ext/css/fonts/ZigMathSTIX.woff2" "$ext/css/fonts/OFL.txt" "$out/engine/fonts/"
cp "$ext/licenses/"*.txt LICENSE "$out/licenses/"
cp docs/UNICODE_LICENSE.md "$out/licenses/unicode.txt"
# Change all script and Wasm URLs together when either side of the ABI changes.
revision=$({
    cat "$out/site.css" "$out/playground.js" "$out/engine/content.css" "$out/engine/math.css"
    for module in $modules; do cat "$out/engine/$module.js"; done
    cat "$out/engine/app.wasm" "$out/engine/renderer.wasm"
} | cksum | cut -d' ' -f1)
./build.sh generate-site-index -- "$out/index.html" "$revision"

# Use the reader itself for both linked documents. Keep their original sources
# authoritative and resolve the policy's repository-relative changelog link.
tmp=$(mktemp -d)
trap 'rm "$tmp/Privacy policy.md" "$tmp/MIT License.md" "$tmp/document.html"; rmdir "$tmp"' EXIT
sed 's|(CHANGELOG.md)|(https://github.com/alogic0/zig-markdown-viewer/blob/main/CHANGELOG.md)|' PRIVACY.md > "$tmp/Privacy policy.md"
sed '1s/^/# /' LICENSE > "$tmp/MIT License.md"
render_page() {
    printf '\n[← Zig Markdown Viewer](./)\n' >> "$tmp/$1.md"
    ./build.sh render-html -- --theme dark --no-toc "$tmp/$1.md" -o "$tmp/document.html"
    sed -e 's|\.md</title>| · Zig Markdown Viewer</title>|' \
        -e '/<meta charset=/a\
  <link rel="icon" type="image/svg+xml" href="icons/favicon.svg">\
  <meta name="theme-color" content="#121212">' "$tmp/document.html" > "$out/$2.html"
}
render_page "Privacy policy" privacy
render_page "MIT License" license
touch "$out/.nojekyll"
printf 'Website built in %s\n' "$out"
