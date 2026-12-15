(() => {
  'use strict';

  class EditorRenderer extends globalThis.ZigMarkdownRenderer.Renderer {
    static errors = {
      ...super.errors,
      5: 'Invalid regular expression.',
      6: 'Search patterns are limited to 4096 UTF-8 bytes.',
      7: 'Regular expression is too complex.',
      8: 'Replace All is unavailable when search results are truncated.',
      9: 'The edited document is too large for the editor.',
      10: 'The editor supports up to 10,000 simultaneous selections.',
    };

    setEditorSource(source, anchor, focus) {
      const bytes = this.encoder.encode(source);
      this.withInput(bytes, () => {
        if (this.exports.editorSetSource(bytes.length, anchor, focus) === 0) {
          this.throwLastError();
        }
      });
    }

    setEditorSelection(anchor, focus) {
      this.exports.editorSetSelection(anchor, focus);
    }

    occurrenceCount() { return this.exports.editorOccurrenceCount(); }
    occurrences(action = 'snapshot', value = '') {
      const actions = ['snapshot', 'next', 'all', 'collapse', 'copy', 'insert', 'cut', 'backward', 'forward',
        'wordBackward', 'wordForward', 'lineBackward', 'lineForward'];
      const bytes = this.encoder.encode(value);
      const result = this.renderBytes(bytes, () => this.exports.editorOccurrenceAction(actions.indexOf(action), bytes.length));
      if (action === 'copy') return result;
      return action === 'snapshot' ? JSON.parse(result) : this.occurrenceCount();
    }

    editorAction(value, action) {
      const bytes = this.encoder.encode(value);
      return this.withInput(bytes, () => {
        const result = action(bytes.length);
        if (this.exports.errorCode()) this.throwLastError();
        return result;
      });
    }

    documentAction(command, source = '') {
      return this.editorAction(source, length => this.exports.editorDocumentAction(command, length));
    }

    textCommand(id) {
      return this.editorAction(id, length => this.exports.editorTextCommand(length)) !== 0;
    }

    editorSource() {
      return this.decoder.decode(new Uint8Array(this.exports.memory.buffer,
        this.exports.editorSourcePointer(), this.exports.editorSourceLength()));
    }

    selectionRange() {
      return { start: this.exports.editorSelectionStart(), end: this.exports.editorSelectionEnd() };
    }

    editorSelection() {
      return { ...this.selectionRange(), direction: this.documentAction(7) ? 'backward' : 'forward' };
    }

    editorLineNumbers() {
      return this.renderBytes(new Uint8Array(), () => this.exports.editorDocumentAction(8, 0));
    }
    editorFileSource() {
      return this.renderBytes(new Uint8Array(), () => this.exports.editorDocumentAction(9, 0));
    }
    endInputGroup() { this.exports.editorDocumentAction(10, 0); }
    applyNativeInput(edit, selection, total) {
      const kinds = { insertText: 1, insertLineBreak: 1, insertParagraph: 1,
        deleteContentBackward: 2, deleteContentForward: 3 };
      const kind = kinds[edit.type];
      if (!kind || (kind === 1 && edit.data === null)) return false;
      return this.editorAction(edit.data || '', length => this.exports.editorTimedInput(kind,
        edit.start, edit.end, selection.anchor, selection.focus, total, length, edit.time ?? NaN)) !== 0;
    }
    renderEditor(sourceView = false, language = 'markdown') {
      return this.renderBytes(new Uint8Array(), () => this.exports.editorRender(sourceView ? (language === 'html' ? 3 : 2) : 1));
    }
    editorHeadings() {
      return JSON.parse(this.renderBytes(new Uint8Array(), () => this.exports.editorHeadings()));
    }
    editorLineStart(line) {
      if (!Number.isInteger(line) || line < 1 || line > 0xffffffff) return null;
      const offset = this.exports.editorLineStart(line) >>> 0;
      return offset === 0xffffffff ? null : offset;
    }

    moveEditor(command) {
      const bytes = this.encoder.encode(command);
      return this.withInput(bytes, () => {
        if (this.exports.editorMoveNamed(bytes.length) === 0) this.throwLastError();
        return this.selectionRange();
      });
    }

    searchEditor(query, options) {
      const bytes = this.encoder.encode(query);
      const flags =
        (options.caseSensitive ? 1 : 0) |
        (options.wholeWord ? 2 : 0) |
        (options.regex ? 4 : 0);
      return this.withInput(bytes, () => {
        if (this.exports.editorSearch(bytes.length, flags) === 0) this.throwLastError();
        return this.editorSearchState();
      });
    }

    moveEditorSearch(backward) {
      if (this.exports.editorSearchMove(backward ? 1 : 0) === 0) return null;
      const activeValue = this.exports.editorSearchActiveIndex();
      return {
        active: activeValue === 0xffffffff ? null : activeValue,
        selection: this.selectionRange(),
      };
    }

    clearEditorSearch() {
      this.exports.editorClearSearch();
    }

    substituteEditor(replacement, replaceAll) {
      const bytes = this.encoder.encode(replacement);
      return this.withInput(bytes, () => {
        const count = this.exports.editorSubstitute(bytes.length, replaceAll ? 1 : 0);
        if (this.exports.errorCode() !== 0) this.throwLastError();
        return { count, source: this.editorSource(), selection: this.selectionRange() };
      });
    }

    editorSearchState() {
      const pointer = this.exports.editorSearchSnapshot();
      if (this.exports.errorCode()) this.throwLastError();
      const length = this.exports.renderedLength();
      if (length < 24) throw new Error('Invalid search result.');
      const view = new DataView(this.exports.memory.buffer, pointer, length);
      const count = view.getUint32(4, true), active = view.getUint32(8, true);
      if (view.getUint32(0, true) !== 1 || length !== 24 + count * 8) throw new Error('Unsupported search ABI.');
      const matches = Array.from({ length: count }, (_, index) => ({
        start: view.getUint32(24 + index * 8, true), end: view.getUint32(28 + index * 8, true),
      }));
      return { matches, active: active === 0xffffffff ? null : active,
        truncated: !!view.getUint32(12, true),
        selection: { start: view.getUint32(16, true), end: view.getUint32(20, true) } };
    }

    releaseEditor() {
      this.exports.releaseEditor();
    }
  }

  globalThis.ZigEditorRenderer = EditorRenderer;
})();
