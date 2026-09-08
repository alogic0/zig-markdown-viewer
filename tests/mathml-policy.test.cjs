'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const policy = require('../extension/js/mathml-policy.js');

test.before(async () => {
  const { App } = require('../extension/js/app.js');
  const { instance } = await WebAssembly.instantiate(require('node:fs').readFileSync(require('node:path').join(__dirname, '../zig-out/extension/app.wasm')), {});
  policy.initialize(new App(instance));
});

const ns = policy.namespace;

test('accepts only the generated MathML root contract', () => {
  assert.equal(policy.allowsElement('math', ns, [
    ['class', 'zig-math'],
    ['display', 'inline'],
  ], true), true);
  assert.equal(policy.allowsElement('math', ns, [
    ['display', 'block'],
    ['class', 'zig-math'],
  ], true), true);

  assert.equal(policy.allowsElement('math', ns, [['class', 'zig-math']], true), false);
  assert.equal(policy.allowsElement('math', ns, [
    ['class', 'zig-math'],
    ['display', 'inline'],
    ['onclick', 'alert(1)'],
  ], true), false);
  assert.equal(policy.allowsElement('math', 'http://www.w3.org/2000/svg', [
    ['class', 'zig-math'],
    ['display', 'inline'],
  ], true), false);
});

test('accepts only inert descendants and fixed spacing widths', () => {
  for (const name of [
    'mrow', 'mi', 'mn', 'mo', 'mtext', 'mfrac', 'msqrt', 'mroot', 'msub',
    'msup', 'msubsup', 'munder', 'mover', 'munderover', 'mtable', 'mtr', 'mtd',
  ]) {
    assert.equal(policy.allowsElement(name, ns, [], false), true, name);
  }
  for (const width of [
    '-0.1667em', '0.1667em', '0.2222em', '0.2778em', '0.3333em', '1em', '2em',
  ]) {
    assert.equal(policy.allowsElement('mspace', ns, [['width', width]], false), true, width);
  }

  assert.equal(policy.allowsElement('annotation-xml', ns, [], false), false);
  assert.equal(policy.allowsElement('script', ns, [], false), false);
  assert.equal(policy.allowsElement('mi', ns, [['href', 'javascript:alert(1)']], false), false);
  assert.equal(policy.allowsElement('mspace', ns, [['width', '100vw']], false), false);
  assert.equal(policy.allowsElement('mtd', ns, [['columnalign', 'right']], false), true);
  assert.equal(policy.allowsElement('mtd', ns, [['columnalign', 'left']], false), true);
  assert.equal(policy.allowsElement('mtd', ns, [['columnalign', 'center']], false), false);
  assert.equal(policy.allowsElement('mtable', ns, [], false), true);
  assert.equal(policy.allowsElement('mtable', ns, [['columnlines', 'solid']], false), true);
  assert.equal(policy.allowsElement('mtable', ns, [['columnlines', 'solid none']], false), true);
  assert.equal(policy.allowsElement('mtable', ns, [['columnlines', 'none solid']], false), true);
  assert.equal(policy.allowsElement('mtable', ns, [['columnlines', 'none']], false), false);
  assert.equal(policy.allowsElement('mtable', ns, [['columnlines', 'solid  none']], false), false);
  assert.equal(policy.allowsElement('mtable', ns, [['columnlines', 'dashed']], false), false);
  assert.equal(policy.allowsElement(
    'mtable',
    ns,
    [['columnlines', Array(64).fill('solid').join(' ')]],
    false
  ), false);
  assert.equal(policy.allowsElement('mtr', ns, [['columnalign', 'right']], false), false);
  assert.equal(policy.allowsElement('mi', ns, [['mathvariant', 'normal']], false), true);
  assert.equal(policy.allowsElement('mi', ns, [['mathvariant', 'bold']], false), false);
  assert.equal(policy.allowsElement('mn', ns, [['mathvariant', 'normal']], false), false);
  assert.equal(policy.allowsElement('mi', ns, [
    ['mathvariant', 'normal'],
    ['class', 'roman'],
  ], false), false);
  assert.equal(policy.allowsElement('mfrac', ns, [['displaystyle', 'true']], false), true);
  assert.equal(policy.allowsElement('mfrac', ns, [['displaystyle', 'false']], false), true);
  assert.equal(policy.allowsElement('mfrac', ns, [['linethickness', '0']], false), true);
  assert.equal(policy.allowsElement('mfrac', ns, [['linethickness', '1px']], false), false);
  assert.equal(policy.allowsElement('mover', ns, [['accent', 'true']], false), true);
  assert.equal(policy.allowsElement('mover', ns, [['accent', 'false']], false), false);
  assert.equal(policy.allowsElement('munder', ns, [['accentunder', 'true']], false), true);
  assert.equal(policy.allowsElement('munder', ns, [['accentunder', 'false']], false), false);
  assert.equal(policy.allowsElement('mover', ns, [['accentunder', 'true']], false), false);
  assert.equal(policy.allowsElement('mo', ns, [['stretchy', 'true']], false), true);
  assert.equal(policy.allowsElement('mi', ns, [['stretchy', 'true']], false), false);
  for (const attributes of [
    [['displaystyle', 'true'], ['scriptlevel', '0']],
    [['displaystyle', 'false'], ['scriptlevel', '0']],
    [['displaystyle', 'false'], ['scriptlevel', '1']],
    [['displaystyle', 'false'], ['scriptlevel', '2']],
  ]) assert.equal(policy.allowsElement('mstyle', ns, attributes, false), true);
  for (const size of [
    '0.5em', '0.7em', '0.8em', '0.85em', '1em',
    '1.2em', '1.44em', '1.73em', '2.07em', '2.49em',
  ]) assert.equal(policy.allowsElement('mstyle', ns, [['mathsize', size]], false), true);
  assert.equal(policy.allowsElement('mstyle', ns, [['mathsize', '100vw']], false), false);
  for (const color of [
    'black', 'white', 'red', 'green', 'blue', 'cyan',
    'magenta', 'yellow', 'gray', 'orange', 'purple', 'brown',
  ]) assert.equal(policy.allowsElement('mstyle', ns, [['mathcolor', color]], false), true);
  assert.equal(policy.allowsElement('mstyle', ns, [['mathcolor', '#fff']], false), false);
  assert.equal(policy.allowsElement('mstyle', ns, [['mathcolor', 'rgb(0,0,0)']], false), false);
  assert.equal(policy.allowsElement('mstyle', ns, [
    ['displaystyle', 'true'],
    ['scriptlevel', '1'],
  ], false), false);
  assert.equal(policy.allowsElement('mstyle', ns, [['displaystyle', 'true']], false), false);
  assert.equal(policy.allowsElement('mfrac', ns, [
    ['displaystyle', 'true'],
    ['linethickness', '0'],
  ], false), false);
});
