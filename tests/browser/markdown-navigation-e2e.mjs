import { checkEditorNavigation } from './editor-navigation-e2e.mjs';
import assert from 'node:assert/strict';
import { checkOccurrences } from './occurrences-e2e.mjs';
import { checkShortcutSettings } from './shortcut-settings-e2e.mjs';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const debug = 'http://127.0.0.1:' + process.argv[2];
const site = '<!doctype html><title>Original page</title><pre>example code</pre><button onclick="this.textContent=\'clicked\'">site button</button>';
const requests = [];
let changed = false;
let privateNavigations = 0;
let anonymousPolls = 0;
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  requests.push(path);
  if (path === '/private.md') {
    if (req.headers.cookie?.includes('signed_in=yes')) {
      privateNavigations++;
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end('# Private Markdown');
    } else {
      anonymousPolls++;
      res.writeHead(200, { 'Content-Type': 'text/html' }).end(site);
    }
  } else if (path === '/login.md') {
    res.writeHead(302, { Location: '/page.md?login' }).end();
  } else if (path === '/page.md' || path === '/denied.md' || (path === '/changing.md' && changed)) {
    res.writeHead(path === '/page.md' ? 200 : 403, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'",
    }).end(site);
  } else if (path === '/compact.html') {
    res.writeHead(200, { 'Content-Type': 'text/html' }).end(site);
  } else if (path === '/unicode.md') {
    res.writeHead(200, { 'Content-Type': 'text/plain' }).end('# Café — 東京\r\n\r\nUnlabelled UTF-8.');
  } else if (path === '/headings.md') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
      .end('---\ntitle: Metadata\n---\n\n# Guide\n\n## Café\n\n#### Café\n\n###### Details\n\n~~~text\n# Example only\n~~~');
  } else if (path === '/data.md') {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"message":"raw data"}');
  } else {
    res.writeHead(200, {
      'Content-Type': path === '/typed.md' ? 'text/markdown; charset=utf-8' : 'text/plain; charset=utf-8',
      'Content-Security-Policy': "style-src 'unsafe-inline'",
    }).end(path === '/markup.md' ? site : '# Original Markdown\n\nAn inline <em>element</em>.');
  }
});

async function command(target, method, params, whileAttached) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await once(socket, 'open', { signal: AbortSignal.timeout(5000) });
  try {
    const reply = new Promise((resolve, reject) => {
      socket.addEventListener('message', event => {
        const message = JSON.parse(event.data);
        if (message.id === 1) resolve(message);
      });
      socket.addEventListener('close', () => reject(Error('DevTools connection closed')));
      AbortSignal.timeout(5000).addEventListener('abort', () => reject(Error('DevTools timed out in ' + target.url + ' for ' + method)));
    });
    socket.send(JSON.stringify({ id: 1, method, params }));
    const { result, error } = await reply;
    if (error || result.exceptionDetails) throw Error(JSON.stringify(error || result.exceptionDetails));
    if (whileAttached) await whileAttached();
    return result;
  } finally { socket.close(); }
}

async function reload(tab) {
  // Page.reload acknowledges the request while the previous document can
  // still satisfy assertions. Wait for the new main frame before using its DOM.
  const loader = async () => (await command(tab, 'Page.getFrameTree')).frameTree.frame.loaderId;
  const previous = await loader();
  await command(tab, 'Page.reload', { loaderId: previous });
  const deadline = Date.now() + 10000;
  while (await loader() === previous) {
    if (Date.now() >= deadline) throw Error('Timed out reloading ' + tab.url);
    await delay(50);
  }
  await waitFor(tab, 'document.readyState === "complete"');
}

async function evaluate(target, expression) {
  const reply = await command(target, 'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  return reply.result.value;
}

async function press(tab, key, code, windowsVirtualKeyCode, modifiers = 0) {
  for (const type of ['rawKeyDown', 'keyUp']) {
    await command(tab, 'Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode, modifiers });
  }
}

async function waitFor(target, expression) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (await evaluate(target, expression)) return;
    await delay(50);
  }
  const page = await evaluate(target, '({type: document.contentType, body: document.body?.innerHTML.slice(0, 600), url: location.href})');
  throw Error('Timed out waiting for ' + expression + ' in ' + JSON.stringify(page));
}

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const tabs = [];
async function open(path) {
  const url = new URL(path, origin);
  const response = await fetch(debug + '/json/new?' + encodeURIComponent(url.href), { method: 'PUT' });
  const tab = await response.json();
  tabs.push(tab);
  const expected = url.origin === origin ? 'location.origin === ' + JSON.stringify(origin) : 'location.href === ' + JSON.stringify(url.href);
  await waitFor(tab, expected + ' && document.readyState === "complete"');
  return tab;
}

async function targets() {
  return (await fetch(debug + '/json/list')).json();
}

const isWorker = target => target.type === 'service_worker' && target.url.endsWith('/js/background.js');

async function checkFontSize(worker) {
  await evaluate(worker, 'chrome.storage.local.set({fontSize:17})');
  const tab = await open('/headings.md');
  const increase = `document.querySelector('[aria-label="Increase font size"]')`;
  const decrease = `document.querySelector('[aria-label="Decrease font size"]')`;
  const fontSize = 'getComputedStyle(document.querySelector("#zig-md-document")).fontSize';
  await waitFor(tab, '!!document.querySelector("#zig-md-document pre code")');
  await waitFor(tab, fontSize + ' === "17px"');
  const codeSize = 'parseFloat(getComputedStyle(document.querySelector("#zig-md-document pre code")).fontSize)';
  const originalCodeSize = await evaluate(tab, codeSize);
  await evaluate(tab, increase + '.focus()');
  await press(tab, ' ', 'Space', 32);
  await waitFor(tab, fontSize + ' === "19px"');
  assert.ok(await evaluate(tab, codeSize) > originalCodeSize);
  await waitFor(worker, 'chrome.storage.local.get("fontSize").then(s => s.fontSize === 19)');
  await reload(tab);
  await waitFor(tab, '!!document.querySelector("#zig-md-document pre code") && ' + fontSize + ' === "19px"');

  for (const [width, height] of [[320, 640], [1130, 495], [1130, 535]]) {
    // Chromium keeps the overridden viewport only while its DevTools session is attached.
    await command(tab, 'Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, async () => {
      await waitFor(tab, `innerWidth === ${width} && innerHeight === ${height}`);
      const clipped = await evaluate(tab, `[...document.querySelectorAll('#zig-md-toolbar button')].filter(button => {
        const r = button.getBoundingClientRect();
        return r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight;
      }).map(button => [button.dataset.action, button.getBoundingClientRect().toJSON()])`);
      assert.deepEqual(clipped, [], 'Toolbar overflow at ' + width + '×' + height + ': ' + JSON.stringify(clipped));
      if (width === 320) {
        const tocOpen = 'document.querySelector("#zig-md-shell").classList.contains("has-toc")';
        await waitFor(tab, '!(' + tocOpen + ')');
        await evaluate(tab, 'document.querySelector("[data-action=toc]").click()');
        await waitFor(tab, tocOpen);
        await evaluate(tab, increase + '.click()');
        await waitFor(worker, 'chrome.storage.local.get("fontSize").then(s => s.fontSize === 21)');
        assert.ok(await evaluate(tab, tocOpen), 'resizing closed the mobile table of contents');
      }
    });
  }
  for (const [button, limit] of [[increase, 32], [decrease, 12]]) {
    await evaluate(tab, 'for (let i = 0; i < 12; i++) ' + button + '.click()');
    await waitFor(worker, 'chrome.storage.local.get("fontSize").then(s => s.fontSize === ' + limit + ')');
    await waitFor(tab, button + '.disabled && ' + fontSize + ' === "' + limit + 'px"');
  }
  await evaluate(worker, 'chrome.storage.local.remove("fontSize")');
}

async function checkHeadingNavigation() {
  const tab = await open('/headings.md');
  const dialog = 'document.querySelector("dialog.zig-md-heading-picker[open]")';
  const button = 'document.querySelector("[data-action=headings]")';
  await waitFor(tab, 'document.querySelector("#zig-md-document h6") !== null');
  await press(tab, 'H', 'KeyH', 72, 1 | 8); // Alt + Shift
  await waitFor(tab, dialog + '?.querySelector("[role=combobox]") === document.activeElement');
  assert.equal(await evaluate(tab, dialog + '.querySelectorAll("[role=option]").length'), 4);
  await command(tab, 'Input.insertText', { text: 'cafe' });
  await waitFor(tab, dialog + '.querySelectorAll("[role=option]").length === 2');
  await press(tab, 'ArrowDown', 'ArrowDown', 40);
  await press(tab, 'Enter', 'Enter', 13);
  await waitFor(tab, 'document.activeElement === document.querySelector("#zig-md-document h4")');
  assert.equal(await evaluate(tab, 'location.hash'), '#cafe-2');

  await evaluate(tab, 'document.querySelector("[data-action=raw]").click()');
  await evaluate(tab, button + '.focus(); ' + button + '.click()');
  await press(tab, 'Escape', 'Escape', 27);
  await waitFor(tab, '!(' + dialog + ') && document.activeElement === ' + button);
  assert.ok(await evaluate(tab, '!!document.querySelector(".zig-md-raw")'));
  await evaluate(tab, button + '.click()');
  await command(tab, 'Input.insertText', { text: 'Details' });
  await press(tab, 'Enter', 'Enter', 13);
  await waitFor(tab, 'document.activeElement === document.querySelector("#zig-md-document h6")');
  assert.equal(await evaluate(tab, 'location.hash'), '#details');
}

async function checkRecentNavigation(worker) {
  const pickerUrl = new URL('/recent.html', worker.url).href;
  const localUrl = pathToFileURL(process.argv[3]).href;
  const remoteUrl = origin + '/résumé/guide.md';
  const docs = [localUrl, encodeURI(remoteUrl), origin + '/projects/guide.md'].map((url, i) => ({
    url, title: 'Fixture ' + i, visitedAt: i,
  }));
  const list = 'document.querySelector("#recent-list")';
  const search = 'document.querySelector("#recent-search")';
  const source = 'document.querySelector("#zig-editor-source")';
  const viewer = await open('/recent-start.md');
  await waitFor(viewer, '!!document.querySelector("[data-action=recent]")');
  await waitFor(worker, 'chrome.storage.local.get("recentDocuments").then(s => s.recentDocuments?.some(d => d.url.endsWith("/recent-start.md")))');
  await evaluate(worker, 'chrome.storage.local.set({recentDocuments: []})');

  async function pickerFrom(opener, trigger) {
    await trigger();
    const deadline = Date.now() + 10000;
    let picker;
    while (!picker && Date.now() < deadline) {
      picker = (await targets()).find(t => t.url === pickerUrl);
      if (!picker) await delay(50);
    }
    assert.ok(picker, 'recent command did not open an extension tab');
    tabs.push(picker);
    await waitFor(picker, '!!document.querySelector("#recent-status")?.textContent');
    assert.equal(await evaluate(picker, 'document.activeElement === ' + search), true);
    assert.equal(await evaluate(picker, 'chrome.tabs.getCurrent().then(t => chrome.tabs.get(t.openerTabId)).then(t => t.url)'), opener.url);
    return picker;
  }
  const shortcut = tab => press(tab, 'R', 'KeyR', 82, 1 | 8);
  const empty = await pickerFrom(viewer, () => shortcut(viewer));
  assert.equal(await evaluate(empty, 'document.querySelector("#recent-status").textContent'), 'No recent documents.');
  const viewerTabId = await evaluate(empty, 'chrome.tabs.getCurrent().then(t => t.openerTabId)');
  await command(empty, 'Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await waitFor(worker, 'chrome.tabs.query({active:true,lastFocusedWindow:true}).then(([t]) => t?.id === ' + viewerTabId + ')');
  await waitFor(worker, 'chrome.tabs.query({}).then(tabs => !tabs.some(t => t.url === ' + JSON.stringify(pickerUrl) + '))');

  const picker = await pickerFrom(viewer, () => evaluate(viewer, 'document.querySelector("[data-action=recent]").click()'));
  // Populate while open to also exercise clearing/replacing history from the popup.
  await evaluate(worker, 'chrome.storage.local.set({recentDocuments:' + JSON.stringify(docs) + '})');
  await waitFor(picker, list + '.childElementCount === 3');
  assert.equal(await evaluate(viewer, 'document.body.textContent.includes("onboarding.md") || !!document.querySelector("#recent-list")'), false);
  assert.equal(await evaluate(viewer, 'typeof window.chrome?.storage'), 'undefined');
  assert.equal(await evaluate(viewer, 'fetch(' + JSON.stringify(pickerUrl) + ').then(() => true, () => false)'), false);
  await command(picker, 'Input.insertText', { text: 'missing file' });
  assert.equal(await evaluate(picker, 'document.querySelector("#recent-status").textContent'), 'No matching documents.');
  await evaluate(picker, search + '.select()');
  await command(picker, 'Input.insertText', { text: 'guide.md' });
  assert.deepEqual(await evaluate(picker, '[...document.querySelectorAll(".recent-item strong")].map(e => e.textContent)'), ['guide.md', 'guide.md']);
  assert.deepEqual(await evaluate(picker, '[...document.querySelectorAll(".recent-item span")].map(e => e.textContent)'), [docs[2].url, remoteUrl]);
  await evaluate(picker, search + '.select()');
  await command(picker, 'Input.insertText', { text: 'Résumé' });
  assert.equal(await evaluate(picker, list + '.childElementCount'), 1);
  await press(picker, 'ArrowDown', 'ArrowDown', 40);
  assert.equal(await evaluate(picker, 'document.activeElement === ' + list + '.firstElementChild'), true);
  await command(picker, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await command(picker, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await waitFor(picker, 'location.href === ' + JSON.stringify(docs[1].url) + ' && !!document.querySelector("#zig-md-document h1")');
  assert.equal(await evaluate(viewer, 'location.href'), viewer.url);

  const editor = await open(new URL('/editor.html', worker.url).href);
  await waitFor(editor, source + '.value.startsWith("# Untitled")');
  for (const [width, height] of [[320, 640], [760, 320]]) {
    await command(editor, 'Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, async () => {
      const clipped = await evaluate(editor, `[...document.querySelectorAll(".zig-editor-actions button:not([hidden])")]
        .filter(e => {
          const r = e.getBoundingClientRect();
          return r.width <= 0 || r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight;
        }).map(e => [e.id, e.getBoundingClientRect().toJSON()])`);
      assert.deepEqual(clipped, [], 'Editor controls fell outside the viewport at ' + width + '×' + height);
    });
  }
  await evaluate(editor, source + '.focus(); ' + source + '.select()');
  await command(editor, 'Input.insertText', { text: 'Unsaved editor buffer' });
  const dirty = source + '.value === "Unsaved editor buffer" && document.querySelector("#zig-editor-state").classList.contains("is-dirty")';
  await waitFor(editor, dirty);
  const cancelled = await pickerFrom(editor, () => evaluate(editor, 'document.querySelector("#open-recent").click()'));
  await evaluate(cancelled, 'document.querySelector("#cancel-recent").click()');
  await waitFor(editor, 'document.hasFocus() && ' + dirty);
  const local = await pickerFrom(editor, () => shortcut(editor));
  await command(local, 'Input.insertText', { text: 'onboarding.md' });
  assert.equal(await evaluate(local, list + '.childElementCount'), 1);
  await evaluate(local, list + '.firstElementChild.click()');
  await waitFor(local, 'location.href === ' + JSON.stringify(localUrl) + ' && document.querySelector("#zig-md-document h1")?.textContent.includes("Local onboarding fixture")');
  assert.equal(await evaluate(editor, dirty), true);
  console.log('Chromium recent documents: private picker, duplicate paths, local/remote navigation, cancellation and unsaved editor passed');
}

async function checkCommandPalette(worker) {
  const editor = await open(new URL('/editor.html', worker.url).href);
  const source = 'document.querySelector("#zig-editor-source")';
  const dialog = 'document.querySelector("#command-dialog")';
  const input = 'document.querySelector("#command-query")';
  const rows = 'document.querySelector("#command-results")';
  const ref = 'document.querySelector("#open-shortcuts")';
  const button = 'document.querySelector("#open-commands")';
  await waitFor(editor, source + '.value.startsWith("# Untitled")');
  const mac = await evaluate(editor, '/mac/i.test(navigator.userAgentData?.platform || navigator.platform)');
  const primary = mac ? 4 : 2;
  const key = mac ? 'Command' : 'Ctrl';
  const palette = () => press(editor, 'P', 'KeyP', 80, primary | 8);
  async function search(text) {
    await evaluate(editor, input + '.focus(); ' + input + '.select()');
    await command(editor, 'Input.insertText', { text });
  }
  assert.ok((await evaluate(editor, button + '.title')).includes(key + '+Shift+P'));
  await evaluate(editor, ref + '.focus(); ' + ref + '.click()');
  await waitFor(editor, dialog + '.open && document.activeElement === ' + input);
  await search(key + '+G');
  const references = await evaluate(editor, rows + '.innerText');
  assert.match(references, /Go to line/);
  assert.match(references, /Next match/);
  assert.match(references, /Find closed/);
  assert.match(references, /Find open/);
  await press(editor, 'Enter', 'Enter', 13);
  assert.equal(await evaluate(editor, dialog + '.open'), true, 'the read-only reference executed a command');
  await press(editor, 'Escape', 'Escape', 27);
  await waitFor(editor, 'document.activeElement === ' + ref);

  await evaluate(editor, source + '.focus(); ' + source + '.setSelectionRange(1, 4, "backward")');
  await press(editor, '?', 'Slash', 191, primary | 8);
  await waitFor(editor, dialog + '.open && document.querySelector("#command-dialog-title").textContent === "Keyboard shortcuts"');
  await press(editor, 'Escape', 'Escape', 27);
  assert.ok(await evaluate(editor, 'document.activeElement === ' + source + ' && ' + source + '.selectionDirection === "backward"'));
  await palette();
  await search('redo');
  assert.equal(await evaluate(editor, rows + '.firstChild.getAttribute("aria-disabled")'), 'true');
  await press(editor, 'Enter', 'Enter', 13);
  assert.equal(await evaluate(editor, dialog + '.open'), true);
  await search('nothing matches this query');
  assert.equal(await evaluate(editor, dialog + '.querySelector("[role=status]").textContent'), 'No matching commands.');
  await search('view');
  await press(editor, 'ArrowDown', 'ArrowDown', 40);
  assert.equal(await evaluate(editor, 'document.getElementById(' + input + '.getAttribute("aria-activedescendant")).dataset.command'), 'view.preview.toggle');
  await press(editor, 'Enter', 'Enter', 13);
  assert.ok(await evaluate(editor, 'document.querySelector("#editor-preview-pane").hidden && !' + dialog + '.open'));
  await press(editor, '\\', 'Backslash', 220, primary);
  assert.equal(await evaluate(editor, 'document.querySelector("#editor-preview-pane").hidden'), false);

  await evaluate(editor, source + '.focus(); ' + source + '.select()');
  await command(editor, 'Input.insertText', { text: 'Keep unsaved text' });
  await evaluate(editor, button + '.focus(); ' + button + '.click()');
  await search('back to viewer');
  await evaluate(editor, rows + '.firstElementChild.click()');
  await waitFor(editor, 'document.querySelector("#return-dialog").open && !' + dialog + '.open');
  await press(editor, 'Escape', 'Escape', 27);
  assert.ok(await evaluate(editor, source + '.value === "Keep unsaved text" && document.querySelector("#zig-editor-state").classList.contains("is-dirty")'));
  console.log('Chromium editor command palette: reference, keyboard and toolbar routes, contextual commands, focus, execution and dirty return guard passed');
}

async function checkMarkdownFormatting(worker) {
  for (const ext of ['md', 'html']) {
    const url = new URL('/editor.html', worker.url);
    url.searchParams.set('url', origin + '/format.' + ext);
    const tab = await open(url.href);
    const source = 'document.querySelector("#zig-editor-source")';
    await waitFor(tab, 'document.querySelector("#zig-editor-name").textContent === "format.' + ext + '"');
    const primary = await evaluate(tab, '/mac/i.test(navigator.userAgentData?.platform || navigator.platform)') ? 4 : 2;
    await evaluate(tab, source + '.focus(); ' + source + '.select()');
    await command(tab, 'Input.insertText', { text: 'Café & tea' });
    await evaluate(tab, source + '.setSelectionRange(0, 4, "backward")');
    await press(tab, 'b', 'KeyB', 66, primary);
    if (ext === 'html') {
      assert.equal(await evaluate(tab, source + '.value'), 'Café & tea');
      continue;
    }
    assert.equal(await evaluate(tab, source + '.value'), '**Café** & tea');
    assert.equal(await evaluate(tab, source + '.selectionDirection'), 'backward');
    await waitFor(tab, 'document.querySelector("#zig-md-document strong")?.textContent === "Café"');
    await press(tab, 'b', 'KeyB', 66, primary);
    assert.equal(await evaluate(tab, source + '.value'), 'Café & tea');
    await press(tab, 'k', 'KeyK', 75, primary);
    await command(tab, 'Input.insertText', { text: 'guide.md' });
    assert.equal(await evaluate(tab, source + '.value'), '[Café](guide.md) & tea');
    await evaluate(tab, source + '.setSelectionRange(1,1); document.querySelector("#open-commands").click()');
    await command(tab, 'Input.insertText', { text: 'Set heading level 3' });
    await press(tab, 'Enter', 'Enter', 13);
    await waitFor(tab, 'document.querySelector("#zig-md-document h3")?.textContent.includes("Café")');
    assert.equal(await evaluate(tab, source + '.value'), '### [Café](guide.md) & tea');
    await press(tab, 'z', 'KeyZ', 90, primary);
    assert.equal(await evaluate(tab, source + '.value'), '[Café](guide.md) & tea');
    await press(tab, '&', 'Digit7', 55, primary | 8);
    assert.equal(await evaluate(tab, source + '.value'), '1. [Café](guide.md) & tea');
    await evaluate(tab, source + '.select()');
    await command(tab, 'Input.insertText', { text: '`a``b`' });
    await waitFor(tab, 'document.querySelector("#zig-md-document code")?.textContent === "a``b"');
    await evaluate(tab, source + '.setSelectionRange(1,5,"backward")');
    await press(tab, '`', 'Backquote', 192, primary);
    assert.equal(await evaluate(tab, source + '.value'), 'a``b');
    assert.equal(await evaluate(tab, source + '.selectionDirection'), 'backward');
    await press(tab, 'z', 'KeyZ', 90, primary);
    assert.equal(await evaluate(tab, source + '.value'), '`a``b`');
  }
  console.log('Chromium Markdown formatting: backward selection, link editing, palette headings, preview, undo and HTML pass-through passed');
}

async function checkLineEditing(worker) {
  for (const suffix of ['md', 'html']) {
    const url = new URL('/editor.html', worker.url);
    url.searchParams.set('url', origin + '/compact.' + suffix);
    const tab = await open(url.href);
    const source = 'document.querySelector("#zig-editor-source")';
    await waitFor(tab, 'document.querySelector("#zig-editor-name").textContent === "compact.' + suffix + '"');
    const mac = await evaluate(tab, '/mac/i.test(navigator.userAgentData?.platform || navigator.platform)');
    const primary = mac ? 4 : 2;
    await evaluate(tab, source + '.focus(); ' + source + '.select()');
    await command(tab, 'Input.insertText', { text: 'first\nsecond\nthird' });
    await press(tab, 'f', 'KeyF', 70, primary);
    await command(tab, 'Input.insertText', { text: 'second' });
    await evaluate(tab, source + '.focus(); ' + source + '.setSelectionRange(6,12,"backward")');
    await press(tab, 'ArrowDown', 'ArrowDown', 40, 1);
    async function selection() {
      return evaluate(tab, `(() => {const e=${source};return [e.value,e.selectionStart,e.selectionEnd,e.selectionDirection,e===document.activeElement]})()`);
    }
    assert.deepEqual(await selection(), ['first\nthird\nsecond', 12, 18, 'backward', true]);
    await waitFor(tab, 'document.querySelector("#zig-editor-highlight .zig-editor-search-match")?.textContent === "second"');
    await press(tab, 'z', 'KeyZ', 90, primary);
    assert.deepEqual(await selection(), ['first\nsecond\nthird', 6, 12, 'backward', true]);
    await evaluate(tab, 'document.querySelector("#open-commands").click()');
    await command(tab, 'Input.insertText', { text: 'Duplicate line or selection below' });
    await press(tab, 'Enter', 'Enter', 13);
    assert.deepEqual(await selection(), ['first\nsecondsecond\nthird', 12, 18, 'backward', true]);
    await press(tab, 'Tab', 'Tab', 9);
    assert.deepEqual(await selection(), ['first\n  secondsecond\nthird', 14, 20, 'backward', true]);
    await press(tab, 'Tab', 'Tab', 9, 8);
    assert.deepEqual(await selection(), ['first\nsecondsecond\nthird', 12, 18, 'backward', true]);
    await press(tab, 'Enter', 'Enter', 13, primary);
    assert.equal((await selection())[0], 'first\nsecondsecond\n\nthird');
    await waitFor(tab, 'document.querySelector("#zig-editor-line-numbers").textContent === "1\\n2\\n3\\n4"');
    const preview = suffix === 'md' ? 'document.querySelector("#zig-md-document").textContent' : 'document.querySelector("#zig-html-preview").srcdoc';
    await waitFor(tab, preview + '.includes("secondsecond")');
  }
}

async function checkCompactPalette(worker) {
  for (const [suffix, language] of [['md', 'Markdown'], ['html', 'HTML']]) {
    const url = new URL('/editor.html', worker.url);
    url.searchParams.set('url', origin + '/compact.' + suffix);
    const editor = await open(url.href);
    await waitFor(editor, 'document.querySelector("#source-heading").textContent === ' + JSON.stringify(language) +
      ' && document.querySelector("#zig-editor-name").textContent === "compact.' + suffix + '"');

    for (const width of [320, 640]) {
      await command(editor, 'Emulation.setDeviceMetricsOverride', { width, height: 240, deviceScaleFactor: 1, mobile: false }, async () => {
        for (const trigger of ['#open-commands', '#open-shortcuts']) {
          const button = 'document.querySelector(' + JSON.stringify(trigger) + ')';
          await evaluate(editor, button + '.scrollIntoView({block:"center"}); ' + button + '.focus(); ' + button + '.click()');
          await waitFor(editor, 'document.querySelector("#command-dialog").open && document.activeElement.id === "command-query"');
          const count = await evaluate(editor, 'document.querySelector("#command-results").childElementCount');
          for (let i = 1; i < count; i++) await press(editor, 'ArrowDown', 'ArrowDown', 40);
          const result = await evaluate(editor, `(() => {
            const dialog = document.querySelector('#command-dialog');
            const list = document.querySelector('#command-results');
            const frame = dialog.getBoundingClientRect(), viewport = list.getBoundingClientRect();
            const last = list.lastElementChild, row = last.getBoundingClientRect();
            return {
              dialogVisible: frame.top >= 0 && frame.left >= 0 && frame.bottom <= innerHeight && frame.right <= innerWidth,
              rowsFit: [...list.children].every(item => item.getBoundingClientRect().height <= list.clientHeight + 1),
              lastVisible: document.querySelector('#command-query').getAttribute('aria-activedescendant') === last.id &&
                list.scrollTop > 0 && row.top >= viewport.top - 1 && row.bottom <= viewport.bottom + 1,
            };
          })()`);
          assert.deepEqual(result, { dialogVisible: true, rowsFit: true, lastVisible: true }, language + ' ' + trigger + ' at ' + width + '×240');
          await press(editor, 'Escape', 'Escape', 27);
          await waitFor(editor, 'document.activeElement === ' + button);
        }
      });
    }
  }
}

async function checkFirstDocument(popup, welcome, worker) {
  const base = new URL('/', worker.url).href;
  async function newTabAfterClick(page, button, path) {
    const previous = new Set((await targets()).map(t => t.id));
    await evaluate(page, 'document.querySelector(' + JSON.stringify(button) + ').click()');
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const tab = (await targets()).find(t => !previous.has(t.id) && t.url.startsWith(base + path));
      if (tab) {
        tabs.push(tab);
        return tab;
      }
      await delay(50);
    }
    throw Error('No new tab for ' + button);
  }

  const sample = await newTabAfterClick(welcome, '#try-sample', 'sample.html');
  await waitFor(sample, '!!document.querySelector("#zig-md-document math") && !!document.querySelector("#zig-md-document svg")');
  await evaluate(sample, 'document.querySelector("[data-action=raw]").click()');
  assert.ok(await evaluate(sample, 'document.querySelector("#zig-md-document").innerText.includes("flowchart LR")'));
  await evaluate(sample, 'document.querySelector("[data-action=raw]").click()');
  const editor = await newTabAfterClick(sample, '[data-action=edit]', 'editor.html');
  await waitFor(editor, 'document.querySelector("#zig-editor-source")?.value.startsWith("# Smoothing")');
  assert.equal(await evaluate(editor, 'document.querySelector("#zig-editor-name").textContent'), 'moving-average.md');

  // Use an actual origin-private file handle in place of the native OS dialog.
  // The popup, service worker, new editor tab and structured clone are real.
  await evaluate(popup, `(async () => {
    const dir = await navigator.storage.getDirectory();
    const handle = await dir.getFileHandle('selected.md', {create:true});
    const writer = await handle.createWritable();
    await writer.write('# Picked document');
    await writer.close();
    window.showOpenFilePicker = async () => [handle];
  })()`);
  const selected = await newTabAfterClick(popup, '#open-markdown', 'editor.html');
  await waitFor(selected, 'document.querySelector("#zig-editor-source")?.value === "# Picked document"');
  assert.equal(await evaluate(selected, 'document.querySelector("#zig-editor-name").textContent'), 'selected.md');
  assert.equal(await evaluate(selected, 'location.hash'), '');
  assert.equal(await evaluate(selected, 'chrome.extension.isAllowedFileSchemeAccess()'), false);
  assert.equal(await evaluate(selected, 'chrome.storage.local.get("recentDocuments").then(s => (s.recentDocuments || []).some(d => /selected|moving-average/.test(d.url)))'), false);
  await evaluate(selected, 'navigator.storage.getDirectory().then(dir => dir.removeEntry("selected.md"))');
  await fetch(debug + '/json/activate/' + welcome.id);
  console.log('Chromium first use: sample viewer, editor and picked file without automatic file access passed');
}

async function checkFileAccess(worker) {
  const base = new URL(worker.url);
  const settingsUrl = 'chrome://extensions/?id=' + base.hostname;
  const popupUrl = new URL('/popup.html', base).href;
  const toggle = `document.querySelector('extensions-manager')?.shadowRoot?.querySelector('extensions-detail-view')?.shadowRoot?.querySelector('#allow-on-file-urls')`;
  async function setAccess(tab, enabled) {
    await waitFor(tab, 'Boolean(' + toggle + '?.shadowRoot)');
    const changed = await evaluate(tab, `(() => {
      const row = ${toggle};
      const control = row.shadowRoot.querySelector('cr-toggle');
      if (control.checked === ${enabled}) return false;
      control.click();
      return true;
    })()`);
    await waitFor(tab, toggle + `?.shadowRoot.querySelector('cr-toggle')?.checked === ${enabled}`);
    if (changed) {
      const deadline = Date.now() + 10000;
      let reloaded;
      while (!reloaded && Date.now() < deadline) {
        reloaded = (await targets()).find(t => isWorker(t) && t.id !== worker.id);
        if (!reloaded) await delay(50);
      }
      assert.ok(reloaded, 'changing file access did not reload the extension');
      worker = reloaded;
    }
    await waitFor(worker, 'Boolean(globalThis.chrome?.extension)');
    assert.equal(await evaluate(worker, 'chrome.extension.isAllowedFileSchemeAccess()'), enabled);
  }

  const initialSettings = await open(settingsUrl);
  // Chrome checks developer mode again when it reloads an unpacked extension.
  await evaluate(initialSettings, 'chrome.developerPrivate.updateProfileConfiguration({inDeveloperMode: true})');
  await setAccess(initialSettings, false);
  const popup = await open(popupUrl);
  const guidance = 'document.querySelector("#file-access-guidance")';
  await waitFor(popup, guidance + '?.checkVisibility()');
  const remote = await open('/file-access.md');
  await waitFor(remote, 'document.querySelector("#zig-md-document h1")?.textContent.includes("Original Markdown")');
  const welcome = await open(new URL('/welcome.html', base).href);
  await waitFor(welcome, guidance + '?.checkVisibility()');
  await checkFirstDocument(popup, welcome, worker);
  await evaluate(welcome, 'document.querySelector("#open-extension-settings").click()');

  let settings;
  const deadline = Date.now() + 10000;
  while (!settings && Date.now() < deadline) {
    settings = (await targets()).find(t => t.url === settingsUrl && t.id !== initialSettings.id);
    if (!settings) await delay(50);
  }
  assert.ok(settings, 'settings button did not open the installed extension details');
  tabs.push(settings);
  await setAccess(settings, true);
  // Some builds close extension pages as part of the permission reload.
  const returned = (await targets()).find(t => t.id === welcome.id) || await open(new URL('/welcome.html', base).href);
  await fetch(debug + '/json/activate/' + returned.id);
  await waitFor(returned, 'document.querySelector("#file-access-ready")?.checkVisibility()');
  const reopenedPopup = await open(popupUrl);
  await waitFor(reopenedPopup, 'chrome.extension.isAllowedFileSchemeAccess()');
  assert.equal(await evaluate(reopenedPopup, guidance + '.checkVisibility()'), false);
  const local = await open(pathToFileURL(process.argv[3]).href);
  await waitFor(local, 'document.querySelector("#zig-md-document h1")?.textContent.includes("Local onboarding fixture")');
  console.log('Chromium local-file onboarding: permission guidance, settings handoff, and local/remote rendering passed');
}

let worker;
try {
  await checkFileAccess((await targets()).find(isWorker));
  await checkHeadingNavigation();
  worker = (await targets()).find(isWorker);
  await checkFontSize(worker);
  await checkRecentNavigation(worker);
  await checkCommandPalette(worker);
  await checkLineEditing(worker);
  await checkMarkdownFormatting(worker);
  await checkOccurrences({ worker, origin, open, command, evaluate, press, waitFor });
  await checkShortcutSettings(worker, { open, reload, evaluate, command, press, waitFor });
  await checkEditorNavigation({ worker, open, waitFor, evaluate, command, press });
  await checkCompactPalette(worker);
  const html = await open('/page.md');
  const denied = await open('/denied.md');
  const redirect = await open('/login.md');
  const query = await open('/article?download=example.md');
  const markup = await open('/markup.md');
  const json = await open('/data.md');
  const unicode = await open('/unicode.md');
  await waitFor(unicode, 'document.querySelector("#zig-md-document h1")?.textContent.includes("Café — 東京")');
  const rendered = 'document.querySelector("#zig-md-document h1")?.textContent.includes("Original Markdown")';
  for (const path of ['/raw.md?view=1', '/typed.md']) {
    const tab = await open(path);
    await waitFor(tab, rendered);
    assert.equal(await evaluate(tab, 'document.querySelector("#zig-md-document em")?.textContent'), 'element');
    await waitFor(tab, 'getComputedStyle(document.documentElement).getPropertyValue("--zig-md-bg")');
    assert.equal(requests.filter(p => p === path.split('?')[0]).length, 1, 'refetched the original navigation');
  }
  for (const tab of [html, denied, redirect]) {
    assert.equal(await evaluate(tab, 'document.title'), 'Original page');
    assert.equal(await evaluate(tab, 'document.querySelector("pre")?.textContent'), 'example code');
    assert.equal(await evaluate(tab, 'document.querySelector("button").click(); document.querySelector("button").textContent'), 'clicked');
    assert.equal(await evaluate(tab, 'getComputedStyle(document.documentElement).getPropertyValue("--zig-md-bg")'), '');
  }
  for (const tab of [html, denied, redirect, query, markup, json]) {
    assert.equal(await evaluate(tab, '!!document.querySelector("#zig-md-shell, [data-zig-md-style], [data-zig-md-favicon]")'), false);
  }
  assert.equal(requests.filter(p => p === '/page.md').length, 2);
  assert.equal(await evaluate(markup, 'document.querySelector("pre")?.textContent'), site);
  const recent = await evaluate(worker, 'chrome.storage.local.get("recentDocuments").then(v => (v.recentDocuments || []).map(d => d.url))');
  assert.ok(!recent.some(url => /(?:page|denied|login|markup|data)\.md|download=/.test(url)));

  assert.ok(!recent.some(url => url.includes('/raw.md?')), 'saved URL with query string');
  const popup = await open(new URL('/popup.html', worker.url).href);
  await waitFor(popup, 'document.getElementById("rememberRecent").checked && document.querySelector(".recent-item")');
  const historyCount = 'chrome.storage.local.get("recentDocuments").then(s => s.recentDocuments?.length)';
  await evaluate(popup, 'document.getElementById("rememberRecent").click()');
  await waitFor(worker, historyCount + '.then(n => n === 0)');
  await waitFor(popup, 'document.getElementById("recent-search").hidden && !document.querySelector(".recent-item")');
  const hiddenVisit = await open('/no-history.md');
  await waitFor(hiddenVisit, rendered);
  await evaluate(popup, 'chrome.runtime.sendMessage({ action: "recentVisit", current: { url: "file:///paused.zig", title: "Paused", visitedAt: 1 } })');
  assert.equal(await evaluate(worker, historyCount), 0, 'worker recorded a late visit during opt-out');
  await evaluate(popup, 'document.getElementById("rememberRecent").click()');
  await waitFor(worker, 'chrome.storage.local.get("rememberRecent").then(s => s.rememberRecent)');
  const resumed = await open('/resumed.md');
  await waitFor(resumed, rendered);
  await waitFor(popup, 'document.querySelector(".recent-item span")?.textContent.endsWith("/resumed.md")');
  console.log('Chromium recent history: opt-out, clear, late visits and opt-in passed');

  const changing = await open('/changing.md');
  await waitFor(changing, rendered);
  await evaluate(html, 'document.cookie = "signed_in=yes; path=/private.md"');
  const privateTab = await open('/private.md');
  const privateHeading = 'document.querySelector("#zig-md-document h1")?.textContent.includes("Private Markdown")';
  await waitFor(privateTab, privateHeading);
  changed = true;
  await evaluate(worker, 'chrome.storage.local.set({autoRefresh:true, autoRefreshInterval:1})');
  await waitFor(changing, 'document.title === "Original page" && document.querySelector("button")?.textContent === "site button"');
  assert.equal(await evaluate(changing, '!!document.querySelector("#zig-md-shell")'), false);
  const deadline = Date.now() + 8000;
  while (anonymousPolls < 3 && Date.now() < deadline) await delay(50);
  assert.ok(anonymousPolls >= 3, 'expected repeated anonymous refreshes');
  await waitFor(privateTab, privateHeading);
  assert.equal(privateNavigations, 2, 'a login response caused a reload loop');
  console.log('Chromium Markdown navigation: native HTML, redirects, error pages, Markdown and authenticated refresh passed');
} finally {
  if (worker) await evaluate(worker, 'chrome.storage.local.remove(["autoRefresh", "autoRefreshInterval"])');
  for (const tab of tabs) await fetch(debug + '/json/close/' + tab.id);
  server.closeAllConnections();
  server.close();
}
