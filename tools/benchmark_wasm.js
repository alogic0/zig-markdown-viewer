import '../extension/js/wasm.js';
import '../extension/js/editor-wasm.js';
import { bytes as readBytes, text } from '../tests/suite.js';

export async function measure() {
  const bytes = await readBytes('zig-out/extension/renderer.wasm');
  const fixtures = globalThis.benchmarkFixtures();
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
  const renderer = new ZigEditorRenderer({ exports });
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
      input_bytes: new TextEncoder().encode(source).length,
      render_ms: render, search_ms: search,
      render_median_ms: globalThis.benchmarkMedian(render), search_median_ms: globalThis.benchmarkMedian(search),
      calls_per_sample: Object.fromEntries(Object.entries(calls).map(([k, v]) => [k, (v - (previous[k] || 0)) / samples])),
      wasm_memory_bytes: instance.exports.memory.buffer.byteLength,
    };
    renderer.releaseEditor();
    instance.exports.releaseOutput();
  }
  return {
    version: JSON.parse(await text('extension/manifest.json')).version,
    samples, wasm_bytes: bytes.byteLength,
    app_wasm_bytes: (await readBytes('zig-out/extension/app.wasm')).byteLength,
    instantiate_ms: cold, measurements,
    memory_note: 'Retained linear memory after each fixture. Instantiation includes engine cache effects.',
  };
}
