import assert from 'node:assert/strict';

export async function checkEditorNavigation({ worker, open, waitFor, evaluate, command, press }) {
  const tab = await open(new URL('/editor.html', worker.url).href);
  const source = 'document.querySelector("#zig-editor-source")';
  await waitFor(tab, source + '.value.startsWith("# Untitled")');
  const mac = await evaluate(tab, '/mac/i.test(navigator.userAgentData?.platform || navigator.platform)');
  const primary = mac ? 4 : 2, word = mac ? 1 : 2;
  async function setText(text) {
    await evaluate(tab, source + '.focus(); ' + source + '.select()');
    await command(tab, 'Input.insertText', { text });
  }
  const caret = offset => evaluate(tab, source + '.setSelectionRange(' + offset + ',' + offset + ')');
  const range = () => evaluate(tab, `(() => { const s = ${source}; return [s.selectionStart, s.selectionEnd, s.selectionDirection]; })()`);
  const arrow = (key, code, mods = 0) => press(tab, key, key, code, mods);
  const text = 'e\u0301👩🏽‍🔧A next';
  await setText(text);
  await caret(2);
  const foreignPrimary = mac ? 'ctrlKey' : 'metaKey';
  assert.equal(await evaluate(tab, `(() => {
    const key = new KeyboardEvent('keydown', { key: 'ArrowRight', ${foreignPrimary}: true, bubbles: true, cancelable: true });
    return ${source}.dispatchEvent(key);
  })()`), true, 'source navigation consumed a modifier from the other platform');
  await arrow('ArrowRight', 39, 8);
  assert.deepEqual(await range(), [2, 9, 'forward']);
  await arrow('ArrowLeft', 37, 8);
  await arrow('ArrowLeft', 37, 8);
  assert.deepEqual(await range(), [0, 2, 'backward']);
  await arrow('ArrowRight', 39);
  assert.equal((await range())[0], 2);
  await caret(0);
  await arrow('ArrowRight', 39, word);
  assert.equal((await range())[0], 9);
  await arrow('End', 35, primary | 8);
  assert.deepEqual(await range(), [9, text.length, 'forward']);
  async function runFromPalette(label) {
    await evaluate(tab, 'document.querySelector("#open-commands").click()');
    await command(tab, 'Input.insertText', { text: label });
    await press(tab, 'Enter', 'Enter', 13);
  }
  await runFromPalette('Select to document start');
  assert.deepEqual(await range(), [0, 9, 'backward']);

  await setText('same same');
  await caret(1);
  await press(tab, 'L', 'KeyL', 76, primary | 8);
  const count = 'document.querySelector("#editor-selection-count").textContent';
  await waitFor(tab, count + ' === "2 selections"');
  await runFromPalette('Move to document start');
  assert.equal((await range())[0], 0);
  assert.equal(await evaluate(tab, count), '1 selection');
  assert.equal(await evaluate(tab, 'CSS.highlights.has("zig-editor-secondary-selection")'), false);

  const headings = '# First\n\n~~~\n# Literal\n~~~\n\nReal title\n==========';
  await setText(headings);
  await caret(0);
  await arrow('ArrowDown', 40, primary | 1);
  assert.equal((await range())[0], headings.indexOf('Real title'));
  await arrow('ArrowUp', 38, primary | 1 | 8);
  assert.deepEqual(await range(), [0, headings.indexOf('Real title'), 'backward']);

  await setText('123456789\nx\nabcdefghi\nlast');
  await caret(8);
  await arrow('ArrowDown', 40);
  assert.equal((await range())[0], 11);
  await arrow('ArrowDown', 40);
  assert.equal((await range())[0], 20, 'Chromium must retain the preferred visual column past a short line');
  const long = 'abcdefghij'.repeat(35);
  await setText(long + '\n' + Array.from({length: 120}, (_, i) => 'row ' + i).join('\n'));
  await evaluate(tab, source + '.style.cssText += ";width:220px;height:100px;padding:0;white-space:pre-wrap;overflow-wrap:anywhere;"');
  await caret(4);
  await arrow('ArrowDown', 40, 8);
  const visual = await range();
  assert.ok(visual[0] === 4 && visual[1] > 4 && visual[1] < long.length && visual[2] === 'forward');
  await arrow('PageDown', 34, 8);
  assert.ok((await range())[1] > visual[1]);
  await caret(4);
  await runFromPalette('Move to next visual line');
  const paletteMove = await range();
  assert.ok(paletteMove[0] === paletteMove[1] && paletteMove[0] === visual[1], 'keyboard and palette should reach the same wrapped line');
  // Install a persisted override while this editor is open. F8 must perform one
  // browser-layout movement even though its native key has no movement behavior.
  await evaluate(tab, `chrome.storage.local.set({ editorKeybindings: { version: 1, overrides: [
    { slot: 'editor.cursor.visualDown', chord: { key: 'F8' } }
  ] } })`);
  await waitFor(tab, `(() => {
    const key = new KeyboardEvent('keydown', { key: 'F8', bubbles: true, cancelable: true });
    return !${source}.dispatchEvent(key);
  })()`);
  await caret(4);
  await press(tab, 'F8', 'F8', 119);
  assert.deepEqual(await range(), paletteMove, 'rebound key should move exactly one wrapped line');
  await evaluate(tab, 'chrome.storage.local.remove("editorKeybindings")');
  await runFromPalette('Select to next page');
  const pageEnd = await range();
  assert.ok(pageEnd[0] === paletteMove[1] && pageEnd[1] > paletteMove[1] && pageEnd[2] === 'forward');
  await caret(10);
  await evaluate(tab, source + '.scrollTop = 0');
  await arrow('ArrowDown', 40, primary);
  assert.ok(await evaluate(tab, source + '.scrollTop > 0'));
  assert.equal((await range())[0], 10);
  await evaluate(tab, source + '.style.cssText = ""');
  await setText(long + '\n' + 'line\n'.repeat(100) + long);
  await caret(0);
  await arrow('End', 35, primary);
  await waitFor(tab, source + '.scrollTop > 0 && ' + source + '.scrollLeft > 0');
  await arrow('Home', 36, primary);
  assert.equal((await range())[0], 0);
  const visible = await evaluate(tab, `(() => {
    const s = ${source};
    return [s.scrollTop, s.scrollLeft, parseFloat(getComputedStyle(s).paddingTop), parseFloat(getComputedStyle(s).paddingLeft)];
  })()`);
  assert.ok(visible[0] <= visible[2] && visible[1] <= visible[3], 'document start is outside the viewport ' + visible);
  console.log('Chromium Unicode navigation passed grapheme, word, heading, directed selection, wrapped line, page and scrolling checks');
}
