"""Check downloads and real Chromium print output in a disposable viewer profile."""
import base64
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

from protocol import HERE, allow_loopback, chrome, protocol
from zig_cdp import serve


def downloaded(path):
    for _ in range(300):
        if path.is_file():
            return path
        time.sleep(.05)
    raise TimeoutError(f'Missing download {path.name}')


def verify_docx(path, source):
    subprocess.run([sys.executable, HERE / 'check_docx.py', path, source], check=True)


def run(assets, wasm, output):
    if not shutil.which('pdftotext'):
        raise RuntimeError('Install Poppler pdftotext')
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        temp = Path(tmp)
        extension = temp / 'extension'
        shutil.copytree(assets, extension)
        shutil.copyfile(wasm, extension / 'renderer.wasm')
        allow_loopback(extension)
        # Capture the print call in the isolated world. The PDF check runs separately.
        with (extension / 'js/content.js').open('a') as script:
            script.write("""
                window.print = () => {
                  const data = document.documentElement.dataset;
                  data.printedView = document.querySelector('#zig-md-document .zig-md-raw') ? 'raw' : 'rendered';
                  data.menuOpenAtPrint = document.querySelector('#zig-md-downloads').matches(':popover-open');
                };
            """)
        web = temp / 'web'
        web.mkdir()
        shutil.copyfile(HERE.parent / 'fixtures/editable-docx.md', web / 'Café & notes.md')
        readings = '2026-12-01\tok\t1.02\t3.04\t5.06\t7.08\n' * 42000
        (web / 'readings.md').write_text('~~~\n' + readings + 'EndOfReadings\n~~~')
        with serve(web) as url, chrome(temp / 'profile', extension) as port, protocol(port) as client:
            def fixture(action, value):
                if action == 'markdown':
                    (web / 'print.md').write_text(value)
                elif action == 'word':
                    file = downloaded(temp / 'Café & notes.docx')
                    saved = output / 'editable.docx'
                    if value['raw']:
                        assert file.read_bytes() == saved.read_bytes(), 'Raw mode changed the OOXML package'
                    else:
                        verify_docx(file, value['docxUrl'])
                        shutil.copyfile(file, saved)
                    file.unlink()
                elif action == 'large':
                    verify_docx(downloaded(temp / 'readings.docx'), '--large')
                elif action == 'text':
                    file = downloaded(temp / 'print.txt')
                    text = file.read_text()
                    file.unlink()
                    return text
                elif action == 'html':
                    downloaded(temp / 'print.html')
                elif action == 'pdf':
                    assert value['name'] in ('viewer', 'standalone')
                    options = dict(paperWidth=8.5, paperHeight=11, marginTop=.5, marginBottom=.5,
                                   marginLeft=.5, marginRight=.5, displayHeaderFooter=False)
                    pdf = base64.b64decode(client.call('Page.printToPDF', options, value['sessionId'])['data'])
                    (output / f"{value['name']}.pdf").write_bytes(pdf)
                    return subprocess.check_output(['pdftotext', '-layout', '-', '-'], input=pdf).decode()
                else:
                    raise ValueError(action)

            config = dict(viewer=url + 'print.md', exported=(temp / 'print.html').as_uri(), temporary=tmp)
            pages = client.scenario('print', config, fixture)
            print(f"Verified Word, text and HTML downloads, viewer ({pages['viewer']} pages) "
                  f"and standalone ({pages['standalone']} pages) PDFs in {output}")


if __name__ == '__main__':
    run(*map(Path, sys.argv[1:]))
