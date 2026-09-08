'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const languages = require('../extension/js/source-languages.js');
const { App } = require('../extension/js/app.js');
test.before(async () => {
  const { instance } = await WebAssembly.instantiate(require('node:fs').readFileSync('zig-out/extension/app.wasm'), {});
  languages.initialize(new App(instance));
});

test('maps supported local source URLs and special filenames', () => {
  const cases = new Map([
    ['file:///tmp/main.ZIG?raw=1', 'zig'],
    ['file:///tmp/CMakeLists.txt', 'cmake'],
    ['file:///tmp/Dockerfile', 'dockerfile'],
    ['file:///tmp/project/BUILD', 'starlark'],
    ['file:///tmp/types.d.ts', 'typescript'],
    ['file:///tmp/hello%20world.rs', 'rust'],
  ]);
  for (const [url, expected] of cases) {
    assert.equal(languages.languageForUrl(url), expected, url);
  }
  assert.equal(languages.fileName('file:///tmp/hello%20world.rs'), 'hello world.rs');
});

test('leaves remote URLs, unsupported dialects, and binary files alone', () => {
  for (const url of [
    'https://example.test/README.md',
    'https://example.test/component.tsx',
    'https://example.test/src/main.zig',
    'https://raw.githubusercontent.com/kristoff-it/superhtml/main/src/Ast.zig',
    'https://example.test/image.svg',
    'file:///tmp/report.html',
    'file:///tmp/report.htm',
    'file:///tmp/report.HTML',
    'https://example.test/archive.zig.zip',
    'data:text/plain,const%20x=1',
  ]) assert.equal(languages.languageForUrl(url), null, url);
});

test('recognizes supported local source URLs without redirect metadata', () => {
  assert.equal(languages.languageForUrl('file:///tmp/main.zig?download=1&raw=1'), 'zig');
  assert.equal(languages.languageForUrl('file:///tmp/Makefile'), 'make');
  assert.equal(languages.languageForUrl('https://example.test/src/main.zig'), null);
  assert.equal(languages.languageForUrl('file:///tmp/main.zig.exe'), null);
  assert.equal(languages.navigationRegexes, undefined);
  assert.equal(languages.redirectRules, undefined);
});

test('shell redirects only match top-level local shell files and preserve their URL', () => {
  const destination = 'chrome-extension://test/source.html';
  const rule = languages.shellRedirectRule(1001, destination);
  const pattern = new RegExp(rule.condition.regexFilter, 'i');
  for (const url of ['file:///tmp/build.sh', 'file:///tmp/hello%20world.SH?raw=1']) {
    assert.equal(pattern.test(url), true, url);
    assert.equal(languages.languageForUrl(url), 'bash');
  }
  for (const url of [
    'https://example.test/build.sh', 'http://example.test/build.sh',
    'file:///tmp/build.sh.zip', 'file:///tmp/main.zig', 'file:///tmp/index.html',
    'file:///tmp/file.txt?name=build.sh', 'file:///tmp/build.sh/file.txt',
  ]) assert.equal(pattern.test(url), false, url);
  assert.deepEqual(rule.condition.resourceTypes, ['main_frame']);
  assert.equal(rule.action.redirect.regexSubstitution, `${destination}#\\0`);
});
