import { allowLoopback } from './allow-loopback.mjs';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { access, appendFile, copyFile, cp, mkdir, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [assets, wasm, outputDir] = process.argv.slice(2);
const browserName = process.env.CHROME_EXE || ['google-chrome', 'chromium', 'chromium-browser']
  .find(name => spawnSync(name, ['--version'], { stdio: 'ignore' }).status === 0);
assert.ok(browserName, 'Install Chromium or set CHROME_EXE');
assert.equal(spawnSync('pdftotext', ['-v'], { stdio: 'ignore' }).status, 0, 'Install Poppler pdftotext');

const lines = Array.from({ length: 100 }, (_, i) => 'CodeLine' + String(i).padStart(3, '0'));
const rows = Array.from({ length: 64 }, (_, i) => 'TableRow' + String(i).padStart(3, '0'));
const shortLines = ['ShortStart', ...lines.slice(0, 10).map(line => 'Short' + line), 'ShortEnd'];
const wideCode = 'CodeStart' + '0123456789'.repeat(25) + 'CodeEnd';
const wideCell = 'CellStart' + '1234567890'.repeat(21) + 'CellEnd';
const markdown = [
  'FirstPage', '', '~~~', ...shortLines, '~~~', '',
  '~~~', ...lines, wideCode, '~~~', '',
  '| Record | Value |', '| --- | --- |',
  ...rows.map(row => `| ${row} | This sample has a long description that wraps across lines. ${row}End |`),
  `| Wide row | ${wideCell} |`, '',
  '~~~mermaid', 'flowchart LR', '  A[DiagramStart] --> B[Second] --> C[Third] --> D[Fourth] --> E[Fifth] --> F[DiagramEnd]', '~~~', '',
  '~~~mermaid', 'classDiagram', '  class PrintBase {', '    +pageCount', '    +renderPages()', '  }',
  '  PrintBase <|-- PrintDerived', '~~~', '',
  '~~~mermaid', 'stateDiagram-v2', '  state "QueuedState" as Queued', '  [*] --> Queued',
  '  Queued --> Queued : RetryState', '  Queued --> DoneState : FinishState', '  DoneState --> [*]', '~~~', '',
  '~~~mermaid', 'erDiagram', '  Customer ||--o{ Purchase : PlacesOrder', '  Purchase {', '    int orderNumber PK', '  }', '~~~', '',
  '~~~math', '78901 + 2 = 78903', '~~~', '',
  '# Café', '', 'A **bold** [link](guide.md) and $x_1$.', '',
  '7. Keep order', '   - [x] Nested task', '',
  '~~~text', '  <literal> & indent', '~~~', '',
  '<p>HTML <em>prose</em> &amp; entities.</p>', '',
  '<article><header>Intro</header><main><p>One</p><p>Two</p></main><footer>End</footer></article>', '',
  '<ol start="7"><li value="14">Fourteen</li><li>Fifteen</li></ol>', '',
  '<table><caption>Units</caption><tr><td>Volume</td><td hidden>HiddenCell</td><td>10</td></tr></table>', '',
  'Four\\', 'Five', '',
  '<https://example.com>', '',
].join('\n');

function checkPdf(bytes) {
  const result = spawnSync('pdftotext', ['-layout', '-', '-'], { input: bytes, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const pages = result.stdout.trimEnd().split('\f');
  assert.ok(pages.every(page => page.trim()), 'PDF contains a blank page');
  const pageOf = word => {
    const index = pages.findIndex(page => page.split(/\s+/).includes(word));
    assert.ok(index >= 0, 'Missing printed word: ' + word);
    return index;
  };
  assert.ok(pageOf('ShortStart') > pageOf('FirstPage'), 'Short block did not move past the boundary');
  for (const line of shortLines) assert.equal(pageOf(line), pageOf('ShortStart'), 'Short block was split');
  assert.equal(pageOf(lines[0]), pageOf('ShortEnd'), 'Oversized block left the preceding page mostly empty');
  for (const line of lines) pageOf(line);
  assert.ok(pageOf(lines[0]) < pageOf(lines.at(-1)), 'Long code block did not span pages');
  for (const row of rows) assert.equal(pageOf(row), pageOf(row + 'End'), 'Split row ' + row);
  assert.ok(pageOf(rows[0]) < pageOf(rows.at(-1)), 'Table did not span pages');
  const text = pages.join('').replace(/\s+/g, '');
  for (const token of [wideCode, '78901+2=78903']) assert.ok(text.includes(token), 'Missing ' + token);
  // PDF reading order can insert a first-column word into the wrapped cell.
  assert.ok(text.replace('Widerow', '').includes(wideCell), 'Wide table cell was clipped');
  assert.equal(pageOf('DiagramStart'), pageOf('DiagramEnd'), 'Diagram labels split across pages');
  for (const word of ['+pageCount', '+renderPages()', 'PrintDerived']) {
    assert.equal(pageOf('PrintBase'), pageOf(word), 'Class diagram was clipped or split across pages');
  }
  for (const word of ['RetryState', 'FinishState', 'DoneState']) {
    assert.equal(pageOf('QueuedState'), pageOf(word), 'State diagram was clipped or split across pages');
  }
  for (const word of ['Purchase', 'PlacesOrder', 'orderNumber']) {
    assert.equal(pageOf('Customer'), pageOf(word), 'Entity relationship diagram was clipped or split across pages');
  }
  return pages.length;
}

async function waitFor(description, operation) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const result = await operation();
    if (result) return result;
    await delay(50);
  }
  throw Error('Timed out waiting for ' + description);
}

const temporary = await mkdtemp(join(tmpdir(), 'zig-markdown-print-'));
const docxPath = '/Caf%C3%A9%20%26%20notes.md';
const docxFixture = await readFile(new URL('../fixtures/editable-docx.md', import.meta.url), 'utf8');
const server = createServer((req, res) => {
  if (req.url === docxPath) { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(docxFixture); return; }
  if (req.url === '/readings.md') {
    const readings = '2026-12-01\tok\t1.02\t3.04\t5.06\t7.08\n'.repeat(42000);
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end('~~~\n' + readings + 'EndOfReadings\n~~~');
    return;
  }
  if (req.url !== '/print.md') { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(markdown);
});
let browser, socket;
try {
  const extension = join(temporary, 'extension');
  await cp(assets, extension, { recursive: true });
  await allowLoopback(extension);
  // Capture the print call in the content script's isolated world. Page.printToPDF checks the output below.
  await appendFile(join(extension, 'js/content.js'), `
    window.print = () => {
      document.documentElement.dataset.printedView = document.querySelector('#zig-md-document .zig-md-raw') ? 'raw' : 'rendered';
      document.documentElement.dataset.menuOpenAtPrint = document.querySelector('#zig-md-downloads').matches(':popover-open');
    };
  `);
  await copyFile(wasm, join(extension, 'renderer.wasm'));
  await mkdir(outputDir, { recursive: true });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const profile = join(temporary, 'profile');
  browser = spawn(browserName, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run',
    '--disable-background-networking', '--disable-features=DisableLoadExtensionCommandLineSwitch,DisableDisableExtensionsExceptCommandLineSwitch',
    '--disable-extensions-except=' + extension, '--load-extension=' + extension,
    '--user-data-dir=' + profile, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
  const portFile = await waitFor('Chromium startup', async () => {
    if (browser.exitCode !== null) throw Error('Chromium exited with status ' + browser.exitCode);
    try { return await readFile(join(profile, 'DevToolsActivePort'), 'utf8'); }
    catch (err) { if (err.code !== 'ENOENT') throw err; }
  });
  const [port, endpoint] = portFile.trim().split('\n');
  socket = new WebSocket('ws://127.0.0.1:' + port + endpoint);
  await once(socket, 'open', { signal: AbortSignal.timeout(5000) });

  let sequence = 0;
  function command(method, params = {}, sessionId) {
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('DevTools timed out: ' + method)), 15000);
      socket.onmessage = event => {
        const reply = JSON.parse(event.data);
        if (reply.id !== id) return;
        clearTimeout(timeout);
        if (reply.error) reject(Error(JSON.stringify(reply.error)));
        else resolve(reply.result);
      };
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  await waitFor('extension service worker', async () =>
    (await command('Target.getTargets')).targetInfos.some(t => t.type === 'service_worker' && t.url.endsWith('/js/background.js')));
  const worker = (await command('Target.getTargets')).targetInfos.find(t => t.type === 'service_worker' && t.url.endsWith('/js/background.js'));
  const workerSession = await command('Target.attachToTarget', { targetId: worker.targetId, flatten: true });
  await waitFor('Markdown site registration', async () => (await command('Runtime.evaluate', {
    expression: 'chrome.scripting.getRegisteredContentScripts().then(s => s.some(item => item.id === "markdown-web"))',
    awaitPromise: true, returnByValue: true,
  }, workerSession.sessionId)).result.value);
  await command('Target.detachFromTarget', { sessionId: workerSession.sessionId });
  await command('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: temporary });
  const { targetId } = await command('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await command('Target.attachToTarget', { targetId, flatten: true });
  const page = (method, params) => command(method, params, sessionId);
  const evaluate = async expression => {
    const { result, exceptionDetails } = await page('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  };
  const downloadToggle = '[popovertarget="zig-md-downloads"]';
  const downloadsOpen = () => evaluate("document.querySelector('#zig-md-downloads').matches(':popover-open')");
  const fontButtonsStacked = () => evaluate(`(() => {
    const increase = document.querySelector('[data-action=font-increase]').getBoundingClientRect();
    const decrease = document.querySelector('[data-action=font-decrease]').getBoundingClientRect();
    return increase.left === decrease.left && increase.bottom <= decrease.top;
  })()`);
  async function clickAt(x, y) {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await page('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    }
  }
  async function click(selector) {
    const point = await evaluate(`(() => {
      const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    await clickAt(point.x, point.y);
  }
  async function press(key, code) {
    for (const type of ['keyDown', 'keyUp']) {
      await page('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code,
        text: type === 'keyDown' && key === 'Enter' ? '\r' : undefined });
    }
  }
  async function chooseOutput(action) {
    await waitFor('viewer toolbar styles', () => evaluate("getComputedStyle(document.querySelector('#zig-md-toolbar')).position !== 'static'"));
    await click(downloadToggle);
    assert.ok(await downloadsOpen(), 'Download or print button did not open its choices');
    await click('#zig-md-downloads [data-action="' + action + '"]');
    assert.equal(await downloadsOpen(), false, 'Menu stayed open after selecting ' + action);
  }
  const exported = join(temporary, 'print.html');
  const viewer = 'http://127.0.0.1:' + server.address().port + '/print.md';
  const docxUrl = new URL(docxPath, viewer).href;
  await page('Page.navigate', { url: docxUrl });
  await waitFor('styled Word export toolbar', () => evaluate("document.querySelector('[data-action=download-docx]') && getComputedStyle(document.querySelector('#zig-md-toolbar')).position !== 'static'"));
  for (const [width, height] of [[320, 600], [1120, 535], [1120, 580]]) {
    await page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    assert.equal(await downloadsOpen(), false);
    await click(downloadToggle);
    assert.ok(await downloadsOpen());
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('#zig-md-downloads button')].map(b => b.textContent)`),
      ['Standalone HTML (.html)', 'Plain text (.txt)', 'Word document (.docx)', 'Print…']);
    const clipped = await evaluate(`[...document.querySelectorAll('#zig-md-toolbar button')].filter(button => {
      const r = button.getBoundingClientRect();
      return r.width < 24 || r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight ||
        !button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }).map(b => b.dataset.action)`);
    assert.deepEqual(clipped, [], 'Clipped toolbar controls at ' + width + '×' + height);
    assert.ok(await fontButtonsStacked(), 'A+ must be above A−');
    await press('ArrowDown', 40);
    assert.equal(await evaluate('document.activeElement.dataset.action'), 'download-text');
    await press('Escape', 27);
    assert.equal(await downloadsOpen(), false);
    assert.ok(await evaluate('document.activeElement.matches(' + JSON.stringify(downloadToggle) + ')'));
    await press('Enter', 13);
    assert.ok(await downloadsOpen(), 'Enter did not open the Download choices');
    await click(downloadToggle);
    assert.equal(await downloadsOpen(), false, 'Clicking the trigger again did not dismiss the choices');
    await click(downloadToggle);
    await clickAt(width / 2, height / 2);
    assert.equal(await downloadsOpen(), false, 'Clicking the document did not dismiss the choices');
  }
  await page('Emulation.clearDeviceMetricsOverride');
  const docxFile = join(temporary, 'Café & notes.docx');
  function verifyDocx(path, fixture) {
    const result = spawnSync('python3', [fileURLToPath(new URL('./check_docx.py', import.meta.url)), path, fixture], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  }
  let renderedDocx;
  for (const raw of [false, true]) {
    if (raw) await evaluate("document.querySelector('[data-action=raw]').click()");
    await chooseOutput('print');
    assert.equal(await evaluate('document.documentElement.dataset.printedView'), raw ? 'raw' : 'rendered');
    assert.equal(await evaluate('document.documentElement.dataset.menuOpenAtPrint'), 'false');
    await chooseOutput('download-docx');
    await waitFor('Word download', () => access(docxFile).then(() => true, () => false));
    const bytes = await readFile(docxFile);
    if (raw) assert.deepEqual(bytes, renderedDocx, 'Raw mode changed the OOXML package');
    else {
      verifyDocx(docxFile, docxUrl);
      await copyFile(docxFile, join(outputDir, 'editable.docx'));
    }
    renderedDocx = bytes;
    await unlink(docxFile);
  }
  console.log('DOCX downloads from rendered and raw Markdown match and contain editable Word content');
  await page('Page.navigate', { url: new URL('/readings.md', viewer).href });
  await waitFor('large readings document', () => evaluate("document.querySelector('#zig-md-document code')?.textContent.includes('EndOfReadings')"));
  await chooseOutput('download-docx');
  const largeDocx = join(temporary, 'readings.docx');
  await waitFor('large Word download', () => access(largeDocx).then(() => true, () => false));
  verifyDocx(largeDocx, '--large');
  for (const [name, url] of [['viewer', viewer], ['standalone', pathToFileURL(exported).href]]) {
    await page('Page.navigate', { url });
    await waitFor(name + ' document', () => evaluate(`location.href === ${JSON.stringify(url)} && !!document.querySelector('#zig-md-document .zig-diagram-class-member')`));
    assert.ok(await evaluate("!!document.querySelector('#zig-md-document svg[aria-label=\"State diagram\"] .zig-diagram-state-end-dot')"),
      name + ' lost the terminal state marker');
    assert.ok(await evaluate(`!!document.querySelector('#zig-md-document svg[aria-label="Entity relationship diagram"] .zig-diagram-er-zero')`),
      name + ' lost the ER cardinality');
    if (name === 'viewer') {
      const textFile = join(temporary, 'print.txt');
      let firstText;
      for (const raw of [false, true]) {
        if (raw) await evaluate("document.querySelector('[data-action=raw]').click()");
        await chooseOutput('download-text');
        await waitFor('plain-text download', () => access(textFile).then(() => true, () => false));
        const text = await readFile(textFile, 'utf8');
        assert.ok(text.includes('Café\n\nA bold link (' + new URL('guide.md', url).href + ') and x_1.'));
        assert.ok(text.includes('7. Keep order\n   • ☑ Nested task'));
        assert.ok(text.includes('  <literal> & indent') && text.includes('HTML prose & entities.'));
        assert.ok(text.includes('Intro\n\nOne\n\nTwo\n\nEnd') && text.includes('14. Fourteen\n15. Fifteen'));
        assert.ok(text.includes('Units\nVolume\t10') && !text.includes('HiddenCell'));
        assert.ok(text.includes('Four\nFive'));
        assert.ok(text.includes('https://example.com\n') && !text.includes('https://example.com ('));
        assert.ok(text.includes('Record\tValue\nTableRow000\t') && text.includes('classDiagram\n'));
        assert.ok(text.includes('stateDiagram-v2\n  state "QueuedState" as Queued\n  [*] --> Queued'));
        assert.ok(text.includes('78901 + 2 = 78903'));
        assert.doesNotMatch(text, /~~~|\*\*bold\*\*|zig-md-|Copy source/);
        if (raw) assert.equal(text, firstText);
        firstText = text;
        await unlink(textFile);
      }
      await evaluate("document.querySelector('[data-action=raw]').click()");
      await evaluate("document.querySelector('[data-action=font-increase]').click()");
      await chooseOutput('download');
      await waitFor('standalone HTML download', () => access(exported).then(() => true, () => false));
      await evaluate('document.querySelector(".zig-md-notification")?.remove()');
    }
    const documentSize = () => evaluate("getComputedStyle(document.querySelector('#zig-md-document')).fontSize");
    assert.equal(await documentSize(), '18px', name + ' lost the selected reading size');
    assert.ok(await fontButtonsStacked(), name + ' must place the increase button above the decrease button');
    await evaluate("document.querySelector('[data-action=font-decrease]').click()");
    assert.equal(await documentSize(), '16px', name + ' font button did not resize the document');
    await page('Emulation.setEmulatedMedia', { media: 'print' });
    // Leave less room on page one than the short code block needs.
    await evaluate("document.querySelector('#zig-md-document > p').style.height = '8.15in'; document.fonts.ready.then(() => true)");
    const { data } = await page('Page.printToPDF', { paperWidth: 8.5, paperHeight: 11,
      marginTop: 0.5, marginBottom: 0.5, marginLeft: 0.5, marginRight: 0.5, displayHeaderFooter: false });
    const path = resolve(outputDir, name + '.pdf');
    const pdf = Buffer.from(data, 'base64');
    await writeFile(path, pdf);
    console.log(name + ' printed ' + checkPdf(pdf) + ' verified pages at ' + path);
  }
} finally {
  socket?.close();
  if (browser && browser.exitCode === null && browser.signalCode === null) {
    const exited = once(browser, 'exit');
    browser.kill('SIGTERM');
    await exited;
  }
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  await rm(temporary, { recursive: true, maxRetries: 15, retryDelay: 100 });
}
