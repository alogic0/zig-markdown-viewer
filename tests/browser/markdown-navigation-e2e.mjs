import assert from 'node:assert/strict';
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
  await evaluate(tab, 'window.beforeFontReload = true');
  await command(tab, 'Page.reload');
  await waitFor(tab, '!window.beforeFontReload && !!document.querySelector("#zig-md-document pre code") && ' + fontSize + ' === "19px"');

  for (const [width, height] of [[320, 640], [1130, 400]]) {
    // Chromium keeps the overridden viewport only while its DevTools session is attached.
    await command(tab, 'Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, async () => {
      await waitFor(tab, `innerWidth === ${width} && innerHeight === ${height}`);
      assert.ok(await evaluate(tab, `[...document.querySelectorAll('#zig-md-toolbar button')].every(button => {
        const r = button.getBoundingClientRect();
        return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
      })`), 'A toolbar button fell outside the viewport at ' + width + '×' + height);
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
