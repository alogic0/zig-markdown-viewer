"""Exercise a local build or the deployed playground in an owned zig-cdp session."""
import base64
import json
import re
import subprocess
import sys
import zipfile
from contextlib import nullcontext
from urllib.parse import urljoin

from zig_cdp import ROOT, browser, serve


def check_site(page, url):
    page('open', url + '?utm_source=ziggit')
    page('wait', '!!document.querySelector("#indicator.ready")')
    page.evaluate("document.documentElement.style.scrollBehavior='auto'; true")
    page.evaluate('Promise.all([document.fonts.ready, document.querySelector(".intro img").decode()]).then(() => true)')
    for selector, attr, name in [
        ('link[rel=icon][type="image/svg+xml"]', 'href', 'favicon.svg'),
        ('link[rel=icon][type="image/png"]', 'href', 'icon32.png'),
        ('.brand img', 'src', 'icon128.png'),
    ]:
        src = page.evaluate(f'document.querySelector({json.dumps(selector)}).getAttribute("{attr}")')
        assert src == 'icons/' + name, src
        data = page.evaluate(f'fetch("{src}").then(r => r.arrayBuffer()).then(b => btoa(String.fromCharCode(...new Uint8Array(b))))')
        assert base64.b64decode(data) == (ROOT / 'extension' / src).read_bytes()
    favicon = (ROOT / 'extension/icons/favicon.svg').read_text()
    brand = re.search(r'<rect\b[^>]*fill="([^"]+)"', favicon)[1]
    assert page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--brand').trim()") == brand
    page.check("""document.querySelector('meta[property="og:image"]').content ===
        new URL(document.querySelector('.intro img').getAttribute('src'), document.querySelector('link[rel=canonical]').href).href""")
    page.check("""document.querySelectorAll('.install').length === 2 && [...document.querySelectorAll('.install')].every(link => {
        const dest = new URL(link.href);
        return dest.host === 'chromewebstore.google.com' && dest.pathname.endsWith('/iailjfihfppidhdaclkhgjihgnkafkdd')
            && dest.searchParams.get('utm_source') === 'ziggit';
    })""")
    dark = """document.documentElement.dataset.zigMarkdownTheme === 'dark' &&
              getComputedStyle(document.body).backgroundColor === 'rgb(18, 18, 18)'"""
    page.check(dark)
    page.check("""getComputedStyle(document.documentElement).colorScheme === 'dark' &&
        document.querySelector('meta[name=theme-color]').content === '#121212' &&
        getComputedStyle(document.querySelector('.toolbar')).backgroundColor === 'rgb(22, 27, 34)'""")
    layout = """[...document.querySelectorAll('html,.toolbar,.examples,.wrap:not(.intro)')].every(e => e.scrollWidth <= e.clientWidth + 1)"""
    for width in (320, 375, 390, 700, 720, 820, 1024, 1440):
        assert page.viewport(width, ('eval', layout)) == [True], f'Overflow at {width}px'

    original = page.evaluate('document.querySelector("#input").value')
    preview = """['math','svg','table'].every(s => document.querySelector('#zig-md-document '+s))"""
    page.check(preview)
    requests = "performance.getEntriesByType('resource').length"
    before = page.evaluate(requests)
    edit = '# My field notes\n\n**Telescope**\n\n![Moon](https://example.org/moon.png)'
    page('fill', '#input', edit)
    page.check("""document.querySelector('#zig-md-document h1').innerText.endsWith('My field notes') &&
        document.querySelector('#zig-md-document strong').innerText === 'Telescope' && !document.querySelector('#zig-md-document img')""")
    for name, selector, count in [('math', 'math', 2), ('code', 'pre code .syntax-keyword', 1), ('diagrams', 'svg', 2)]:
        page('click', f'[data-example={name}]')
        page.check(f'document.querySelectorAll("#zig-md-document {selector}").length >= {count}')
    page('click', '[data-example=notes]')
    assert page.evaluate('document.querySelector("#input").value') == edit
    page('click', '#reset')
    assert page.evaluate('document.querySelector("#input").value') == original
    page('click', '#copy-source')
    page('wait', 'document.querySelector("#message").textContent === "Markdown copied"', '--timeout', '2000')
    page.evaluate('document.querySelector("#input").focus(); document.querySelector("#input").select(); true')
    page('press', 'Backspace')
    page.check('document.querySelector("#input").value === ""')
    page('press', 'Control+v')
    assert page.evaluate('document.querySelector("#input").value') == original
    page('click', '#expand-demo')
    page.check('getComputedStyle(document.querySelector(".expanded")).backgroundColor === "rgb(18, 18, 18)"')
    page('press', 'Escape')
    page.check('document.querySelector("#expand-demo").getAttribute("aria-pressed") === "false"')
    assert page.evaluate(requests) == before, 'Editing triggered a request'

    def download(ext):
        page('click', '#export')
        dest = page.directory / ('field-notes.' + ext)
        result = page('download', f'[data-format={ext}]', dest)
        assert result['filename'] == dest.name
        return dest

    assert download('md').read_text() == original
    with zipfile.ZipFile(download('docx')) as archive:
        doc = archive.read('word/document.xml')
        assert b'A moon in orbit' in doc and b'<w:tbl>' in doc
    html = download('html').read_text()
    # Load the saved document in a blank tab with no base URL or HTTP dependencies.
    page('new-tab')
    page('content', html)
    page.check(dark)
    page.check(preview)
    page.check("!!document.querySelector('#zig-md-toc nav a')")
    page.check("!performance.getEntriesByType('resource').some(r => /^https?:/.test(r.name))")
    page('close-tab')

    result = page.viewport(375,
        ('click', '[data-open=export]'), ('eval', 'getComputedStyle(document.querySelector("#formats")).backgroundColor'),
        ('press', 'Escape'), ('eval', 'document.querySelector("#formats").hidden'),
        ('click', '[data-open=math]'), ('eval', 'document.querySelectorAll("#zig-md-document math").length >= 2'),
        ('click', 'details:last-of-type summary'), ('eval', 'document.querySelector("details:last-of-type").open'))
    assert result[1::2] == ['rgb(22, 27, 34)', True, True, True], result
    for path in ('privacy.html', 'license.html'):
        page.check(f'!!document.querySelector(\'a[href="{path}"]\')')
        page('open', urljoin(url, path))
        page.check(dark)
        page.check("""!!document.querySelector('#zig-md-document h1') && !!document.querySelector('a[href="./"]')""")
        page('open', url + '?utm_source=unknown')
        page('wait', '!!document.querySelector("#indicator.ready")')
    assert page.evaluate('document.querySelector("#input").value') == original
    page.check('new URL(document.querySelector(".install").href).searchParams.get("utm_source") === "project_site"')


def run(url):
    with browser(url) as page:
        tab = page('tabs')[0]['id']
        log = page.directory / 'events.jsonl'
        with subprocess.Popen([*page.prefix, 'observe', '--events', 'network,exceptions', '--tab', tab,
                               '--duration', '90000', '--out', log], stdout=subprocess.PIPE, text=True) as observer:
            try:
                assert json.loads(observer.stdout.readline())['ready']
                check_site(page, url)
                assert observer.poll() is None
            finally:
                observer.terminate()
        events = [json.loads(line) for line in log.read_text().splitlines()]
        assert any(e['kind'] == 'response' for e in events)
        for event in events:
            assert event['kind'] != 'exception' and event['data'].get('status', 0) < 400, event
        print(f"{page.version} via zig-cdp: playground checks passed at {url}")


if __name__ == '__main__':
    location = nullcontext(sys.argv[1]) if len(sys.argv) > 1 else serve(ROOT / 'zig-out/site')
    with location as url:
        run(url)
