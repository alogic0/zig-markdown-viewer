"""Exercise the extension's real tabs, worker and file navigation through zig-cdp."""
from http.server import BaseHTTPRequestHandler
from pathlib import Path
import shutil
import sys
import tempfile
import time
from urllib.parse import urlsplit

from protocol import HERE, allow_loopback, chrome, protocol
from zig_cdp import loopback

SITE = """<!doctype html><title>Original page</title><pre>example code</pre><button onclick="this.textContent='clicked'">site button</button>"""


def markdown(client, local):
    stats = dict(requests=[], privateNavigations=0, anonymousPolls=0)
    changed = False

    def fixture(action, _):
        nonlocal changed
        if action == 'change':
            changed = True
        elif action == 'stats':
            return stats
        else:
            raise ValueError(action)

    class Pages(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def respond(self, body, mime='text/plain; charset=utf-8', status=200, policy=None):
            self.send_response(status)
            self.send_header('Content-Type', mime)
            if policy:
                self.send_header('Content-Security-Policy', policy)
            self.end_headers()
            self.wfile.write(body.encode())

        def do_GET(self):
            path = urlsplit(self.path).path
            stats['requests'].append(path)
            if path == '/private.md':
                if 'signed_in=yes' in self.headers.get('Cookie', ''):
                    stats['privateNavigations'] += 1
                    self.respond('# Private Markdown')
                else:
                    stats['anonymousPolls'] += 1
                    self.respond(SITE, 'text/html')
            elif path == '/login.md':
                self.send_response(302)
                self.send_header('Location', '/page.md?login')
                self.end_headers()
            elif path in ('/page.md', '/denied.md') or (path == '/changing.md' and changed):
                self.respond(SITE, 'text/html; charset=utf-8', 200 if path == '/page.md' else 403,
                             "default-src 'none'; script-src 'unsafe-inline'")
            elif path == '/compact.html':
                self.respond(SITE, 'text/html')
            elif path == '/unicode.md':
                self.respond('# Café — 東京\r\n\r\nUnlabelled UTF-8.', 'text/plain')
            elif path == '/headings.md':
                self.respond('---\ntitle: Metadata\n---\n\n# Guide\n\n## Café\n\n#### Café\n\n###### Details\n\n~~~text\n# Example only\n~~~')
            elif path == '/data.md':
                self.respond('{"message":"raw data"}', 'application/json')
            else:
                mime = 'text/markdown' if path == '/typed.md' else 'text/plain'
                self.respond(SITE if path == '/markup.md' else '# Original Markdown\n\nAn inline <em>element</em>.',
                             mime + '; charset=utf-8', policy="style-src 'unsafe-inline'")

    with loopback(Pages) as host:
        config = dict(origin=host.rstrip('/'), localUrl=local.as_uri(), site=SITE)
        client.scenario('markdown-navigation', config, fixture)
        print('Chromium Markdown navigation, onboarding, recent documents, editor and shortcuts passed')


def targets(client, timeout=10):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        pages = client.call('Target.getTargets')['targetInfos']
        yield pages
        time.sleep(.05)
    raise TimeoutError(f'Unexpected Chromium targets: {[(p["title"], p["url"]) for p in pages]}')


def worker(pages):
    return next((p for p in pages if p['type'] == 'service_worker' and p['url'].endswith('/js/background.js')), None)


def source_viewer(client, temp):
    for filename, title in [('sample.html', 'Browser HTML Fixture'), ('sample.zig', 'sample.zig · Zig Markdown Viewer')]:
        url = (temp / filename).as_uri()
        client.call('Target.createTarget', dict(url=url))
        for pages in targets(client):
            if any(p['title'] == title for p in pages) and any(p['url'] == url for p in pages):
                break

    client.call('Target.createTarget', dict(url=(temp / 'sample.SH').as_uri() + '?raw=1'))
    stopped = False
    for pages in targets(client, 20):
        for page in pages:
            title = page['title']
            if title == 'Shell worker restart READY' and not stopped:
                client.call('Target.closeTarget', dict(targetId=worker(pages)['targetId']))
                stopped = True
            if title.startswith('Shell viewer E2E FAIL:'):
                raise AssertionError(title)
            if title == 'Shell viewer E2E PASS':
                assert stopped, 'Worker restart was skipped'
                print('Chromium source viewer, HTML editing and saving, isolated preview and worker restart passed')
                return


def run(assets, wasm, source, html):
    with tempfile.TemporaryDirectory() as tmp:
        temp = Path(tmp)
        extension = temp / 'extension'
        shutil.copytree(assets, extension)
        allow_loopback(extension)
        shutil.copyfile(wasm, extension / 'renderer.wasm')
        shutil.copyfile(source, temp / 'sample.zig')
        shutil.copyfile(html, temp / 'sample.html')
        (temp / 'sample.SH').write_text('#!/bin/sh\nprintf "Shell viewer fixture\\n"\n')
        local = temp / 'onboarding.md'
        local.write_text('# Local onboarding fixture\n')
        shutil.copyfile(HERE / 'worker-lifecycle-e2e.js', extension / 'js/worker-lifecycle-e2e.js')
        with (extension / 'js/background.js').open('a') as script:
            script.write("\nimportScripts('worker-lifecycle-e2e.js');\n")
        shutil.copyfile(HERE / 'source-shell-e2e.js', extension / 'source-shell-e2e.js')
        shell = extension / 'source.html'
        shell.write_text(shell.read_text().replace('</body>', '<script src="source-shell-e2e.js"></script></body>'))
        with chrome(temp / 'profile', extension) as port, protocol(port) as client:
            for pages in targets(client):
                if worker(pages):
                    break
            markdown(client, local)
            source_viewer(client, temp)


if __name__ == '__main__':
    run(*map(Path, sys.argv[1:]))
