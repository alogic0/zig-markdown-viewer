'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const { App } = require('../extension/js/app.js');
const ready = WebAssembly.instantiate(fs.readFileSync('zig-out/extension/app.wasm'), {})
  .then(({ instance }) => new App(instance));

test('Zig settings preserve defaults and validate stored input', async () => {
  const app = await ready;
  assert.deepEqual(app.settings(), {
    enabled: true, sourceViewer: true, theme: 'auto', centered: true,
    maxWidth: 960, fontSize: 16, lineHeight: 1.65, tocVisible: true,
    codeWrap: false, autoRefresh: false, autoRefreshInterval: 3,
  });
  const result = app.settings({ enabled: false, sourceViewer: true, theme: 'invalid',
    maxWidth: 99999, fontSize: -5, lineHeight: '2', autoRefreshInterval: 0 });
  assert.equal(result.enabled, false);
  assert.equal(result.sourceViewer, true);
  assert.equal(result.theme, 'auto');
  assert.equal(result.maxWidth, 1400);
  assert.equal(result.fontSize, 12);
  assert.equal(result.lineHeight, 1.65);
  assert.equal(result.autoRefreshInterval, 1);
  assert.deepEqual(app.settings(null), app.settings());
});

test('application ABI rejects malformed requests and recovers after memory growth', async () => {
  const app = await ready;
  assert.throws(() => app.call(9999, {}), /failed/);
  assert.throws(() => app.settings({ legacy: 'x'.repeat(9 * 1024 * 1024) }), /limits/);
  for (let i = 0; i < 30; i++) {
    assert.equal(app.settings({ theme: 'dark', legacy: 'x'.repeat(70000) }).theme, 'dark');
  }
  const memory = app.exports.memory.buffer.byteLength;
  for (let i = 0; i < 30; i++) app.settings({ legacy: 'x'.repeat(70000) });
  assert.equal(app.exports.memory.buffer.byteLength, memory);
  app.exports.appAllocate(1);
  assert.equal(app.exports.appDispatch(1, 2), 0);
  assert.equal(app.exports.appStatus(), 1);
  app.exports.appRelease();
  assert.equal(app.settings().theme, 'auto');
});

test('recent policy bounds, deduplicates, filters Unicode and discards malformed entries', async () => {
  const app = await ready;
  const documents = Array.from({ length: 25 }, (_, i) => ({
    url: `file:///tmp/${i}.md`, title: i === 24 ? 'ПРИВЕТ 世界' : `Document ${i}`, visitedAt: i,
  }));
  const result = app.recent([null, ...documents], { ...documents[24], visitedAt: 30 });
  assert.equal(result.length, 20);
  assert.equal(result[0].visitedAt, 30);
  assert.equal(new Set(result.map(d => d.url)).size, 20);
  assert.equal(app.recent(result, null, 'привет')[0].url, documents[24].url);
  assert.equal(app.recent(result, null, '世界').length, 1);
  assert.equal(app.recent(result, null, 'no match').length, 0);
  const encoded = { url: 'https://example.org/My%20r%C3%A9sum%C3%A9/C%23-guide.md', title: 'Guide', visitedAt: 1 };
  for (const query of ['my résumé', 'my%20r%c3%a9', 'c#-guide.md']) {
    assert.deepEqual(app.recent([encoded], null, query), [encoded]);
  }
  assert.deepEqual(app.recent([{ url: 'javascript:x', title: 'x', visitedAt: 1 }]), []);
});

test('command registry keeps native input and consumes only matching contexts', async () => {
  const app = await ready;
  for (const extra of [{ composing: true }, { altGraph: true }, { dialogOpen: true }, { cancelable: false }]) {
    assert.deepEqual(app.command({ key: 'f', primary: true, ...extra }), { command: null, consume: false });
  }
  assert.equal(app.command({ key: 'F6', context: 'source' }).consume, false);
  assert.equal(app.command({ key: 'a', context: 'source' }).consume, false);
  assert.equal(app.command({ key: 's', primary: true, context: 'source' }).command, 'file.save');
  assert.equal(app.command({ key: 's', primary: true, context: 'search' }).consume, false);
  assert.equal(app.command({ key: 'Enter', primary: true, context: 'replacement' }).command, 'search.replaceAll');
});

test('Zig view state keeps responsive settings and rejects invalid transitions atomically', async () => {
  const app = await ready;
  app.transition('settings', { theme: 'dark', autoRefresh: true, autoRefreshInterval: 5 });
  assert.equal(app.transition('theme').settings.theme, 'auto');
  assert.equal(app.transition('mobile', true).tocOpen, false);
  assert.equal(app.transition('mobile', false).tocOpen, true);
  assert.equal(app.transition('preview', false).previewVisible, false);
  assert.throws(() => app.transition('preview', 'wrong'), /failed/);
  const view = app.transition('search', true);
  assert.equal(view.previewVisible, false);
  assert.equal(view.searchOpen, true);
  assert.equal(view.replacementOpen, true);
  assert.equal(view.refreshMilliseconds, 5000);
});

test('request tokens discard superseded fetches and saves for replaced documents', async () => {
  const app = await ready;
  const first = app.begin('refresh');
  const second = app.begin('refresh');
  const save = app.begin('save');
  assert.equal(app.current('refresh', first), false);
  assert.equal(app.current('refresh', second), true);
  assert.equal(app.current('save', save), true);
  app.invalidate();
  assert.equal(app.current('save', save), false);
  assert.equal(app.current('refresh', second), false);
});

test('portable UI decisions validate filenames, saves and search seeds', async () => {
  const app = await ready;
  assert.equal(app.ui('file', { protocol: 'javascript:', href: 'javascript:x', name: 'a:/b.md', fallback: 'Untitled.md' }).sourceUrl, '');
  assert.equal(app.ui('file', { name: 'a:/b.md', fallback: 'Untitled.md' }).fileName, 'a-b.md');
  assert.equal(app.ui('editor', { local: true }).saveEffect, 'original');
  assert.equal(app.ui('editor', { handle: true }).saveEffect, 'write');
  const local = app.ui('file', { protocol: 'file:', pathname: '/home/oleg/My%20Docs/notes.md' });
  assert.equal(local.directoryPath, '/home/oleg/My%20Docs');
  assert.equal(app.ui('file', { protocol: 'file:', pathname: '/notes.md' }).directoryPath, '/');
  assert.equal(app.ui('file', { protocol: 'https:', pathname: '/docs/notes.md' }).directoryPath, '');
  const initial = app.ui('editor', { local: true, directoryPath: '/home/oleg/My Docs' });
  assert.equal(initial.status, 'Saved');
  assert.equal(initial.directoryPath, '/home/oleg/My Docs');
  const saved = app.ui('editor', { handle: true, local: true, directoryPath: initial.directoryPath });
  assert.equal(saved.status, 'Saved');
  assert.equal(saved.directoryPath, initial.directoryPath);
  const dirty = app.ui('editor', { handle: true, dirty: true, directoryPath: initial.directoryPath });
  assert.equal(dirty.status, 'Unsaved');
  assert.equal(dirty.directoryPath, initial.directoryPath);
  assert.equal(app.ui('editor', {}).status, 'Unsaved');
  assert.equal(app.ui('editor', { hasSource: true }).status, 'Saved');
  assert.equal(initial.canSave, false);
  assert.equal(app.ui('editor', {}).canSave, false);
  assert.equal(app.ui('editor', { handle: true }).canSave, true);
  assert.equal(app.ui('editor', { local: true, dirty: true }).status, 'Unsaved');
  assert.equal(app.ui('editor', { dirty: true }).openEffect, 'confirm');
  assert.equal(app.ui('seed', { selection: '😀'.repeat(129) }), null);
  assert.equal(app.ui('seed', { selection: 'one\ntwo' }), null);
  assert.equal(app.ui('seed', { selection: 'word' }), 'word');
  assert.equal(app.ui('output', { key: 'lineHeight', value: 1.6 }), '1.60');
});

test('message policy handles restart with fresh core state and rejects unknown actions', async () => {
  const { instance } = await WebAssembly.instantiate(fs.readFileSync('zig-out/extension/app.wasm'), {});
  const fresh = new App(instance);
  assert.equal(fresh.message({ action: 'unknown' }), null);
  const request = fresh.message({ action: 'fetchSource', senderUrl: 'file:///tmp/a.zig' });
  assert.equal(request.effect, 'fetch');
  assert.equal(request.url, 'file:///tmp/a.zig');
  assert.equal(request.accept, 'text/plain,text/*;q=0.9,*/*;q=0.1');
  assert.equal(fresh.message({ action: 'openEditor', senderUrl: 'file:///tmp/a.md' }).url, '');
  assert.equal(fresh.message({ action: 'closeEditor', returnTabId: -1 }).returnTabId, null);
});

test('HTML entry points accept only local HTML files and offer matching picker types', async () => {
  const app = await ready;
  for (const name of ['page.html', 'page.htm', 'My page.HtMl', '世界.HTM']) {
    const file = app.ui('file', { protocol: 'file:', name, pathname: `/${name}` });
    assert.equal(file.canEditHtml, true);
    assert.equal(file.language, 'html');
    assert.equal(app.ui('file', { protocol: 'https:', name }).canEditHtml, false);
  }
  for (const name of ['page.html.bak', 'page.xhtml', 'page.md', 'page.html/']) {
    assert.equal(app.ui('file', { protocol: 'file:', name }).canEditHtml, false);
  }
  assert.equal(app.ui('file', { protocol: 'file:', name: 'dir.html', pathname: '/dir.html/' }).canEditHtml, false);
  const menu = app.ui('htmlMenu');
  assert.equal(menu.documentUrlPatterns.length, 48);
  assert.ok(menu.documentUrlPatterns.includes('file:///*.HtMl?*'));
  assert.ok(menu.documentUrlPatterns.every(pattern => pattern.startsWith('file:///')));
  assert.deepEqual(app.ui('picker', { language: 'html' }).types[0].accept, { 'text/html': ['.html', '.htm'] });
  assert.match(app.ui('editor', { name: 'page.htm', language: 'html' }).title, /HTML Editor$/);
  const request = app.message({ action: 'openLocalHtmlEditor', returnTabId: 42 });
  assert.equal(request.effect, 'openLocalHtmlEditor');
  assert.equal(request.returnTabId, 42);
});

test('preview scripts require an explicit state change and keep an opaque sandbox', async () => {
  const { instance } = await WebAssembly.instantiate(fs.readFileSync('zig-out/extension/app.wasm'), {});
  const app = new App(instance);
  assert.equal(app.transition('preview', true).previewScripts, false);
  assert.equal(app.ui('htmlPreview').sandbox, '');
  const view = app.transition('previewScripts', true);
  const enabled = app.ui('htmlPreview', { scripts: view.previewScripts });
  assert.equal(enabled.sandbox, 'allow-scripts');
  assert.match(enabled.policy, /script-src 'unsafe-inline'/);
  assert.throws(() => app.transition('previewScripts', 'true'), /failed/);
  assert.equal(app.transition('previewScripts', false).previewScripts, false);
  assert.doesNotMatch(app.ui('htmlPreview').policy, /unsafe-inline.*script-src/);
});
