'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');

function read(relativePath) {
  return readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
}

test('packages a CSP-safe editor with the shared renderer and sanitizer', () => {
  const manifest = read('extension/manifest.json');
  const editor = read('extension/editor.html');
  const editorScript = read('extension/js/editor.js');
  const editorStyles = read('extension/css/editor.css');
  const contentScript = read('extension/js/content.js');
  const background = read('extension/js/background.js');

  assert.match(manifest, /"js\/sanitizer\.js", "js\/content\.js"/);
  assert.match(editor, /<textarea id="zig-editor-source"/);
  assert.match(editor, /id="zig-editor-highlight" aria-hidden="true"/);
  assert.match(editor, /id="zig-editor-line-numbers" aria-hidden="true"/);
  assert.match(editor, /id="return-viewer"/);
  assert.match(editor, /<dialog id="return-dialog"/);
  assert.match(editor, /id="save-return"/);
  assert.match(editor, /id="discard-return"/);
  assert.match(editor, /id="cancel-return"/);
  assert.match(editor, /id="editor-search"[^>]*role="search"[^>]*hidden/);
  assert.match(editor, /id="editor-search-query"[^>]*type="search"/);
  assert.match(editor, /id="editor-search-case"[^>]*type="checkbox"/);
  assert.match(editor, /id="editor-search-word"[^>]*type="checkbox"/);
  assert.match(editor, /id="editor-search-regex"[^>]*type="checkbox"/);
  assert.match(editor, /id="editor-replace-toggle"[^>]*aria-controls="editor-replace-row"/);
  assert.match(editor, /id="editor-replace-toggle"[^>]*aria-expanded="false"/);
  assert.match(editor, /id="editor-replace-toggle"[^>]*aria-pressed="false"/);
  assert.match(editor, /id="editor-replace-row"[^>]*hidden/);
  assert.match(editor, /id="editor-replace-query"[^>]*type="text"/);
  assert.match(editor, /id="editor-replace-query"[^>]*placeholder="Replace \(\$1, \$2, …\)"/);
  assert.match(editor, /id="editor-replace-one"[^>]*>Replace</);
  assert.match(editor, /id="editor-replace-all"[^>]*>Replace All</);
  assert.match(editor, /src="js\/sanitizer\.js"/);
  assert.doesNotMatch(editor, /editor-keymap/);
  assert.doesNotMatch(editor, /<script(?![^>]+src=)/);
  assert.match(editorScript, /ZigMarkdownSanitizer\.sanitize/);
  assert.match(editorScript, /renderSource\('markdown', sourceInput\.value\)/);
  assert.match(editorScript, /sourceHighlight\.scrollTop = sourceInput\.scrollTop/);
  assert.match(editorScript, /sourceLineNumbers\.scrollTop = sourceInput\.scrollTop/);
  assert.match(editorScript, /function renderLineNumbers\(\)/);
  assert.match(editorScript, /origin\.scrollHeight - origin\.clientHeight/);
  assert.match(editorScript, /const atEnd = originRange > 0/);
  assert.match(editorScript, /atEnd \? targetRange/);
  assert.match(editorScript, /preview\.addEventListener\('scroll', handlePreviewScroll/);
  assert.match(editorStyles, /#zig-editor-shell \{[^}]*height: 100vh;/s);
  assert.match(editorStyles, /#zig-md-document \{[^}]*scrollbar-width: none;/s);
  assert.match(editorStyles, /#zig-md-document::\-webkit-scrollbar \{[^}]*width: 0;/s);
  assert.match(editorScript, /state\.renderer\.moveEditor\(command\)/);
  assert.match(editorScript, /state\.renderer\.searchEditor\(query, searchOptions\(\)\)/);
  assert.match(editorScript, /state\.renderer\.substituteEditor\(replaceQuery\.value, replaceEveryMatch\)/);
  assert.match(editorScript, /function setReplacementOpen\(open, focusReplacement = false\)/);
  assert.match(editorStyles, /#editor-replace-toggle\[aria-pressed='true'\]/);
  assert.match(editorScript, /event\.key\.toLowerCase\(\) === 'f'/);
  assert.match(editorScript, /event\.key\.toLowerCase\(\) === 'h'/);
  assert.match(editorScript, /NodeFilter\.SHOW_TEXT/);
  assert.match(editorScript, /state\.renderer\?\.setEditorSource/);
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
