"""Check diagram layout and color modes with the packaged rendering modules."""
import base64
import json
from pathlib import Path
import re
import shutil
import sys
import tempfile

from protocol import chrome, protocol
from zig_cdp import ROOT, serve


def run(assets, wasm, harness, source, report=ROOT / 'zig-out/diagram-e2e.json'):
    manifest = (ROOT / 'build.zig.zon').read_text()
    package = re.search(r'\.mermaid_viewer\s*=\s*\.\{[\s\S]*?\.hash\s*=\s*"([^"]+)"', manifest)[1]
    report.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        temp = Path(tmp)
        directory = temp / 'extension'
        shutil.copytree(assets, directory)
        for name, file in [('renderer.wasm', wasm), ('diagrams-e2e.html', harness), ('fixture.md', source)]:
            shutil.copyfile(file, directory / name)
        with serve(directory) as url, chrome(temp / 'profile') as port, protocol(port) as client:
            def capture(action, value):
                assert action == 'screenshot' and value['name'] in ('mobile', 'desktop', 'mobile-dark', 'desktop-dark')
                image = client.call('Page.captureScreenshot', dict(format='png', captureBeyondViewport=False),
                                    value['sessionId'])
                (report.parent / f"diagrams-{value['name']}.png").write_bytes(base64.b64decode(image['data']))

            results = client.scenario('diagrams', {'origin': url.rstrip('/')}, capture)
            record = dict(browser=client.call('Browser.getVersion')['product'], enginePackage=package, reports=results)
            report.write_text(json.dumps(record, indent=2) + '\n')
            print(f'Chromium diagram qualification: {len(results)} viewports passed')


if __name__ == '__main__':
    run(*map(Path, sys.argv[1:]))
