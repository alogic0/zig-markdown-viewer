#!/bin/sh
set -eu

if [ "$#" -ne 5 ]; then
    echo "usage: run_chromium_migration_benchmark.sh EXTENSION_DIR RENDERER_WASM HARNESS_HTML FIXTURES_JS OUTPUT_JSON" >&2
    exit 2
fi

extension_dir="$1"
renderer_wasm="$2"
harness_html="$3"
fixtures_js="$4"
metrics_output="$5"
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
    echo "Chromium visual-math integration test requires Chrome or Chromium; set CHROME_EXE" >&2
    exit 1
fi

work_dir="$(mktemp -d)"
browser_pid=""
sampler_pid=""
cleanup() {
    if [ -n "${sampler_pid}" ]; then
        kill "${sampler_pid}" 2>/dev/null || true
        wait "${sampler_pid}" 2>/dev/null || true
    fi
    if [ -n "${browser_pid}" ]; then
        kill "${browser_pid}" 2>/dev/null || true
        wait "${browser_pid}" 2>/dev/null || true
    fi
    cleanup_attempt=0
    while [ -e "${work_dir}" ] && [ "${cleanup_attempt}" -lt 100 ]; do
        python3 - "${work_dir}" <<'PY_CLEANUP'
import os, subprocess, sys
for root, directories, files in os.walk(sys.argv[1], topdown=False):
    paths = [os.path.join(root, name) for name in files]
    paths += [os.path.join(root, name) for name in directories if os.path.islink(os.path.join(root, name))]
    if paths: subprocess.run(['rm', *paths], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try: os.rmdir(root)
    except OSError: pass
PY_CLEANUP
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

cp -R "${extension_dir}/." "${work_dir}/"
cp "${renderer_wasm}" "${work_dir}/renderer.wasm"
cp "${harness_html}" "${work_dir}/visual-math-e2e.html"
cp "${fixtures_js}" "${work_dir}/benchmark_fixtures.js"
sed 's|chrome-extension://__MSG_@@extension_id__/css/fonts/ZigMathSTIX.woff2|./fonts/ZigMathSTIX.woff2|' \
    "${work_dir}/css/math.css" >"${work_dir}/css/math-harness.css"
sed 's|href="css/math.css"|href="css/math-harness.css"|' \
    "${work_dir}/visual-math-e2e.html" >"${work_dir}/visual-math-e2e.html.tmp"
mv "${work_dir}/visual-math-e2e.html.tmp" "${work_dir}/visual-math-e2e.html"

"${browser}" \
    --headless=new \
    --no-sandbox \
    --disable-gpu \
    --disable-background-networking \
    --allow-file-access-from-files \
    --no-first-run \
    --window-size=1280,900 \
    --user-data-dir="${work_dir}/profile" \
    --remote-debugging-port=0 \
    "file://${work_dir}/visual-math-e2e.html" \
    >"${work_dir}/chromium.out" 2>"${work_dir}/chromium.log" &
browser_pid="$!"
python3 "$(dirname "$0")/sample_browser_memory.py" "${browser_pid}" "${work_dir}/memory.json" &
sampler_pid="$!"

attempt=0
while [ ! -s "${work_dir}/profile/DevToolsActivePort" ] && [ "${attempt}" -lt 200 ]; do
    if ! kill -0 "${browser_pid}" 2>/dev/null; then
        printf '%s\n' \
            '::error title=Chromium visual-math process::Chromium exited before its DevTools endpoint started.' >&2
        "${browser}" --version >&2 || true
        cat "${work_dir}/chromium.log" >&2
        exit 1
    fi
    attempt=$((attempt + 1))
    sleep 0.05
done
if [ ! -s "${work_dir}/profile/DevToolsActivePort" ]; then
    printf '%s\n' \
        '::error title=Chromium visual-math process::Chromium DevTools endpoint did not start.' >&2
    "${browser}" --version >&2 || true
    cat "${work_dir}/chromium.log" >&2
    exit 1
fi
debug_port="$(sed -n '1p' "${work_dir}/profile/DevToolsActivePort")"

attempt=0
while [ "${attempt}" -lt 1200 ]; do
    if ! kill -0 "${browser_pid}" 2>/dev/null; then
        printf '%s\n' \
            '::error title=Chromium visual-math process::Chromium exited before the harness completed.' >&2
        "${browser}" --version >&2 || true
        cat "${work_dir}/chromium.log" >&2
        exit 1
    fi
    curl -s "http://127.0.0.1:${debug_port}/json/list" >"${work_dir}/targets.json" || true
    if grep -F '"title": "Zig migration metrics:' "${work_dir}/targets.json" >/dev/null; then
        kill "${sampler_pid}"
        wait "${sampler_pid}"
        sampler_pid=""
        python3 - "${work_dir}/targets.json" "${metrics_output}" "${browser_pid}" "${work_dir}/memory.json" "${work_dir}" <<'PY_METRICS'
import base64, json, pathlib, sys
prefix = 'Zig migration metrics: '
title = next(t['title'] for t in json.load(open(sys.argv[1])) if t['title'].startswith(prefix))
result = json.loads(base64.b64decode(title[len(prefix):]))
staged = pathlib.Path(sys.argv[5])
result['version'] = json.loads((staged / 'manifest.json').read_text())['version']
result['wasm_bytes'] = (staged / 'renderer.wasm').stat().st_size
result['app_wasm_bytes'] = (staged / 'app.wasm').stat().st_size
result['browser_process_memory_samples'] = json.load(open(sys.argv[4]))
pending = [int(sys.argv[3])]
rss = hwm = processes = 0
while pending:
    pid = pending.pop()
    try:
        pending.extend(map(int, pathlib.Path(f'/proc/{pid}/task/{pid}/children').read_text().split()))
        status = dict(line.split(':', 1) for line in pathlib.Path(f'/proc/{pid}/status').read_text().splitlines())
        rss += int(status.get('VmRSS', '0').split()[0]) * 1024
        hwm += int(status.get('VmHWM', '0').split()[0]) * 1024
        processes += 1
    except (FileNotFoundError, ProcessLookupError): pass
result['browser_process_family'] = {'processes': processes, 'resident_bytes_at_end': rss, 'sum_live_process_high_water_bytes': hwm,
    'note': 'Linux /proc for the isolated browser family. Sum of live-process high-water marks is not simultaneous peak RSS; exited processes are excluded.'}
pathlib.Path(sys.argv[2]).write_text(json.dumps(result, indent=2) + '\n')
PY_METRICS
        echo "Chromium migration measurements written to ${metrics_output}"
        exit 0
    fi
    if grep -F '"title": "Zig math E2E FAIL:' "${work_dir}/targets.json" >/dev/null; then
        e2e_error="$(sed -n 's/^[[:space:]]*"title": "Zig math E2E FAIL: \(.*\)",$/\1/p' "${work_dir}/targets.json" | sed -n '1p')"
        printf '::error title=Chromium visual-math assertion::%s\n' "${e2e_error}" >&2
        "${browser}" --version >&2 || true
        cat "${work_dir}/targets.json" >&2
        cat "${work_dir}/chromium.log" >&2
        exit 1
    fi
    attempt=$((attempt + 1))
    sleep 0.05
done

target_title="$(sed -n 's/^[[:space:]]*"title": "\(Zig math E2E [^"]*\)",$/\1/p' "${work_dir}/targets.json" | sed -n '1p')"
if [ -z "${target_title}" ]; then
    target_title="no visual-math page target"
fi
printf '::error title=Chromium visual-math timeout::The harness did not complete within 60 seconds; last phase: %s.\n' \
    "${target_title}" >&2
"${browser}" --version >&2 || true
cat "${work_dir}/targets.json" >&2
cat "${work_dir}/chromium.log" >&2
exit 1
