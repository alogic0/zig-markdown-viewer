#!/bin/sh
# Build a Pages tree with the extension's branding and rendering modules.
set -eu
cd "$(dirname "$0")/.."
./build.sh --release=small
ext=zig-out/extension
out=${1:-zig-out/site}
mkdir -p "$out/icons" "$out/fonts" "$out/engine/fonts" "$out/licenses"
cp site/site.css site/playground.js site/orbit-atlas.webp "$out/"
cp "$ext/icons/favicon.svg" "$ext/icons/icon32.png" "$ext/icons/icon128.png" "$out/icons/"
cp site/fonts/*.woff2 site/fonts/*-LICENSE.txt "$out/fonts/"
cp "$ext/app.wasm" "$ext/renderer.wasm" "$ext/css/content.css" "$out/engine/"
for module in app wasm sanitizer mathml-policy html-math-policy standalone docx; do
    cp "$ext/js/$module.js" "$out/engine/"
done
sed 's|chrome-extension://__MSG_@@extension_id__/css/fonts/|fonts/|g' "$ext/css/math.css" > "$out/engine/math.css"
cp "$ext/css/fonts/ZigMathSTIX.woff2" "$ext/css/fonts/OFL.txt" "$out/engine/fonts/"
cp "$ext/licenses/"*.txt LICENSE "$out/licenses/"
# Invalidate old light styles even when the visitor has an earlier release cached.
revision=$(cat "$out/site.css" "$out/playground.js" "$out/engine/content.css" | cksum | cut -d' ' -f1)
sed -E "s#(site\.css|playground\.js|engine/content\.css)\"#\1?v=$revision\"#g" site/index.html > "$out/index.html"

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
