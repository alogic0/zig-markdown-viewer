#!/bin/sh
set -eu

if [ "$#" -ne 4 ]; then
    echo "usage: run_chromium_source_e2e.sh EXTENSION_DIR RENDERER_WASM SOURCE_FILE HTML_FILE" >&2
    exit 2
fi

extension_dir="$1"
renderer_wasm="$2"
source_file="$3"
html_file="$4"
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
    echo "Chromium source-viewer integration test requires Chrome or Chromium; set CHROME_EXE" >&2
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
        rm -rf "${work_dir}" 2>/dev/null || true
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
node --input-type=module -e 'import { allowLoopback } from "./tests/browser/allow-loopback.mjs"; await allowLoopback(process.argv[1])' "${work_dir}/extension"
cp "${renderer_wasm}" "${work_dir}/extension/renderer.wasm"
cp "${source_file}" "${work_dir}/sample.zig"
cp "${html_file}" "${work_dir}/sample.html"
printf '#!/bin/sh\nprintf "Shell viewer fixture\\n"\n' >"${work_dir}/sample.SH"
cp "${source_file%/*}/worker-lifecycle-e2e.js" "${work_dir}/extension/js/worker-lifecycle-e2e.js"
printf "\nimportScripts('worker-lifecycle-e2e.js');\n" >>"${work_dir}/extension/js/background.js"
cp "${source_file%/*}/source-shell-e2e.js" "${work_dir}/extension/source-shell-e2e.js"
sed 's#</body>#<script src="source-shell-e2e.js"></script></body>#' \
    "${work_dir}/extension/source.html" >"${work_dir}/extension/source.html.tmp"
mv "${work_dir}/extension/source.html.tmp" "${work_dir}/extension/source.html"

"${browser}" \
    --headless=new \
    --no-sandbox \
    --disable-gpu \
    --disable-background-timer-throttling \
    --disable-renderer-backgrounding \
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
while [ "${attempt}" -lt 200 ]; do
    if curl -s "http://127.0.0.1:${debug_port}/json/list" | grep -F '/js/background.js' >/dev/null; then
        break
    fi
    attempt=$((attempt + 1))
    sleep 0.05
done
if [ "${attempt}" -eq 200 ]; then
    echo "source-viewer service worker did not start" >&2
    cat "${work_dir}/chromium.log" >&2
    exit 1
fi

html_url="file://${work_dir}/sample.html"
printf '# Local onboarding fixture\n' >"${work_dir}/onboarding.md"
node "${source_file%/*}/markdown-navigation-e2e.mjs" "${debug_port}" "${work_dir}/onboarding.md"
curl -s -X PUT "http://127.0.0.1:${debug_port}/json/new?${html_url}" >"${work_dir}/opened-html.json"

attempt=0
while [ "${attempt}" -lt 200 ]; do
    curl -s "http://127.0.0.1:${debug_port}/json/list" >"${work_dir}/targets.json"
    if grep -F '"title": "Browser HTML Fixture"' "${work_dir}/targets.json" >/dev/null &&
        grep -F "\"url\": \"${html_url}\"" "${work_dir}/targets.json" >/dev/null
    then
        break
    fi
    attempt=$((attempt + 1))
    sleep 0.05
done
if [ "${attempt}" -eq 200 ]; then
    cat "${work_dir}/opened-html.json" >&2
    cat "${work_dir}/targets.json" >&2
    cat "${work_dir}/chromium.log" >&2
    echo "local HTML file was intercepted instead of rendered by Chromium" >&2
    exit 1
fi

source_url="file://${work_dir}/sample.zig"
curl -s -X PUT "http://127.0.0.1:${debug_port}/json/new?${source_url}" >"${work_dir}/opened.json"

attempt=0
while [ "${attempt}" -lt 200 ]; do
    curl -s "http://127.0.0.1:${debug_port}/json/list" >"${work_dir}/targets.json"
    if grep -F '"title": "sample.zig · Zig Markdown Viewer"' "${work_dir}/targets.json" >/dev/null &&
        grep -F "\"url\": \"${source_url}\"" "${work_dir}/targets.json" >/dev/null
    then
        break
    fi
    attempt=$((attempt + 1))
    sleep 0.05
done
if [ "${attempt}" -eq 200 ]; then
    cat "${work_dir}/opened.json" >&2
    cat "${work_dir}/targets.json" >&2
    cat "${work_dir}/chromium.log" >&2
    exit 1
fi

worker_stopped=0
shell_url="file://${work_dir}/sample.SH?raw=1"
curl -s -X PUT "http://127.0.0.1:${debug_port}/json/new?${shell_url}" >"${work_dir}/opened-shell.json"
attempt=0
while [ "${attempt}" -lt 300 ]; do
    curl -s "http://127.0.0.1:${debug_port}/json/list" >"${work_dir}/targets.json"
    if [ "${worker_stopped}" -eq 0 ] && grep -F '"title": "Shell worker restart READY"' "${work_dir}/targets.json" >/dev/null; then
        worker_target="$(python3 -c 'import json,sys; print(next(t["id"] for t in json.load(open(sys.argv[1])) if t.get("url", "").endswith("/js/background.js")))' "${work_dir}/targets.json")"
        curl -s "http://127.0.0.1:${debug_port}/json/close/${worker_target}" >"${work_dir}/worker-stop.json"
        worker_stopped=1
    fi
    if grep -F '"title": "Shell viewer E2E PASS"' "${work_dir}/targets.json" >/dev/null; then
        break
    fi
    if grep -F 'Shell viewer E2E FAIL:' "${work_dir}/targets.json" >/dev/null; then
        cat "${work_dir}/targets.json" >&2
        exit 1
    fi
    attempt=$((attempt + 1))
    sleep 0.05
done
if [ "${attempt}" -eq 300 ]; then
    cat "${work_dir}/targets.json" >&2
    cat "${work_dir}/chromium.log" >&2
    echo "local shell file did not open in the source viewer" >&2
    exit 1
fi

echo "Chromium source viewer E2E: source viewing, popup HTML editing/saving, preview isolation, and context-menu persistence pass"
