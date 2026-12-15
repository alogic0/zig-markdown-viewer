(() => {
  'use strict';

  class Renderer {
    static errors = {
      1: 'The WebAssembly renderer ran out of memory.',
      2: 'The Markdown parser rejected this document.',
      3: 'The Markdown renderer could not produce HTML.',
      4: 'The WebAssembly renderer received an invalid input buffer.',
    };

    // Each adapter caches its own instance even when exercised in the same tab.
    static load() {
      if (!Object.hasOwn(this, 'pending')) this.pending = instantiate(this);
      return this.pending;
    }

    constructor(instance) {
      this.exports = instance.exports;
      this.encoder = new TextEncoder();
      this.decoder = new TextDecoder();
    }

    render(source) {
      const bytes = this.encoder.encode(source);
      return this.withInput(bytes, () => {
        const pointer = this.exports.renderMarkdownDocument(bytes.length);
        if (this.exports.errorCode()) this.throwLastError();
        const length = this.exports.renderedLength();
        if (length < 12) throw new Error('Invalid document result.');
        const header = new DataView(this.exports.memory.buffer, pointer, 12);
        const htmlLength = header.getUint32(4, true), metadataLength = header.getUint32(8, true);
        if (header.getUint32(0, true) !== 1 || htmlLength + metadataLength + 12 !== length) throw new Error('Unsupported document ABI.');
        this.headings = JSON.parse(this.decoder.decode(new Uint8Array(this.exports.memory.buffer, pointer + 12 + htmlLength, metadataLength)));
        return this.decoder.decode(new Uint8Array(this.exports.memory.buffer, pointer + 12, htmlLength));
      });
    }

    renderSource(language, source) {
      const languageBytes = this.encoder.encode(language);
      const sourceBytes = this.encoder.encode(source);
      const bytes = new Uint8Array(languageBytes.length + sourceBytes.length);
      bytes.set(languageBytes);
      bytes.set(sourceBytes, languageBytes.length);
      return this.renderBytes(
        bytes,
        () => this.exports.renderSource(languageBytes.length, sourceBytes.length)
      );
    }

    textExportHtml(source) {
      const bytes = this.encoder.encode(source);
      return this.renderBytes(bytes, () => this.exports.renderTextExportHtml(bytes.length));
    }

    withInput(bytes, operation) {
      const sourcePointer = this.exports.allocateSource(bytes.length);
      if (bytes.length !== 0 && sourcePointer === 0) this.throwLastError();

      try {
        if (bytes.length !== 0) {
          new Uint8Array(this.exports.memory.buffer, sourcePointer, bytes.length).set(bytes);
        }
        return operation();
      } finally {
        this.exports.releaseSource();
      }
    }

    renderBytes(bytes, render) {
      return this.withInput(bytes, () => {
        const outputPointer = render();
        const outputLength = this.exports.renderedLength();
        if (outputPointer === 0 && outputLength === 0 && this.exports.errorCode() !== 0) {
          this.throwLastError();
        }

        return this.decoder.decode(
          new Uint8Array(this.exports.memory.buffer, outputPointer, outputLength)
        );
      });
    }

    throwLastError() {
      const code = this.exports.errorCode();
      throw new Error(this.constructor.errors[code] || `Unknown renderer error (${code}).`);
    }
  }

  async function instantiate(Type) {
    const url = chrome.runtime.getURL('renderer.wasm');
    let result;
    try {
      result = await WebAssembly.instantiateStreaming(fetch(url), {});
    } catch {
      const response = await fetch(url);
      result = await WebAssembly.instantiate(await response.arrayBuffer(), {});
    }
    return new Type(result.instance);
  }

  globalThis.ZigMarkdownRenderer = { Renderer, load: () => Renderer.load() };
})();
