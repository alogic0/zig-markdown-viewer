(() => {
  'use strict';

  function create({ source, highlight, status, renderer, edited, reveal, notify }) {
    const highlights = 'zig-editor-secondary-selection';
    function paint() {
      CSS.highlights.delete(highlights);
      for (const old of highlight.querySelectorAll('.zig-editor-secondary-caret')) old.remove();
      const core = renderer();
      const count = core?.occurrenceCount() || 1;
      const label = count + (count === 1 ? ' selection' : ' selections');
      if (status.textContent !== label) status.textContent = label;
      if (count < 2) return;
      const ranges = core.occurrences();
      const primary = core.editorSelection();
      const code = highlight.querySelector('code') || highlight;
      const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
      let text = walker.nextNode(), offset = 0;
      function point(position) {
        while (text && position > offset + text.length) {
          offset += text.length;
          text = walker.nextNode();
        }
        return text ? [text, position - offset] : [code, code.childNodes.length];
      }
      const selection = new Highlight(), carets = [];
      for (const [anchor, focus] of ranges) {
        const start = Math.min(anchor, focus), end = Math.max(anchor, focus);
        if (start === primary.start && end === primary.end) continue;
        const range = new Range();
        range.setStart(...point(start));
        range.setEnd(...point(end));
        if (start === end) carets.push(range);
        else selection.add(range);
      }
      CSS.highlights.set(highlights, selection);
      for (const range of carets.reverse()) {
        const cursor = document.createElement('span');
        cursor.className = 'zig-editor-secondary-caret';
        range.insertNode(cursor);
      }
    }

    function applyPrimary() {
      const selection = renderer().editorSelection();
      source.setSelectionRange(selection.start, selection.end, selection.direction);
      return selection.direction === 'backward' ? selection.start : selection.end;
    }
    function collapse() {
      if ((renderer()?.occurrenceCount() || 1) < 2) return;
      renderer().occurrences('collapse');
      paint();
    }
    function select(all, selection) {
      const core = renderer();
      if (!core) return;
      const backward = source.selectionDirection === 'backward';
      core.setEditorSelection(selection?.anchor ?? (backward ? source.selectionEnd : source.selectionStart),
        selection?.focus ?? (backward ? source.selectionStart : source.selectionEnd));
      try {
        core.occurrences(all ? 'all' : 'next');
        source.focus({ preventScroll: true });
        const focus = applyPrimary();
        paint();
        reveal(focus);
      } catch (error) { notify(error.message, true); }
    }
    function edit(action, data) {
      try {
        renderer().occurrences(action, data);
        source.value = renderer().editorSource();
        const focus = applyPrimary();
        edited();
        reveal(focus);
      } catch (error) { notify(error.message, true); }
    }

    function beforeInput(event) {
      if ((renderer()?.occurrenceCount() || 1) < 2) return false;
      if (!event.cancelable || event.isComposing) { collapse(); return false; }
      let action = 'insert', data = event.data;
      switch (event.inputType) {
        case 'insertLineBreak': case 'insertParagraph': data = '\n'; break;
        case 'insertText': case 'insertReplacementText': break;
        case 'insertFromPaste': data = event.dataTransfer?.getData('text/plain') ?? data; break;
        case 'deleteByCut': action = 'cut'; break;
        case 'deleteContentBackward': action = 'backward'; break;
        case 'deleteContentForward': action = 'forward'; break;
        case 'deleteWordBackward': action = 'wordBackward'; break;
        case 'deleteWordForward': action = 'wordForward'; break;
        case 'deleteSoftLineBackward': case 'deleteHardLineBackward': action = 'lineBackward'; break;
        case 'deleteSoftLineForward': case 'deleteHardLineForward': action = 'lineForward'; break;
        default: collapse(); return false;
      }
      if (action === 'insert' && typeof data !== 'string') { collapse(); return false; }
      event.preventDefault();
      edit(action, data ?? '');
      return true;
    }

    for (const type of ['copy', 'cut', 'paste']) {
      source.addEventListener(type, event => {
        if (!event.clipboardData || !event.cancelable || (renderer()?.occurrenceCount() || 1) < 2) return;
        event.preventDefault();
        if (type === 'paste') {
          if (event.clipboardData.types.includes('text/plain')) edit('insert', event.clipboardData.getData('text/plain'));
        } else {
          event.clipboardData.setData('text/plain', renderer().occurrences('copy'));
          if (type === 'cut') edit('cut', '');
        }
      });
    }
    source.addEventListener('pointerdown', collapse);
    source.addEventListener('keydown', event => {
      if (!event.defaultPrevented && /^(ArrowLeft|ArrowRight|ArrowUp|ArrowDown|Home|End|PageUp|PageDown)$/.test(event.key)) collapse();
    });
    return { select, collapse, beforeInput, paint };
  }
  globalThis.ZigEditorOccurrences = Object.freeze({ create });
})();
