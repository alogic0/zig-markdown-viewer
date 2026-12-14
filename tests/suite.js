import '../extension/js/app.js';
export { assert } from './assert.js';

export async function resource(path) {
  const response = await fetch(new URL(path, location.origin + '/'));
  if (!response.ok) throw Error(path + ' returned ' + response.status);
  return response;
}

export const text = async path => (await resource(path)).text();
export const bytes = async path => (await resource(path)).arrayBuffer();

const wasm = WebAssembly.compileStreaming(resource('zig-out/extension/app.wasm'));
export async function newApp() {
  return new ZigViewerApp.App(new WebAssembly.Instance(await wasm, {}));
}

// The worker fixtures supply their own browser objects and event listeners.
export function runScript(source, scope) {
  new Function('globalThis', ...Object.keys(scope), source)(scope, ...Object.values(scope));
}

const cases = [];
export function test(name, check) {
  cases.push({ name, check });
}

export async function run(file) {
  const report = { passed: 0, errors: [], diagnostics: [] };
  async function execute(name, check) {
    try {
      await check({ test: execute, diagnostic: line => report.diagnostics.push(line) });
      report.passed++;
    } catch (error) {
      report.errors.push(name + '\n' + (error.stack || error));
    }
  }
  cases.length = 0;
  await import('./' + file);
  if (!cases.length) throw Error('No cases in ' + file);
  for (const { name, check } of cases) await execute(name, check);
  return report;
}
