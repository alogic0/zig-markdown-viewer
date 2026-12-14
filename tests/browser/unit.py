"""Load ES module tests and the real Wasm binaries in Chromium via zig-cdp."""
import json
import platform
import shutil
import sys
import tempfile
from pathlib import Path

from zig_cdp import ROOT, browser, serve


def stage(directory):
    # Never expose the repository root or its .git directory to the test server.
    for name in ('extension', 'tests/fixtures', 'docs/images/store'):
        shutil.copytree(ROOT / name, directory / name)
    for name in ('tests/*.js', 'docs/CHROME_WEB_STORE.md', 'zig-out/extension/*.wasm',
                 'tools/benchmark_fixtures.js', 'tools/benchmark_wasm.js', 'site/playground.js'):
        for source in ROOT.glob(name):
            target = directory / source.relative_to(ROOT)
            target.parent.mkdir(exist_ok=True, parents=True)
            shutil.copyfile(source, target)
    (directory / 'index.html').write_text('<!doctype html><meta charset=utf-8><title>Viewer tests</title>')


def run(page, directory, suites):
    scripts = sorted((directory / 'extension/js').glob('*.js')) + [directory / 'site/playground.js']
    for script in scripts:
        # Parse scripts without executing entry points that require extension APIs.
        page.evaluate('new Function(' + json.dumps(script.read_text()) + '); true')
    total = 0
    failures = []
    for name in suites:
        report = page.evaluate('import("./tests/suite.js").then(s => s.run(' + json.dumps(name) + '))', timeout=110)
        print(f"{name}: {report['passed']} passed")
        for note in report['diagnostics']:
            print('  ' + note)
        failures.extend(report['errors'])
        total += report['passed']
    if failures:
        sys.exit('\n'.join(failures))
    print(f'{total} tests and {len(scripts)} scripts passed in {page.version} via zig-cdp')


def benchmark(page, directory):
    scripts = (directory / 'extension/js').glob('*.js')
    page.evaluate((directory / "tools/benchmark_fixtures.js").read_text() + "\ntrue")
    result = page.evaluate('import("./tools/benchmark_wasm.js").then(m => m.measure())', timeout=120)
    result.update(runtime=page.version, platform=platform.platform(), cpu=platform.processor() or platform.machine(),
                  js_bytes=sum(path.stat().st_size for path in scripts))
    print(json.dumps(result, indent=2))


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        stage(folder)
        with serve(folder) as origin, browser(origin) as chrome:
            chrome('open', origin)
            if sys.argv[1:] == ['--benchmark']:
                benchmark(chrome, folder)
            else:
                run(chrome, folder, sys.argv[1:] or sorted(f.name for f in (folder / 'tests').glob('*.test.js')))
