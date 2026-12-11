// Test-only Chromium owner. Rendering and SVG policy execute in the packaged WASM.
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join, extname, sep } from 'node:path';

const [assetsArg, wasmArg, harnessArg, sourceArg, reportArg = 'zig-out/diagram-e2e.json'] = process.argv.slice(2);
if (!sourceArg) throw Error('usage: node run_chromium_diagrams.mjs EXTENSION_DIR RENDERER_WASM HARNESS_HTML SOURCE_MD [REPORT]');
const assets = resolve(assetsArg);
const manifest = await readFile(new URL('../build.zig.zon', import.meta.url), 'utf8');
const enginePackage = manifest.match(/\.mermaid_viewer\s*=\s*\.\{[\s\S]*?\.hash\s*=\s*"([^"]+)"/)?.[1];
if (!enginePackage) throw Error('diagram package pin is missing from build.zig.zon');
const special = new Map([['/renderer.wasm', resolve(wasmArg)], ['/diagrams-e2e.html', resolve(harnessArg)], ['/fixture.md', resolve(sourceArg)]]);
const mime = { '.wasm': 'application/wasm', '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.md': 'text/plain', '.woff2': 'font/woff2' };
const server = createServer(async (request, response) => {
  try {
    const path = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    const file = special.get(path) || resolve(assets, '.' + path);
    if (!special.has(path) && !file.startsWith(assets + sep)) throw Error('path outside fixture');
    const bytes = await readFile(file);
    response.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    response.end(bytes);
  } catch { response.writeHead(404); response.end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;
const temporary = await mkdtemp(join(tmpdir(), 'zig-markdown-diagrams-'));
const delay = milliseconds => new Promise(done => setTimeout(done, milliseconds));
let browser, socket;
try {
  let executable = process.env.CHROME_EXE;
  if (!executable) {
    for (const candidate of ['google-chrome', 'chromium', 'chromium-browser']) {
      if (spawnSync(candidate, ['--version'], { stdio: 'ignore' }).status === 0) { executable = candidate; break; }
    }
  }
  if (!executable) throw Error('Chromium diagram checks require Chrome/Chromium or CHROME_EXE');
  let log = '';
  browser = spawn(executable, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-background-networking', '--no-first-run', `--user-data-dir=${temporary}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  browser.stderr.on('data', bytes => { log = (log + bytes).slice(-16384); });
  browser.on('error', error => { log += String(error); });
  let port;
  for (let i = 0; i < 300; i++) {
    try { port = (await readFile(join(temporary, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; } catch {}
    if (browser.exitCode !== null) throw Error(`Chromium exited: ${log}`);
    await delay(50);
  }
  if (!port) throw Error(`Chromium did not start: ${log}`);
  const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then(r => r.json());
  socket = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((done, reject) => { socket.addEventListener('open', done, { once: true }); socket.addEventListener('error', reject, { once: true }); });
  let sequence = 0;
  const pending = new Map();
  const browserErrors = [];
  socket.addEventListener('message', message => {
    const reply = JSON.parse(message.data);
    if (!reply.id) {
      if (reply.method === 'Runtime.exceptionThrown') browserErrors.push(reply.params.exceptionDetails);
      return;
    }
    const waiter = pending.get(reply.id);
    if (!waiter) return;
    clearTimeout(waiter.timeout); pending.delete(reply.id);
    if (reply.error) waiter.reject(Error(JSON.stringify(reply.error))); else waiter.resolve(reply.result);
  });
  const command = (method, params = {}) => new Promise((done, reject) => {
    const id = ++sequence;
    const timeout = setTimeout(() => { pending.delete(id); reject(Error(`CDP timeout: ${method}`)); }, 30000);
    pending.set(id, { resolve: done, reject, timeout }); socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  async function checkDiagramMarkerColors() {
    const colors = await evaluate(`(() => {
      const style = suffix => getComputedStyle(document.querySelector('circle.zig-diagram-state-' + suffix));
      const start = style('start').fill, dot = style('end-dot').fill, end = style('end');
      const zero = getComputedStyle(document.querySelector('circle.zig-diagram-er-zero'));
      const forced = matchMedia('(forced-colors: active)').matches, print = matchMedia('print').matches;
      const probe = document.body.appendChild(document.createElement('span'));
      probe.style.color = forced ? 'CanvasText' : print ? '#333' : 'var(--zig-md-muted)';
      const ink = getComputedStyle(probe).color;
      probe.style.color = forced ? 'Canvas' : print ? 'white' : 'var(--zig-md-surface-raised)';
      const paper = getComputedStyle(probe).color;
      probe.remove();
      return { start, dot, stroke: end.stroke, fill: end.fill, zeroInk: zero.stroke, zeroFill: zero.fill, ink, paper };
    })()`);
    if (colors.start !== colors.ink || colors.dot !== colors.ink || colors.stroke !== colors.ink ||
      colors.fill !== colors.paper || colors.fill === colors.stroke || colors.zeroInk !== colors.ink ||
      colors.zeroFill !== colors.paper) throw Error('Diagram marker colors: ' + JSON.stringify(colors));
  }
  async function checkAlertContrast(theme) {
    const ratios = await evaluate(`(() => {
      document.documentElement.dataset.zigMarkdownTheme = ${JSON.stringify(theme)};
      const title = document.querySelector('.zig-md-alert-title');
      if (!title?.checkVisibility()) throw Error('Alert title is hidden');
      const canvas = document.createElement('canvas').getContext('2d');
      function luminance(color) {
        canvas.fillStyle = color;
        canvas.fillRect(0, 0, 1, 1);
        const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data;
        function linear(channel) {
          const value = channel / 255;
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        }
        return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
      }
      let surface = title;
      while (surface.parentElement && getComputedStyle(surface).backgroundColor === 'rgba(0, 0, 0, 0)') surface = surface.parentElement;
      const quote = title.closest('blockquote');
      const original = quote.className;
      const ratios = {};
      for (const kind of ['note', 'tip', 'important', 'warning', 'caution']) {
        quote.className = 'zig-md-alert zig-md-alert-' + kind;
        const background = luminance(getComputedStyle(surface).backgroundColor);
        const text = luminance(getComputedStyle(title).color);
        ratios[kind] = (Math.max(background, text) + 0.05) / (Math.min(background, text) + 0.05);
      }
      quote.className = original;
      return ratios;
    })()`);
    for (const [kind, ratio] of Object.entries(ratios)) {
      if (ratio < 4.5) throw Error(`${kind} title contrast is ${ratio.toFixed(2)}:1 in the ${theme} theme`);
    }
  }
  await command('Page.enable');
  await command('Runtime.enable');
  await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const reports = [];
  for (const viewport of [{ name: 'desktop', width: 1280, height: 900 }, { name: 'mobile', width: 390, height: 844 }]) {
    browserErrors.length = 0;
    await command('Emulation.setDeviceMetricsOverride', { width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: false });
    const url = `${origin}/diagrams-e2e.html?viewport=${viewport.name}`;
    await command('Page.navigate', { url });
    let result;
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      result = await evaluate(`location.href === ${JSON.stringify(url)} ? globalThis.diagramResult || null : null`);
      if (result) break;
      if (browserErrors.length) throw Error(JSON.stringify(browserErrors));
      await delay(50);
    }
    if (!result?.passed) throw Error(`${viewport.name}: ${JSON.stringify({ result, browserErrors })}`);
    if (viewport.name === 'mobile') {
      const focused = await evaluate(`(() => {
        const container = [...document.querySelectorAll('.zig-diagram-container')].find(node => node.scrollWidth > node.clientWidth);
        if (!container) return false;
        container.scrollLeft = 0; container.focus();
        return document.activeElement === container;
      })()`);
      if (!focused) throw Error('wide diagram cannot receive native keyboard focus');
      await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
      await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
      await delay(200);
      const scrolled = await evaluate(`(() => { const node = document.activeElement; const moved = node.scrollLeft > 0; node.scrollLeft = 0; node.blur(); window.scrollTo(0,0); return moved; })()`);
      if (!scrolled) throw Error('wide diagram cannot scroll with the keyboard');
      result.keyboardScroll = true;
    }
    const scrollbar = await evaluate("getComputedStyle(document.documentElement).scrollbarColor");
    if (scrollbar === 'auto') throw Error('global scrollbar theme is missing');
    await checkAlertContrast('dark');
    await checkDiagramMarkerColors();
    await checkAlertContrast('light');
    await checkDiagramMarkerColors();
    await command('Emulation.setEmulatedMedia', { media: 'print' });
    if (!await evaluate("getComputedStyle(document.querySelector('.zig-diagram-container')).overflowX === 'visible'")) throw Error('print clips diagram overflow');
    await checkAlertContrast('light');
    await checkDiagramMarkerColors();
    await command('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
    if (!await evaluate(`(() => {
      const probe = document.createElement('span'); probe.style.color = 'CanvasText'; document.body.append(probe);
      const ink = getComputedStyle(probe).color; probe.style.color = 'Canvas'; const paper = getComputedStyle(probe).color; probe.remove();
      const root = document.documentElement, previous = root.dataset.zigMarkdownTheme;
      let valid = true;
      for (const theme of ['light', 'dark']) {
        root.dataset.zigMarkdownTheme = theme;
        const note = getComputedStyle(document.querySelector('.zig-diagram-note-box'));
        valid = valid && getComputedStyle(document.querySelector('.zig-diagram-label')).fill === ink && note.fill === paper && note.stroke === ink && getComputedStyle(root).scrollbarColor === 'auto';
      }
      root.dataset.zigMarkdownTheme = previous; return valid;
    })()`)) throw Error('forced colors lost system ink or scrollbar behavior');
    await checkDiagramMarkerColors();
    await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    result.printAndForcedColors = true;
    reports.push({ viewport, ...result });
    const shot = await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await mkdir(resolve(reportArg, '..'), { recursive: true });
    await writeFile(resolve(reportArg, '..', `diagrams-${viewport.name}.png`), Buffer.from(shot.data, 'base64'));
    await evaluate("document.documentElement.dataset.zigMarkdownTheme = 'dark'");
    const darkShot = await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(resolve(reportArg, '..', `diagrams-${viewport.name}-dark.png`), Buffer.from(darkShot.data, 'base64'));
  }
  const version = await command('Browser.getVersion');
  await writeFile(reportArg, JSON.stringify({ browser: version.product, enginePackage, reports }, null, 2) + '\n');
  process.stdout.write(`Chromium diagram qualification: ${reports.length} viewports passed\n`);
} finally {
  socket?.close();
  if (browser && browser.exitCode === null) {
    const exited = new Promise(done => browser.once('exit', done));
    browser.kill('SIGTERM');
    await Promise.race([exited, delay(3000)]);
    if (browser.exitCode === null) { browser.kill('SIGKILL'); await exited; }
  }
  await new Promise(done => server.close(done));
  await rm(temporary, { recursive: true, maxRetries: 20, retryDelay: 100 });
}
