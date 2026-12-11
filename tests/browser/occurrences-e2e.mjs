import assert from 'node:assert/strict';

export async function checkOccurrences({ worker, origin, open, command, evaluate, press, waitFor }) {
  for (const [suffix, language] of [['md', 'Markdown'], ['html', 'HTML']]) {
    const url = new URL('/editor.html', worker.url);
    url.searchParams.set('url', origin + '/compact.' + suffix);
    const tab = await open(url.href);
    const src = 'document.querySelector("#zig-editor-source")';
    const status = 'document.querySelector("#editor-selection-count").textContent';
    const read = () => evaluate(tab, src + '.value');
    const count = n => waitFor(tab, status + ' === ' + JSON.stringify(n + (n === 1 ? ' selection' : ' selections')));
    const key = (key, code, vk, modifiers) => press(tab, key, code, vk, modifiers);
    await waitFor(tab, 'document.querySelector("#source-heading").textContent === ' + JSON.stringify(language) +
      ' && document.querySelector("#zig-editor-name").textContent === "compact.' + suffix + '"');
    const modifier = await evaluate(tab, '/mac/i.test(navigator.userAgentData?.platform || navigator.platform) ? 4 : 2');
    const undo = () => key('z', 'KeyZ', 90, modifier);
    const all = () => key('L', 'KeyL', 76, modifier | 8);
    const next = () => key('d', 'KeyD', 68, modifier);
    const caret = (a, b = a, direction = 'forward') => evaluate(tab, src + '.focus(); ' + src + '.setSelectionRange(' + [a, b, JSON.stringify(direction)] + ')');
    async function reset(text) {
      await evaluate(tab, src + '.value=' + JSON.stringify(text) + '; ' + src + '.dispatchEvent(new Event("input", {bubbles:true}))');
      await caret(0);
    }

    await reset('猫go! 猫go? 猫go.');
    await caret(6);
    await next();
    assert.equal(await evaluate(tab, src + '.value.slice(' + src + '.selectionStart,' + src + '.selectionEnd)'), '猫go');
    await next();
    await count(2);
    await next();
    await count(3);
    assert.equal(await evaluate(tab, src + '.selectionStart'), 0, 'next occurrence did not wrap the primary');
    assert.equal(await evaluate(tab, 'CSS.highlights.get("zig-editor-secondary-selection").size'), 2);
    await command(tab, 'Input.insertText', { text: 'e\u0301' });
    assert.equal(await read(), 'é! é? é.');
    assert.equal(await evaluate(tab, 'document.querySelectorAll(".zig-editor-secondary-caret").length'), 2);
    await key('Backspace', 'Backspace', 8);
    assert.equal(await read(), '! ? .', 'Backspace split a grapheme or removed only the primary');
    await undo(); await undo();
    assert.equal(await read(), '猫go! 猫go? 猫go.');
    await count(3);
    await key('Z', 'KeyZ', 90, modifier | 8);
    assert.equal(await read(), 'é! é? é.');
    await key('Escape', 'Escape', 27);
    await count(1);

    await reset('cat|cat|cat');
    await caret(4, 7, 'backward');
    await key('P', 'KeyP', 80, modifier | 8);
    await waitFor(tab, 'document.querySelector("#command-dialog").open');
    await command(tab, 'Input.insertText', { text: 'Select all matching occurrences' });
    await key('Enter', 'Enter', 13);
    await count(3);
    assert.ok(await evaluate(tab, 'document.activeElement === ' + src));
    assert.equal(await evaluate(tab, src + '.selectionDirection'), 'backward');
    const copied = await evaluate(tab, '(() => { const d = new DataTransfer(); const e = new ClipboardEvent("copy",{clipboardData:d,bubbles:true,cancelable:true}); ' +
      src + '.dispatchEvent(e); return [e.defaultPrevented, d.getData("text/plain")]; })()');
    assert.deepEqual(copied, [true, 'cat\ncat\ncat']);
    await key('x', 'KeyX', 88, modifier);
    assert.equal(await read(), '||');
    await key('v', 'KeyV', 86, modifier);
    assert.equal(await read(), 'cat\ncat\ncat|cat\ncat\ncat|cat\ncat\ncat', 'platform clipboard paste changed occurrence ordering');
    await undo(); await undo(); await count(3);
    assert.equal(await evaluate(tab, src + '.selectionDirection'), 'backward');

    await command(tab, 'Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
    await count(1);
    await command(tab, 'Input.insertText', { text: '日本' });
    assert.equal(await read(), 'cat|日本|cat', 'composition edited secondary ranges');
    await caret(0, 3); await all(); await count(2);
    await key('f', 'KeyF', 70, modifier); await count(1);
    await key('Escape', 'Escape', 27);
    await caret(0, 3); await all(); await count(2);
    const point = await evaluate(tab, '(() => { const r=' + src + '.getBoundingClientRect(); return {x:r.left+12,y:r.top+10}; })()');
    for (const type of ['mousePressed', 'mouseReleased']) await command(tab, 'Input.dispatchMouseEvent', { type, ...point, button:'left', clickCount:1 });
    await count(1);

    await reset('one one');
    await caret(0, 3); await all(); await count(2);
    if (language === 'Markdown') {
      await key('b', 'KeyB', 66, modifier);
      assert.equal(await read(), '**one** one', 'formatting must act on the primary selection');
    } else {
      await key('ArrowDown', 'ArrowDown', 40, 1 | 8);
      assert.equal(await read(), 'oneone one', 'duplication must act on the primary selection');
    }
    await count(1); await undo();
    assert.equal(await read(), 'one one');

    await reset('cat👩‍🔬|cat👩‍🔬');
    await caret(0, 3); await all(); await count(2);
    await key('Backspace', 'Backspace', 8);
    await key('Delete', 'Delete', 46);
    assert.equal(await read(), '|', 'forward deletion split an emoji sequence');
    await count(2);
    await command(tab, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await command(tab, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    assert.equal(await read(), '\n|\n', 'Enter did not insert at both carets');
    console.log(language + ' occurrence selection passed keyboard input, clipboard, Unicode deletion, history, pointer, search and IME checks');
  }
}
