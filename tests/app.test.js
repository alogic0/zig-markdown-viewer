import { assert, test, newApp } from './suite.js';
import '../extension/js/command-palette.js';
import '../extension/js/docx.js';

const ready = newApp();

test('Zig settings preserve defaults and validate stored input', async () => {
  const app = await ready;
  assert.deepEqual(app.settings(), {
    enabled: true, sourceViewer: true, rememberRecent: true, theme: 'auto', centered: true,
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

test('recent history respects opt-out and skips new web queries and fragments', async () => {
  const app = await ready;
  assert.equal(app.settings({rememberRecent: false}).rememberRecent, false);
  const doc = { url: 'https://docs.example/guide.md', title: 'Guide', visitedAt: 5 };
  for (const suffix of ['?id=4', '#section', '?a=b#part']) {
    const link = { ...doc, url: doc.url + suffix };
    assert.deepEqual(app.recent([doc], link), [doc]);
    assert.deepEqual(app.recent([link]), [link], 'existing links stay available until cleared');
  }
  assert.deepEqual(app.recent([], doc), [doc]);
});

test('application ABI rejects malformed requests and recovers after memory growth', async () => {
  const app = await ready;
  assert.equal(app.exports.appVersion(), 2);
  assert.throws(() => new ZigViewerApp.App({ exports: { appVersion: () => 1 } }), /Unsupported application ABI/);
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

test('Word packaging rejects truncated frames and keeps the JSON request limit', async () => {
  const { exports } = await ready;
  try {
    for (const frame of [[3, 0, 0], [255, 255, 255, 255], Array(17).fill(0)]) {
      const pointer = exports.appAllocateDocx(frame.length);
      new Uint8Array(exports.memory.buffer, pointer, frame.length).set(frame);
      assert.equal(exports.appDispatch(18, frame.length), 0);
      assert.equal(exports.appStatus(), 4);
    }
    const large = 8 * 1024 * 1024 + 1;
    assert.ok(exports.appAllocateDocx(large));
    assert.equal(exports.appDispatch(1, large), 0);
    assert.equal(exports.appStatus(), 1);
    assert.equal(exports.appAllocateDocx(128 * 1024 * 1024 + 1), 0);
    assert.equal(exports.appStatus(), 1);
  } finally { exports.appRelease(); }
});

test('Word snapshots preserve browser list values and split wide rows without losing content', async () => {
  const app = await newApp();
  const sample = document.createElement('template');
  sample.innerHTML = '<ol reversed><li>first</li><li hidden>hidden</li><li value="-3">last</li></ol>' +
    '<table><tr>' + '<td>item</td>'.repeat(63) + '<td>last cell</td></tr></table>';
  const frame = ZigMarkdownDocx.snapshot(sample.content, 'https://example.org/view.md');
  const first = app.docx(frame);
  const xml = new TextDecoder().decode(first);
  assert.match(xml, /<w:startOverride w:val="2"\/>/);
  assert.match(xml, /<w:startOverride w:val="-3"\/>/);
  assert.doesNotMatch(xml, /hidden/);
  assert.equal(xml.match(/<w:tr>/g).length, 2);
  assert.equal(xml.match(/>item<\/w:t>/g).length, 63);
  assert.match(xml, />last cell<\/w:t>/);
  assert.throws(() => app.docx(frame.slice(0, -1)), /Unable to package/);
  assert.equal(app.exports.appOutputLength(), 0);
  assert.equal(app.settings().enabled, true);
  const again = app.docx(frame);
  assert.equal(again.length, first.length);
  assert.ok(again.every((byte, i) => byte === first[i]));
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

test('command catalog shares dispatch bindings, platform labels and contextual availability', async () => {
  const app = await ready;
  const { searchKey } = ZigEditorPalette;
  const facts = { ready: true, markdown: false, canUndo: true, searchOpen: true, hasMatches: true };
  const registry = app.commandCatalog(facts);
  const byId = new Map(registry.commands.map(command => [command.id, command]));
  assert.equal(byId.size, registry.commands.length);
  assert.deepEqual(registry.conflicts, []);
  assert.ok(byId.get('heading.open').unavailable);
  assert.ok(byId.get('editor.redo').unavailable);
  assert.equal(byId.get('editor.undo').unavailable, null);
  assert.equal(byId.get('search.next').unavailable, null);
  assert.ok(byId.get('search.replaceAll').unavailable);
  for (const binding of registry.bindings) {
    assert.ok(byId.has(binding.command));
    assert.equal(app.command({
      key: binding.key, primary: !!binding.primary, shift: !!binding.shift, alt: !!binding.alt,
      context: binding.context || 'page', searchOpen: !!binding.search_open,
    }).command, binding.command);
  }
  const mac = app.commandCatalog({ ...facts, compact: true, mac: true });
  assert.deepEqual(mac.bindings, []);
  const macCommands = new Map(mac.commands.map(command => [command.id, command]));
  const palette = byId.get('workbench.palette.open');
  const macPalette = macCommands.get('workbench.palette.open');
  assert.equal(palette.keys, 'Ctrl+Shift+P');
  assert.equal(palette.aria, 'Control+Shift+P');
  assert.equal(macPalette.keys, 'Command+Shift+P');
  assert.equal(macPalette.aria, 'Meta+Shift+P');
  assert.equal(searchKey('⇧⌘P'), searchKey(macPalette.keys));
  assert.equal(searchKey('⌘⇧P'), searchKey(macPalette.keys));
  assert.equal(searchKey('cmd + Shift + P'), searchKey(macPalette.keys));
  assert.equal(searchKey('control+shift+p'), searchKey(palette.keys));
  assert.equal(macCommands.get('heading.open').keys, 'Option+Shift+H');
  assert.equal(macCommands.get('heading.open').aria, 'Alt+Shift+H');
  assert.equal(macCommands.get('editor.cursor.wordNext').keys, 'Option+ArrowRight');
  assert.equal(byId.get('editor.cursor.wordNext').keys, 'Ctrl+ArrowRight');
  assert.equal(byId.get('search.close').keys, 'Escape');
  assert.equal(byId.get('search.close').reference, 'Escape (Find field focused) · Escape (Replacement field focused)');
  assert.equal(byId.get('line.open').reference, 'Ctrl+G (Source focused, Find closed)');
  assert.equal(byId.get('view.return').reference, 'Unbound');
  assert.equal(registry.hints, 'Ctrl+F Find · Ctrl+H Find and replace · Ctrl+O Open document · Ctrl+S Save');
  assert.ok(!registry.bindings.some(b => b.command === 'view.return' || b.command === 'view.theme.cycle'));
  assert.equal(app.command({ key: '/', primary: true, shift: true }).command, 'workbench.shortcuts.open');
  assert.equal(app.command({ key: '?', primary: true, shift: true }).command, 'workbench.shortcuts.open');
  for (const guard of [{ composing: true }, { altGraph: true }, { cancelable: false }, { dialogOpen: true }]) {
    assert.equal(app.command({ key: 'P', primary: true, shift: true, ...guard }).consume, false);
  }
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
  const fresh = await newApp();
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
  const app = await newApp();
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
