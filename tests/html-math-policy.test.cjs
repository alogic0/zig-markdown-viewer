'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const policy = require('../extension/js/html-math-policy.js');

test.before(async () => {
  const { App } = require('../extension/js/app.js');
  const { instance } = await WebAssembly.instantiate(require('node:fs').readFileSync(require('node:path').join(__dirname, '../zig-out/extension/app.wasm')), {});
  policy.initialize(new App(instance));
});

const ns = policy.namespace;

test('accepts only the fixed visual root contract', () => {
  for (const mode of ['zig-math-inline', 'zig-math-display']) {
    assert.equal(policy.allowsElement('span', ns, [
      ['class', `zig-math-html ${mode}`],
      ['aria-hidden', 'true'],
    ], true), true);
  }
  assert.equal(policy.allowsElement('span', ns, [
    ['class', 'zig-math-html zig-math-inline'],
    ['aria-hidden', 'false'],
  ], true), false);
  assert.equal(policy.allowsElement('div', ns, [
    ['class', 'zig-math-html zig-math-inline'],
    ['aria-hidden', 'true'],
  ], true), false);
  assert.equal(policy.allowsElement('span', ns, [
    ['class', 'zig-math-html zig-math-inline attacker'],
    ['aria-hidden', 'true'],
  ], true), false);
});

test('accepts generated box classes and canonical em styles', () => {
  assert.equal(policy.allowsElement('span', ns, [
    ['class', 'zig-math-list zig-math-hlist'],
    ['style', 'width:1.25em;height:2em;vertical-align:-0.5em'],
  ], false), true);
  assert.equal(policy.allowsElement('span', ns, [
    ['class', 'zig-math-shift'],
    ['style', 'width:1.25em;height:2em;vertical-align:-0.5em'],
  ], false), true);
  assert.equal(policy.allowsElement('span', ns, [
    ['class', 'zig-math-position'],
    ['style', 'top:-0.5em'],
  ], false), true);
  assert.equal(policy.allowsElement('span', ns, [
    ['class', 'zig-math-position'],
    ['style', 'left:-0.166666em;top:0em'],
  ], false), true);
  assert.equal(policy.allowsElement('span', ns, [
    ['class', 'zig-math-baseline'],
    ['style', 'width:1.25em;height:2em'],
  ], false), true);
  assert.equal(policy.allowsElement('span', ns, [
    ['class', 'zig-math-anchor'],
    ['style', 'height:1.5em'],
  ], false), true);
  assert.equal(policy.allowsElement('span', ns, [
    ['class', 'zig-math-hbox'],
    ['style', 'width:1.25em;height:2em;vertical-align:-0.5em'],
  ], false), true);
  assert.equal(policy.allowsElement('span', ns, [
    ['class', 'zig-math-glyph'],
    ['style', 'font-size:0.699996em;width:0.5em;height:0.7em;vertical-align:-0.2em'],
  ], false), true);
  assert.equal(policy.allowsElement('span', ns, [
    ['class', 'zig-math-delimiter zig-math-delimiter-vertical zig-math-assembled'],
    ['style', 'width:1em;height:3em;vertical-align:-1em'],
  ], false), true);
  assert.equal(policy.allowsElement('span', ns, [
    ['class', 'zig-math-scope zig-math-color-purple'],
  ], false), true);
  assert.equal(policy.allowsElement('span', ns, [
    ['class', 'zig-math-scope zig-math-list'],
  ], false), false);

  for (const [className, style] of [
    ['zig-math-position', 'left:0em'],
    ['zig-math-position', 'left:0em;top:0em;width:1em'],
    ['zig-math-baseline', 'width:1em;height:1em;vertical-align:0em'],
    ['zig-math-anchor', 'width:0em;height:1em'],
    ['zig-math-hbox', 'width:1em;height:1em'],
    ['zig-math-shift', 'margin-left:0em;top:0em'],
    ['zig-math-glyph', 'width:0.5em;height:0.7em;vertical-align:-0.2em'],
  ]) assert.equal(policy.allowsElement('span', ns, [
    ['class', className],
    ['style', style],
  ], false), false, `${className}: ${style}`);

  for (const style of [
    'width:1px',
    'width:calc(1em + 1px)',
    'width:1em;background:url(javascript:alert(1))',
    'width:01em',
    'width:1.1234567em',
  ]) assert.equal(policy.allowsElement('span', ns, [
    ['class', 'zig-math-kern'],
    ['style', style],
  ], false), false, style);
});

test('accepts reviewed Unicode glyph text and exact private glyph mappings', () => {
  assert.equal(policy.allowsGlyphText(String.fromCodePoint(0xF0000, 0xF1234)), true);
  assert.equal(policy.allowsGlyphText('x∀∑α𝑥'), true);
  assert.equal(policy.allowsGlyphText('<&>'), true);
  assert.equal(policy.allowsGlyphText('\n'), false);
  assert.equal(policy.allowsGlyphText('😀'), false);
  assert.equal(policy.allowsGlyphText(String.fromCodePoint(0x100000)), false);
  assert.equal(policy.allowsGlyphText(''), false);
});
