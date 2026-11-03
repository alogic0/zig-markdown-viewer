#!/bin/sh
set -eu

if [ "$#" -ne 4 ]; then
    echo "usage: run_chromium_editor_e2e.sh EXTENSION_DIR RENDERER_WASM HARNESS_JS SOURCE_FILE" >&2
    exit 2
fi

extension_dir="$1"
renderer_wasm="$2"
harness_js="$3"
source_file="$4"
browser="${CHROME_EXE:-}"
if [ -z "${browser}" ]; then
    for candidate in google-chrome chromium chromium-browser; do
        if command -v "${candidate}" >/dev/null 2>&1; then
            browser="$(command -v "${candidate}")"
            break
        fi
    done
fi
if [ -z "${browser}" ]; then
    echo "Chromium editor integration test requires Chrome or Chromium; set CHROME_EXE" >&2
    exit 1
fi

work_dir="$(mktemp -d)"
browser_pid=""
cleanup() {
    if [ -n "${browser_pid}" ]; then
        kill "${browser_pid}" 2>/dev/null || true
        wait "${browser_pid}" 2>/dev/null || true
    fi
    cleanup_attempt=0
    while [ -e "${work_dir}" ] && [ "${cleanup_attempt}" -lt 100 ]; do
        rm -r -- "${work_dir}" 2>/dev/null || true
        cleanup_attempt=$((cleanup_attempt + 1))
        if [ -e "${work_dir}" ]; then
            sleep 0.05
        fi
    done
    if [ -e "${work_dir}" ]; then
        echo "warning: could not completely remove ${work_dir}" >&2
    fi
}
trap cleanup EXIT HUP INT TERM

mkdir -p "${work_dir}/extension"
cp -R "${extension_dir}/." "${work_dir}/extension/"
cp "${renderer_wasm}" "${work_dir}/extension/renderer.wasm"
cp "${harness_js}" "${work_dir}/extension/editor-scroll-e2e.js"
cp "${source_file}" "${work_dir}/original.md"
sed 's#</body>#<script src="editor-scroll-e2e.js"></script></body>#' \
    "${work_dir}/extension/editor.html" >"${work_dir}/extension/editor.html.tmp"
mv "${work_dir}/extension/editor.html.tmp" "${work_dir}/extension/editor.html"

"${browser}" \
    --headless=new \
    --no-sandbox \
    --disable-gpu \
    --no-first-run \
    --disable-default-apps \
    --disable-features=DisableLoadExtensionCommandLineSwitch,DisableDisableExtensionsExceptCommandLineSwitch \
    --disable-extensions-except="${work_dir}/extension" \
    --load-extension="${work_dir}/extension" \
    --user-data-dir="${work_dir}/profile" \
    --remote-debugging-port=0 \
    about:blank \
    >"${work_dir}/chromium.out" 2>"${work_dir}/chromium.log" &
browser_pid="$!"

attempt=0
while [ ! -s "${work_dir}/profile/DevToolsActivePort" ] && [ "${attempt}" -lt 200 ]; do
    if ! kill -0 "${browser_pid}" 2>/dev/null; then
        cat "${work_dir}/chromium.log" >&2
        exit 1
    fi
    attempt=$((attempt + 1))
    sleep 0.05
done
if [ ! -s "${work_dir}/profile/DevToolsActivePort" ]; then
    echo "Chromium DevTools endpoint did not start" >&2
    exit 1
fi
debug_port="$(sed -n '1p' "${work_dir}/profile/DevToolsActivePort")"

attempt=0
extension_id=""
while [ "${attempt}" -lt 200 ]; do
    curl -s "http://127.0.0.1:${debug_port}/json/list" >"${work_dir}/targets.json"
    extension_id="$(sed -n 's#.*chrome-extension://\([^/]*\)/js/background.js.*#\1#p' \
        "${work_dir}/targets.json" | head -n 1)"
    if [ -n "${extension_id}" ]; then
        break
    fi
    attempt=$((attempt + 1))
    sleep 0.05
done
if [ -z "${extension_id}" ]; then
    echo "editor service worker did not start" >&2
    cat "${work_dir}/targets.json" >&2
    cat "${work_dir}/chromium.log" >&2
    exit 1
fi

source_url="file://${work_dir}/original.md"
editor_url="chrome-extension://${extension_id}/editor.html?url=${source_url}"
curl -s -X PUT "http://127.0.0.1:${debug_port}/json/new?${editor_url}" >"${work_dir}/opened.json"

attempt=0
while [ "${attempt}" -lt 200 ]; do
    curl -s "http://127.0.0.1:${debug_port}/json/list" >"${work_dir}/targets.json"
    if grep -F '"title": "editor-scroll-e2e: pass"' "${work_dir}/targets.json" >/dev/null; then
        echo "Chromium editor E2E: scrolling, search, substitution, and original-file save pass"
        exit 0
    fi
    if grep -F '"title": "editor-scroll-e2e: fail:' "${work_dir}/targets.json" >/dev/null; then
        cat "${work_dir}/targets.json" >&2
        exit 1
    fi
    attempt=$((attempt + 1))
    sleep 0.05
done

cat "${work_dir}/opened.json" >&2
cat "${work_dir}/targets.json" >&2
cat "${work_dir}/chromium.log" >&2
echo "Chromium editor E2E timed out" >&2
exit 1
