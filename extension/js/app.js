(() => {
  'use strict';
  function displayRecentUrl(url) {
    try { return decodeURIComponent(url); } catch { return url; }
  }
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
    ui(event, value = {}) { return this.call(15, { ...value, event }); }
    docx(parts) {
      const entries = ['relationships', 'document', 'numbering', 'styles'].map(key => this.encoder.encode(parts[key]));
      const length = entries.reduce((sum, part) => sum + 4 + part.length, 0);
      try {
        const pointer = this.exports.appAllocateDocx(length);
        if (this.exports.appStatus()) throw new Error('Word document exceeds export memory limits.');
        const frame = new DataView(this.exports.memory.buffer, pointer, length);
        let offset = 0;
        for (const entry of entries) {
          frame.setUint32(offset, entry.length, true);
          new Uint8Array(frame.buffer, pointer + offset + 4, entry.length).set(entry);
          offset += 4 + entry.length;
        }
        const result = this.exports.appDispatch(18, length);
        if (this.exports.appStatus()) throw new Error('Unable to package Word document.');
        return new Uint8Array(this.exports.memory.buffer, result, this.exports.appOutputLength()).slice();
      } finally { this.exports.appRelease(); }
    }
    message(value) { return this.call(16, value); }
    presentation(value) { return this.call(8, value); }
    settings(value = {}) { return this.call(1, value); }
    keybindings(request) { return this.call(19, request); }
    commandCatalog(facts) { return this.call(17, facts); }
    command(input) { return this.call(5, input); }
    transition(event, value = null) { return this.call(6, { event, value }); }
    begin(scope) { return this.call(7, { event: 'begin', scope }); }
    current(scope, id) { return this.call(7, { event: 'current', scope, id }); }
    invalidate() { this.call(7, { event: 'invalidate' }); }
    language(protocol, name) { return this.call(2, { protocol, name }); }
    redirect(id, destination) { return this.call(3, { id, destination }); }
    recent(documents, current = null, query = '') {
      // Use the host's Unicode lowercase behavior, preserving existing search
      // semantics without shipping a second Unicode database in the small core.
      const keys = query.trim() && Array.isArray(documents) ? documents.filter(d =>
        d && typeof d.url === 'string' && typeof d.title === 'string'
      ).map(d => {
        const display = displayRecentUrl(d.url);
        const urlKey = display === d.url ? d.url : d.url + '\n' + display;
        return { url: d.url, titleKey: d.title.toLowerCase(), urlKey: urlKey.toLowerCase() };
      }) : [];
      return this.call(4, { documents, current, query: query.trim().toLowerCase(), keys });
    }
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
  globalThis.ZigViewerApp = { App, load, displayRecentUrl };
  if (typeof module === 'object' && module.exports) module.exports = globalThis.ZigViewerApp;
})();
