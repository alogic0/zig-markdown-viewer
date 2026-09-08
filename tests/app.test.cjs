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
  assert.equal(result.fontSize, 13);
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
