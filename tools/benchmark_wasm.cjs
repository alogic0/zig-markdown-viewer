'use strict';

// Run after ./build.sh test. JSON output is suitable for before/after comparison.
const fs = require('node:fs');
const os = require('node:os');
const { performance } = require('node:perf_hooks');
const { Renderer } = require('../extension/js/wasm.js');

async function main() {
  const bytes = fs.readFileSync('zig-out/extension/renderer.wasm');
  const fixtures = {
    empty: '',
    unicode: '# Привет 世界\n\nCafé 👩‍💻 Ελληνικά\n'.repeat(50),
    crlf: '# Heading\r\n\r\nText and `code`.\r\n'.repeat(50),
    math: '# Math\n\n$\\frac{a+b}{c}$ and $\\sqrt{x^2+y^2}$.\n'.repeat(100),
    long_line: '# Long\n\n' + 'word '.repeat(10000),
    large: '# Heading\n\nParagraph with **bold** and `code`.\n\n'.repeat(1000),
  };
  const samples = 5;
  const cold = [];
  for (let i = 0; i < samples; i++) {
    const start = performance.now();
    await WebAssembly.instantiate(bytes, {});
    cold.push(performance.now() - start);
  }
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const calls = {};
  const exports = Object.fromEntries(Object.entries(instance.exports).map(([key, value]) => [key,
    typeof value === 'function' ? (...args) => {
      calls[key] = (calls[key] || 0) + 1;
      return value(...args);
    } : value]));
  const renderer = new Renderer({ exports });
  const measurements = {};
  for (const [name, source] of Object.entries(fixtures)) {
    const render = [], search = [];
    const previous = { ...calls };
    for (let i = 0; i < samples; i++) {
      let start = performance.now();
      renderer.render(source);
      render.push(performance.now() - start);
      renderer.setEditorSource(source, 0, 0);
      start = performance.now();
      renderer.searchEditor('code', { caseSensitive: false, wholeWord: false, regex: false });
      search.push(performance.now() - start);
    }
    measurements[name] = {
      input_bytes: Buffer.byteLength(source),
      render_ms: render, search_ms: search,
      calls_per_sample: Object.fromEntries(Object.entries(calls).map(([k, v]) => [k, (v - (previous[k] || 0)) / samples])),
      wasm_memory_bytes: instance.exports.memory.buffer.byteLength,
    };
    renderer.releaseEditor();
    instance.exports.releaseOutput();
  }
  console.log(JSON.stringify({
    runtime: process.version, cpu: os.cpus()[0].model, platform: `${os.platform()} ${os.release()}`,
    samples, wasm_bytes: bytes.length,
    js_bytes: fs.readdirSync('extension/js').filter(p => p.endsWith('.js'))
      .reduce((sum, p) => sum + fs.statSync(`extension/js/${p}`).size, 0),
    instantiate_ms: cold, measurements,
    memory_note: 'Observed retained linear memory after each fixture; not process peak RSS. Instantiation includes engine cache effects.',
  }, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
