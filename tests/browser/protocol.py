"""Drive browser-owned JS scenarios through the native zig-cdp test executable."""
from contextlib import contextmanager
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time

from zig_cdp import ROOT, serve

HERE = Path(__file__).resolve().parent


def allow_loopback(extension):
    # Only a disposable test copy can access our HTTP fixtures without a prompt.
    path = Path(extension) / 'manifest.json'
    manifest = json.loads(path.read_text())
    manifest['host_permissions'].append('http://127.0.0.1/*')
    path.write_text(json.dumps(manifest))


@contextmanager
def chrome(profile, extension=None):
    executable = os.environ.get('CHROME_EXE') or next(
        (shutil.which(name) for name in ('google-chrome', 'chromium', 'chromium-browser') if shutil.which(name)), None)
    if not executable:
        raise RuntimeError('Install Chromium or set CHROME_EXE')
    args = [executable, '--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking',
            '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
            '--remote-debugging-port=0', f'--user-data-dir={profile}']
    if extension:
        args += ['--disable-features=DisableLoadExtensionCommandLineSwitch,DisableDisableExtensionsExceptCommandLineSwitch',
                 f'--disable-extensions-except={extension}', f'--load-extension={extension}']
    with tempfile.TemporaryFile() as log, subprocess.Popen(args + ['about:blank'], stderr=log) as process:
        try:
            port_file = profile / 'DevToolsActivePort'
            for _ in range(300):
                if process.poll() is not None:
                    log.seek(0)
                    raise RuntimeError(log.read().decode(errors='replace')[-4000:])
                if port_file.exists() and port_file.stat().st_size:
                    yield int(port_file.read_text().splitlines()[0])
                    return
                time.sleep(.05)
            raise TimeoutError('Chrome did not start')
        finally:
            process.terminate()
            try:
                process.wait(5)
            except subprocess.TimeoutExpired:
                process.kill()


class ProtocolError(RuntimeError):
    """A command rejected by Chrome, surfaced to the calling scenario."""


class Protocol:
    """The Zig child owns framing, routing, event handling and deadlines."""
    def __init__(self, child):
        self.child = child

    def call(self, method, params=None, session=None):
        request = dict(method=method, params=json.dumps(params or {}), session=session)
        self.child.stdin.write((json.dumps(request) + '\n').encode())
        self.child.stdin.flush()
        length = self.child.stdout.readline()
        if not length:
            raise RuntimeError(f'zig-cdp disconnected on {method}')
        reply = json.loads(self.child.stdout.read(int(length)))
        if 'error' in reply:
            raise ProtocolError(f"{method}: {reply['error']['message']}")
        return reply['result']

    def evaluate(self, session, script):
        reply = self.call('Runtime.evaluate', dict(expression=script, awaitPromise=True, returnByValue=True), session)
        if 'exceptionDetails' in reply:
            raise RuntimeError(reply['exceptionDetails'])
        return reply['result'].get('value')

    def scenario(self, name, config, fixture=None):
        # The driver lives in a separate, trusted test tab. No HTTP endpoint
        # forwards CDP calls. Only this process communicates with the Zig child.
        with tempfile.TemporaryDirectory() as tmp, serve(tmp) as host:
            root = Path(tmp)
            (root / 'index.html').write_text('<!doctype html><meta charset=utf-8><title>Viewer test driver</title>')
            shutil.copyfile(HERE.parent / 'assert.js', root / 'assert.js')
            for module in [*HERE.glob('*-e2e.js'), HERE / 'driver.js']:
                shutil.copyfile(module, root / module.name)
            target = self.call('Target.createTarget', dict(url=host))['targetId']
            session = self.call('Target.attachToTarget', dict(targetId=target, flatten=True))['sessionId']
            try:
                for _ in range(200):
                    if self.evaluate(session, 'location.href') == host:
                        break
                    time.sleep(.02)
                else:
                    raise TimeoutError('Test driver did not load')
                script = f'import("./driver.js").then(m => m.start({json.dumps(name)}, {json.dumps(config)}))'
                while True:
                    step = self.evaluate(session, script)
                    if 'done' in step:
                        return step['done']
                    if 'method' in step:
                        try:
                            result = self.call(step['method'], step['params'], step.get('session'))
                        except ProtocolError as error:
                            script = 'globalThis.nextStep(null, ' + json.dumps(str(error)) + ')'
                            continue
                    else:
                        result = fixture(step['action'], step.get('value'))
                    script = 'globalThis.nextStep(' + json.dumps(result, ensure_ascii=False) + ')'
            finally:
                self.call('Target.closeTarget', dict(targetId=target))


@contextmanager
def protocol(port):
    executable = ROOT / 'zig-out/cdp/bin/viewer-test-cdp'
    if not executable.is_file():
        raise RuntimeError('Build the zig-cdp test tools with ./tools/build_cdp.sh first')
    with subprocess.Popen([executable, str(port)], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as child:
        try:
            yield Protocol(child)
        finally:
            child.stdin.close()
            try:
                child.wait(3)
            except subprocess.TimeoutExpired:
                child.terminate()
