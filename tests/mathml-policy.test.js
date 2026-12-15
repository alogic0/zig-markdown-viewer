import { assert, test, newApp } from './suite.js';

const app = await newApp();
const ns = "http://www.w3.org/1998/Math/MathML";
const allowsElement = (name, namespace, attributes, root) => app.call(12, { name, namespace, attributes, root });

test('accepts only the generated MathML root contract', () => {
  assert.equal(allowsElement('math', ns, [
    ['class', 'zig-math'],
    ['display', 'inline'],
  ], true), true);
  assert.equal(allowsElement('math', ns, [
    ['display', 'block'],
    ['class', 'zig-math'],
  ], true), true);

  assert.equal(allowsElement('math', ns, [['class', 'zig-math']], true), false);
  assert.equal(allowsElement('math', ns, [
    ['class', 'zig-math'],
    ['display', 'inline'],
    ['onclick', 'alert(1)'],
  ], true), false);
  assert.equal(allowsElement('math', 'http://www.w3.org/2000/svg', [
    ['class', 'zig-math'],
    ['display', 'inline'],
  ], true), false);
});

test('accepts only inert descendants and fixed spacing widths', () => {
  for (const name of [
    'mrow', 'mi', 'mn', 'mo', 'mtext', 'mfrac', 'msqrt', 'mroot', 'msub',
    'msup', 'msubsup', 'munder', 'mover', 'munderover', 'mtable', 'mtr', 'mtd',
  ]) {
    assert.equal(allowsElement(name, ns, [], false), true, name);
  }
  for (const width of [
    '-0.1667em', '0.1667em', '0.2222em', '0.2778em', '0.3333em', '1em', '2em',
  ]) {
    assert.equal(allowsElement('mspace', ns, [['width', width]], false), true, width);
  }

  assert.equal(allowsElement('annotation-xml', ns, [], false), false);
  assert.equal(allowsElement('script', ns, [], false), false);
  assert.equal(allowsElement('mi', ns, [['href', 'javascript:alert(1)']], false), false);
  assert.equal(allowsElement('mspace', ns, [['width', '100vw']], false), false);
  assert.equal(allowsElement('mtd', ns, [['columnalign', 'right']], false), true);
  assert.equal(allowsElement('mtd', ns, [['columnalign', 'left']], false), true);
  assert.equal(allowsElement('mtd', ns, [['columnalign', 'center']], false), false);
  assert.equal(allowsElement('mtable', ns, [], false), true);
  assert.equal(allowsElement('mtable', ns, [['columnlines', 'solid']], false), true);
  assert.equal(allowsElement('mtable', ns, [['columnlines', 'solid none']], false), true);
  assert.equal(allowsElement('mtable', ns, [['columnlines', 'none solid']], false), true);
  assert.equal(allowsElement('mtable', ns, [['columnlines', 'none']], false), false);
  assert.equal(allowsElement('mtable', ns, [['columnlines', 'solid  none']], false), false);
  assert.equal(allowsElement('mtable', ns, [['columnlines', 'dashed']], false), false);
  assert.equal(allowsElement(
    'mtable',
    ns,
    [['columnlines', Array(64).fill('solid').join(' ')]],
    false
  ), false);
  assert.equal(allowsElement('mtr', ns, [['columnalign', 'right']], false), false);
  assert.equal(allowsElement('mi', ns, [['mathvariant', 'normal']], false), true);
  assert.equal(allowsElement('mi', ns, [['mathvariant', 'bold']], false), false);
  assert.equal(allowsElement('mn', ns, [['mathvariant', 'normal']], false), false);
  assert.equal(allowsElement('mi', ns, [
    ['mathvariant', 'normal'],
    ['class', 'roman'],
  ], false), false);
  assert.equal(allowsElement('mfrac', ns, [['displaystyle', 'true']], false), true);
  assert.equal(allowsElement('mfrac', ns, [['displaystyle', 'false']], false), true);
  assert.equal(allowsElement('mfrac', ns, [['linethickness', '0']], false), true);
  assert.equal(allowsElement('mfrac', ns, [['linethickness', '1px']], false), false);
  assert.equal(allowsElement('mover', ns, [['accent', 'true']], false), true);
  assert.equal(allowsElement('mover', ns, [['accent', 'false']], false), false);
  assert.equal(allowsElement('munder', ns, [['accentunder', 'true']], false), true);
  assert.equal(allowsElement('munder', ns, [['accentunder', 'false']], false), false);
  assert.equal(allowsElement('mover', ns, [['accentunder', 'true']], false), false);
  assert.equal(allowsElement('mo', ns, [['stretchy', 'true']], false), true);
  assert.equal(allowsElement('mi', ns, [['stretchy', 'true']], false), false);
  for (const attributes of [
    [['displaystyle', 'true'], ['scriptlevel', '0']],
    [['displaystyle', 'false'], ['scriptlevel', '0']],
    [['displaystyle', 'false'], ['scriptlevel', '1']],
    [['displaystyle', 'false'], ['scriptlevel', '2']],
  ]) assert.equal(allowsElement('mstyle', ns, attributes, false), true);
  for (const size of [
    '0.5em', '0.7em', '0.8em', '0.85em', '1em',
    '1.2em', '1.44em', '1.73em', '2.07em', '2.49em',
  ]) assert.equal(allowsElement('mstyle', ns, [['mathsize', size]], false), true);
  assert.equal(allowsElement('mstyle', ns, [['mathsize', '100vw']], false), false);
  for (const color of [
    'black', 'white', 'red', 'green', 'blue', 'cyan',
    'magenta', 'yellow', 'gray', 'orange', 'purple', 'brown',
  ]) assert.equal(allowsElement('mstyle', ns, [['mathcolor', color]], false), true);
  assert.equal(allowsElement('mstyle', ns, [['mathcolor', '#fff']], false), false);
  assert.equal(allowsElement('mstyle', ns, [['mathcolor', 'rgb(0,0,0)']], false), false);
  assert.equal(allowsElement('mstyle', ns, [
    ['displaystyle', 'true'],
    ['scriptlevel', '1'],
  ], false), false);
  assert.equal(allowsElement('mstyle', ns, [['displaystyle', 'true']], false), false);
  assert.equal(allowsElement('mfrac', ns, [
    ['displaystyle', 'true'],
    ['linethickness', '0'],
  ], false), false);
});
