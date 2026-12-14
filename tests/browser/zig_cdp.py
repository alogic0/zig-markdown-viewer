"""Owned Chrome tests use the alogic0/zig-cdp CLI and isolated temporary profiles."""

import json
import os
import shutil
import subprocess
import tempfile
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]


@contextmanager
def serve(directory):
    """Serve only a staged fixture tree on an ephemeral loopback port."""
    class Files(SimpleHTTPRequestHandler):
        def __init__(self, *args):
            super().__init__(*args, directory=str(directory))

        def log_message(self, *args):
            pass

    with loopback(Files) as host:
        yield host


@contextmanager
def loopback(handler):
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f'http://127.0.0.1:{server.server_port}/'
        finally:
            server.shutdown()
            thread.join()


class Browser:
    def __init__(self, executable, directory):
        self.directory = Path(directory)
        self.prefix = [executable, '--session', self.directory / 'session']

    def __call__(self, *args, stdin=None, timeout=30):
        process = subprocess.run([*self.prefix, *args], input=stdin, stdout=subprocess.PIPE,
                                 text=True, timeout=timeout + 5)
        if process.returncode:
            raise RuntimeError(f'zig-cdp {args[0]} failed: {process.stdout[:2500]}')
        reply = json.loads(process.stdout)
        if not reply['ok']:
            raise RuntimeError(reply)
        return reply['result']

    def evaluate(self, source, timeout=30):
        return self('eval', '--script', '-', '--timeout', str(timeout * 1000),
                    stdin=source, timeout=timeout)

    def check(self, expression):
        result = self.evaluate(expression)
        if result is not True:
            raise AssertionError(f'{expression} returned {result!r}')

    def viewport(self, width, *steps):
        sequence = {'version': 1, 'steps': [
            {'command': cmd, 'args': list(args)} for cmd, *args in steps
        ]}
        return self('sequence', '--emulate-viewport', f'{width}x840', '--file', '-',
                    stdin=json.dumps(sequence))['results']


@contextmanager
def browser(url):
    local = ROOT / 'zig-out/cdp/bin/zig-cdp'
    executable = (os.environ.get('ZIG_CDP') or (local if local.exists() else None) or
                  shutil.which('zig-cdp') or ROOT.parent / 'zig-cdp/zig-out/bin/zig-cdp')
    origin = urlsplit(url)
    with tempfile.TemporaryDirectory(prefix='viewer-cdp-') as tmp:
        page = Browser(executable, tmp)
        args = [*page.prefix, 'serve', '--allow', f'{origin.scheme}://{origin.netloc}']
        if os.environ.get('CHROME_EXE'):
            args += ['--browser', os.environ['CHROME_EXE']]
        with subprocess.Popen(args, stdout=subprocess.PIPE, text=True) as owner:
            try:
                ready = json.loads(owner.stdout.readline())
                if not ready.get('ready'):
                    raise RuntimeError(ready)
                page.version = ready['browser']
                yield page
            finally:
                if owner.poll() is None:
                    try:
                        page('close')
                        owner.wait(10)
                    finally:
                        if owner.poll() is None:
                            owner.terminate()
