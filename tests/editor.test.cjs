'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const keymap = require('../extension/js/editor-keymap.js');

function read(relativePath) {
  return readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
}

test('moves through Markdown without splitting Unicode scalar values', () => {
  const source = '# One\nabc\nde\n## Two\n😀word next';
  assert.equal(keymap.move(source, 2, 'left'), 1);
  assert.equal(keymap.move(source, 2, 'right'), 3);
  assert.equal(keymap.move(source, 8, 'down'), 12);
  assert.equal(keymap.move(source, 12, 'up'), 8);
  assert.equal(keymap.move(source, 0, 'heading-next'), 13);
  assert.equal(keymap.move(source, source.length, 'heading-previous'), 13);
  assert.equal(keymap.move(source, 20, 'word-forward'), 22);
  assert.equal(keymap.move(source, 22, 'word-backward'), 16);
  assert.equal(keymap.move(source, 22, 'left'), 20);
  assert.equal(keymap.move(source, 20, 'right'), 22);
});

test('packages a CSP-safe editor with the shared renderer and sanitizer', () => {
  const manifest = read('extension/manifest.json');
  const editor = read('extension/editor.html');
  const editorScript = read('extension/js/editor.js');
  const contentScript = read('extension/js/content.js');
  const background = read('extension/js/background.js');

  assert.match(manifest, /"js\/sanitizer\.js", "js\/content\.js"/);
  assert.match(editor, /<textarea id="zig-editor-source"/);
  assert.match(editor, /id="zig-editor-highlight" aria-hidden="true"/);
  assert.match(editor, /id="return-viewer"/);
  assert.match(editor, /<dialog id="return-dialog"/);
  assert.match(editor, /id="save-return"/);
  assert.match(editor, /id="discard-return"/);
  assert.match(editor, /id="cancel-return"/);
  assert.match(editor, /src="js\/sanitizer\.js"/);
  assert.match(editor, /src="js\/editor-keymap\.js"/);
  assert.doesNotMatch(editor, /<script(?![^>]+src=)/);
  assert.match(editorScript, /ZigMarkdownSanitizer\.sanitize/);
  assert.match(editorScript, /renderSource\('markdown', sourceInput\.value\)/);
  assert.match(editorScript, /sourceHighlight\.scrollTop = sourceInput\.scrollTop/);
  assert.match(editorScript, /showOpenFilePicker/);
  assert.match(editorScript, /showSaveFilePicker/);
  assert.match(editorScript, /event\.isComposing/);
  assert.match(editorScript, /event\.preventDefault\(\)/);
  assert.match(editorScript, /if \(await save\(\) && !isDirty\(\)\) returnToViewer\(\)/);
  assert.match(editorScript, /state\.allowClose \|\| !isDirty\(\)/);
  assert.match(contentScript, /action: 'openEditor'/);
  assert.match(background, /chrome\.tabs\.create/);
  assert.match(background, /chrome\.tabs\.update/);
  assert.match(background, /chrome\.tabs\.remove/);
});
