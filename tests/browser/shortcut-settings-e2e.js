import { assert } from './assert.js';

export async function checkShortcutSettings(worker, { open, reload, evaluate, command, press, waitFor }) {
  const url = new URL('/editor.html', worker.url).href;
  const first = await open(url);
  const other = await open(url);
  const byId = id => 'document.getElementById(' + JSON.stringify(id) + ')';
  const click = (tab, id) => evaluate(tab, byId(id) + '.click()');
  const state = tab => evaluate(tab, 'chrome.storage.local.get("editorKeybindings").then(s => s.editorKeybindings)');
  const mac = await evaluate(first, '/mac/i.test(navigator.userAgentData?.platform || navigator.platform)');
  const primary = mac ? 4 : 2;
  const key = mac ? 'Command' : 'Ctrl';
  const text = (tab, id) => evaluate(tab, byId(id) + '.textContent');
  const theme = 'document.documentElement.dataset.zigMarkdownTheme';
  const dirty = byId('zig-editor-source') + '.value === "Unsaved buffer" && ' + byId('zig-editor-state') + '.classList.contains("is-dirty")';
  async function edit(tab, query) {
    await waitFor(tab, byId('zig-editor-source') + '.value.length > 0');
    await click(tab, 'open-shortcuts');
    await command(tab, 'Input.insertText', { text: query });
    await click(tab, 'shortcut-edit');
    await waitFor(tab, '!' + byId('shortcut-settings') + '.hidden');
  }
  async function capture(tab, glyph, code, id, modifiers) {
    await click(tab, 'shortcut-record');
    await press(tab, glyph, code, id, modifiers);
  }
  async function close(tab) {
    await evaluate(tab, `document.querySelector('#command-dialog [aria-label="Close command dialog"]').click()`);
    await waitFor(tab, '!' + byId('command-dialog') + '.open');
  }
  await waitFor(first, byId('zig-editor-source') + '.value.length > 0');
  await evaluate(first, byId('zig-editor-source') + '.focus(); ' + byId('zig-editor-source') + '.select()');
  await command(first, 'Input.insertText', { text: 'Unsaved buffer' });
  await waitFor(first, dirty);
  await edit(first, 'Change color theme');
  await command(first, 'Emulation.setDeviceMetricsOverride', { width: 320, height: 240, deviceScaleFactor: 1, mobile: false }, async () => {
    assert.ok(await evaluate(first, `(() => {
      const dialog = document.querySelector('#command-dialog').getBoundingClientRect();
      const end = document.querySelector('#shortcut-reset');
      end.scrollIntoView({ block: 'nearest' });
      const rect = end.getBoundingClientRect();
      return dialog.top >= 0 && dialog.bottom <= innerHeight && rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight;
    })()`), 'shortcut editing controls clipped at 320×240');
  });
  await capture(first, 'g', 'KeyG', 71, primary);
  assert.match(await text(first, 'shortcut-feedback'), /Already assigned in this context/);
  assert.ok(await evaluate(first, byId('shortcut-save') + '.hidden'));
  await press(first, 'Escape', 'Escape', 27);
  await waitFor(first, byId('shortcut-cancel') + '.hidden && ' + byId('command-dialog') + '.open');
  await click(first, 'shortcut-record');
  for (const guard of ['composing','altGraph','foreign','uncancelable']) {
    await evaluate(first, `(() => {
      const event = new KeyboardEvent('keydown', { key:'J', ctrlKey:${mac && guard === 'foreign'}, metaKey:${!mac && guard === 'foreign'},
        altKey:true, shiftKey:true, bubbles:true, cancelable:'${guard}' !== 'uncancelable', isComposing:'${guard}' === 'composing' });
      if ('${guard}' === 'altGraph') Object.defineProperty(event, 'getModifierState', { value: name => name === 'AltGraph' });
      document.getElementById('shortcut-record').dispatchEvent(event);
    })()`);
    assert.ok(await evaluate(first, byId('shortcut-save') + '.hidden'), guard + ' captured a binding');
  }
  // Chrome may process a reserved key before delivering it. Exercise the editor's
  // warning for the case where the event is delivered without opening a browser tab.
  await evaluate(first, `document.getElementById('shortcut-record').dispatchEvent(new KeyboardEvent('keydown', {
    key:'t', ${mac ? 'metaKey' : 'ctrlKey'}: true, bubbles:true, cancelable:true }))`);
  assert.match(await text(first, 'shortcut-feedback'), /may be intercepted/);
  await click(first, 'shortcut-cancel');
  assert.equal(await state(first), undefined);

  await capture(first, 'J', 'KeyJ', 74, 1 | 8);
  await edit(other, 'Back to viewer');
  await capture(other, 'K', 'KeyK', 75, 1 | 8);
  // Signal both editors from one task so the storage writes race even on a serial CDP channel.
  await evaluate(other, `(() => {
    const sync = new BroadcastChannel('save-shortcuts');
    sync.onmessage = () => { sync.close(); document.getElementById('shortcut-save').click(); };
  })()`);
  await evaluate(first, `(() => {
    const sync = new BroadcastChannel('save-shortcuts');
    sync.postMessage('save');
    sync.close();
    document.getElementById('shortcut-save').click();
  })()`);
  await waitFor(first, 'chrome.storage.local.get("editorKeybindings").then(s => s.editorKeybindings?.overrides.length === 2)');
  await waitFor(other, byId('toggle-theme') + '.title.includes("Shift+J")');
  assert.ok(await evaluate(first, dirty), 'recording shortcut modified the source');
  await close(first);
  await close(other);
  await evaluate(first, byId('zig-editor-source') + '.focus()');
  const originalTheme = await evaluate(first, theme);
  await press(first, 'J', 'KeyJ', 74, 1 | 8);
  await waitFor(first, theme + ' !== ' + JSON.stringify(originalTheme));
  await reload(other);
  await waitFor(other, byId('toggle-theme') + '?.title.includes("Shift+J")');
  await click(other, 'open-commands');
  await command(other, 'Input.insertText', { text: (mac ? 'Option' : 'Alt') + '+Shift+J' });
  assert.equal(await evaluate(other, byId('command-results') + '.firstElementChild.dataset.command'), 'view.theme.cycle');
  await close(other);
  await edit(other, 'Toggle preview');
  await click(other, 'shortcut-remove');
  await waitFor(first, '!' + byId('toggle-preview') + '.hasAttribute("aria-keyshortcuts")');
  await close(other);
  const wasHidden = await evaluate(other, byId('editor-preview-pane') + '.hidden');
  await press(other, '\\', 'Backslash', 220, primary);
  assert.equal(await evaluate(other, byId('editor-preview-pane') + '.hidden'), wasHidden);
  await edit(other, 'Toggle preview');
  await click(other, 'shortcut-restore');
  await waitFor(first, byId('toggle-preview') + '.title.includes(' + JSON.stringify(key + '+\\') + ')');
  await click(other, 'shortcut-reset');
  await waitFor(first, 'chrome.storage.local.get("editorKeybindings").then(s => !s.editorKeybindings)');
  await waitFor(first, '!' + byId('toggle-theme') + '.hasAttribute("aria-keyshortcuts")');
  assert.ok(await evaluate(first, dirty));
  await close(other);
  const future = { version: 8, overrides: [{ slot: 'future', chord: { key: 'Q', alt: true } }] };
  await evaluate(other, 'chrome.storage.local.set({editorKeybindings:' + JSON.stringify(future) + '})');
  await reload(other);
  await edit(other, 'Change color theme');
  await waitFor(other, byId('shortcut-record') + '.disabled && ' + byId('shortcut-feedback') + '.textContent.includes("newer version")');
  assert.deepEqual(await state(other), future);
  await click(other, 'shortcut-reset');
  await waitFor(other, 'chrome.storage.local.get("editorKeybindings").then(s => !s.editorKeybindings)');
  await close(other);
  const unknown = { slot: 'edition.futureCommand', chord: { key: 'Q', alt: true, primary: false, shift: false } };
  const invalid = { slot: 'view.theme.cycle', chord: { key: 'F6' } };
  await evaluate(other, 'chrome.storage.local.set({editorKeybindings:' + JSON.stringify({ version: 1, overrides: [unknown, invalid] }) + '})');
  await reload(other);
  await edit(other, 'Change color theme');
  await capture(other, 'J', 'KeyJ', 74, 1 | 8);
  await click(other, 'shortcut-save');
  await waitFor(first, byId('toggle-theme') + '.title.includes("Shift+J")');
  assert.ok((await state(other)).overrides.some(item => item.slot === unknown.slot));
  await click(other, 'shortcut-reset');
  await waitFor(first, '!' + byId('toggle-theme') + '.hasAttribute("aria-keyshortcuts")');
  await close(other);
  await edit(other, 'Toggle bold');
  await capture(other, 'F8', 'F8', 119, 0);
  await click(other, 'shortcut-save');
  await waitFor(other, byId('shortcut-feedback') + '.textContent === "Shortcut saved."');
  await close(other);
  await edit(other, 'Select all matching occurrences');
  await capture(other, 'F9', 'F9', 120, 0);
  await click(other, 'shortcut-save');
  await waitFor(other, byId('shortcut-feedback') + '.textContent === "Shortcut saved."');
  await close(other);
  const source = byId('zig-editor-source');
  await evaluate(first, source + '.focus(); ' + source + '.select()');
  await command(first, 'Input.insertText', { text: 'two two' });
  await evaluate(first, source + '.setSelectionRange(0, 3)');
  await press(first, 'b', 'KeyB', 66, primary);
  assert.equal(await evaluate(first, source + '.value'), 'two two');
  await press(first, 'F8', 'F8', 119);
  assert.equal(await evaluate(first, source + '.value'), '**two** two');
  await press(first, 'F9', 'F9', 120);
  await waitFor(first, byId('editor-selection-count') + '.textContent === "2 selections"');
  await command(first, 'Input.insertText', { text: 'one' });
  assert.equal(await evaluate(first, source + '.value'), '**one** one');
  await edit(other, 'Toggle bold');
  await click(other, 'shortcut-reset');
  await waitFor(first, 'chrome.storage.local.get("editorKeybindings").then(s => !s.editorKeybindings)');
  await close(other);
  console.log('Chromium shortcut settings passed recording, conflicts, protected keys, storage recovery, cross-tab changes, formatting and occurrence editing');
}
