(() => {
  'use strict';
  class App {
    constructor(instance) {
      this.exports = instance.exports;
      if (this.exports.appVersion() !== 1) throw new Error('Unsupported application ABI.');
      this.encoder = new TextEncoder();
      this.decoder = new TextDecoder();
    }
    call(operation, value) {
      const bytes = this.encoder.encode(JSON.stringify(value));
      try {
        const pointer = this.exports.appAllocate(bytes.length);
        if (this.exports.appStatus()) throw new Error('Application input exceeds memory limits.');
        new Uint8Array(this.exports.memory.buffer, pointer, bytes.length).set(bytes);
        const result = this.exports.appDispatch(operation, bytes.length);
        if (this.exports.appStatus()) throw new Error(`Application operation failed (${this.exports.appStatus()}).`);
        return JSON.parse(this.decoder.decode(new Uint8Array(
          this.exports.memory.buffer, result, this.exports.appOutputLength()
        )));
      } finally { this.exports.appRelease(); }
    }
    settings(value = {}) { return this.call(1, value); }
  }
  let pending;
  function load() {
    if (!pending) pending = (async () => {
      const response = await fetch(chrome.runtime.getURL('app.wasm'));
      if (!response.ok) throw new Error(`Application load failed: ${response.status}`);
      const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), {});
      return new App(instance);
    })().catch(error => { pending = null; throw error; });
    return pending;
  }
  globalThis.ZigViewerApp = { App, load };
  if (typeof module === 'object' && module.exports) module.exports = globalThis.ZigViewerApp;
})();
