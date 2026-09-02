(() => {
  'use strict';

  const sourceInput = document.querySelector('#zig-editor-source');
  const sourceHighlight = document.querySelector('#zig-editor-highlight');
  const preview = document.querySelector('#zig-md-document');
  const editorUrl = new URL(location.href);
  const initialUrl = editorUrl.searchParams.get('url') || '';
  const rawReturnTabId = editorUrl.searchParams.get('returnTab');
  const returnTabId = rawReturnTabId === null ? null : Number(rawReturnTabId);
  const state = {
    renderer: null,
    fileHandle: null,
    sourceUrl: safeSourceUrl(initialUrl),
    savedSource: '',
    renderTimer: null,
    scrollSyncFrame: null,
    scrollSyncOwner: null,
    mode: 'insert',
    pendingPrefix: '',
    theme: 'auto',
    returnTabId: Number.isInteger(returnTabId) && returnTabId >= 0 ? returnTabId : null,
    allowClose: false,
  };

  function safeSourceUrl(value) {
    try {
      const parsed = new URL(value);
      return ['file:', 'http:', 'https:'].includes(parsed.protocol) ? parsed.href : '';
    } catch {
      return '';
    }
  }

  function fileName(url) {
    try {
      const name = new URL(url).pathname.split('/').filter(Boolean).pop();
      const decoded = name ? decodeURIComponent(name) : '';
      return decoded.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Untitled.md';
    } catch {
      return 'Untitled.md';
    }
  }

  function storageGet(keys) {
    return new Promise(resolve => chrome.storage.local.get(keys, resolve));
  }

  function storageSet(values) {
    return new Promise(resolve => chrome.storage.local.set(values, resolve));
  }

  function fetchSource(url) {
    return new Promise(resolve => {
      chrome.runtime.sendMessage(
        { action: 'fetchMarkdown', url },
        result => resolve(chrome.runtime.lastError ? null : result)
      );
    });
  }

  function notify(message, isError = false) {
    document.querySelector('.zig-md-notification')?.remove();
    const element = document.createElement('div');
    element.className = `zig-md-notification${isError ? ' is-error' : ''}`;
    element.textContent = message;
    document.body.append(element);
    requestAnimationFrame(() => element.classList.add('is-visible'));
    setTimeout(() => element.remove(), 2400);
  }

  function isDirty() {
    return sourceInput.value !== state.savedSource;
  }

  function updateDocumentState() {
    const dirty = isDirty();
    const status = document.querySelector('#zig-editor-state');
    status.textContent = dirty ? 'Unsaved changes' : state.fileHandle ? 'Saved locally' : 'Save As required';
    status.classList.toggle('is-dirty', dirty);
    document.title = `${dirty ? '● ' : ''}${document.querySelector('#zig-editor-name').textContent} · Markdown Editor`;
  }

  function setMode(mode) {
    state.mode = mode;
    state.pendingPrefix = '';
    const navigating = mode === 'navigation';
    sourceInput.readOnly = navigating;
    sourceInput.classList.toggle('is-navigation', navigating);
    sourceInput.parentElement.classList.toggle('is-navigation', navigating);
    const indicator = document.querySelector('#editor-mode');
    indicator.textContent = navigating ? 'NAVIGATE' : 'INSERT';
    indicator.className = navigating ? 'is-navigation' : 'is-insert';
    const toggle = document.querySelector('#toggle-mode');
    toggle.textContent = navigating ? 'Navigate' : 'Insert';
    toggle.setAttribute('aria-pressed', String(navigating));
  }

  function renderNow() {
    if (!state.renderer) return;
    try {
      const html = state.renderer.render(sourceInput.value);
      const baseUrl = state.sourceUrl || location.href;
      const fragment = globalThis.ZigMarkdownSanitizer.sanitize(html, baseUrl);
      for (const link of fragment.querySelectorAll('a')) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
      preview.replaceChildren(fragment);
      preview.classList.remove('is-error');
      syncPairedScroll(sourceInput, preview, 'source');
    } catch (error) {
      console.error('Unable to render editor preview:', error);
      preview.classList.add('is-error');
      preview.textContent = 'Unable to render this Markdown.';
    }
  }

  function syncSourceScroll() {
    sourceHighlight.scrollTop = sourceInput.scrollTop;
    sourceHighlight.scrollLeft = sourceInput.scrollLeft;
  }

  function syncPairedScroll(origin, target, owner) {
    if (state.scrollSyncOwner && state.scrollSyncOwner !== owner) return;
    state.scrollSyncOwner = owner;

    const originRange = Math.max(0, origin.scrollHeight - origin.clientHeight);
    const targetRange = Math.max(0, target.scrollHeight - target.clientHeight);
    const progress = originRange === 0
      ? 0
      : Math.max(0, Math.min(1, origin.scrollTop / originRange));
    const atEnd = originRange > 0 && origin.scrollTop >= originRange - 1;
    const targetTop = atEnd ? targetRange : progress * targetRange;
    if (Math.abs(target.scrollTop - targetTop) > 0.5) target.scrollTop = targetTop;

    if (state.scrollSyncFrame !== null) cancelAnimationFrame(state.scrollSyncFrame);
    state.scrollSyncFrame = requestAnimationFrame(() => {
      if (state.scrollSyncOwner === owner) state.scrollSyncOwner = null;
      state.scrollSyncFrame = null;
    });
  }

  function handleSourceScroll() {
    syncSourceScroll();
    syncPairedScroll(sourceInput, preview, 'source');
  }

  function handlePreviewScroll() {
    syncPairedScroll(preview, sourceInput, 'preview');
    syncSourceScroll();
  }

  function renderSourceHighlight() {
    if (!state.renderer) return;
    try {
      const html = state.renderer.renderSource('markdown', sourceInput.value);
      const fragment = globalThis.ZigMarkdownSanitizer.sanitize(html, location.href);
      sourceHighlight.replaceChildren(fragment);
      sourceHighlight.classList.remove('is-plain');
    } catch (error) {
      console.error('Unable to highlight Markdown source:', error);
      sourceHighlight.classList.add('is-plain');
      sourceHighlight.textContent = sourceInput.value;
    }
    syncSourceScroll();
  }

  function scheduleRender() {
    if (state.renderTimer) clearTimeout(state.renderTimer);
    state.renderTimer = setTimeout(() => {
      state.renderTimer = null;
      renderNow();
    }, 120);
  }

  function setDocument(source, name, options = {}) {
    sourceInput.value = source;
    state.savedSource = source;
    state.fileHandle = options.fileHandle || null;
    state.sourceUrl = options.sourceUrl || '';
    document.querySelector('#zig-editor-name').textContent = name || 'Untitled.md';
    sourceInput.setSelectionRange(0, 0);
    state.renderer?.setEditorSource(source, 0, 0);
    updateDocumentState();
    renderSourceHighlight();
    renderNow();
  }

  function markdownPickerOptions() {
    return {
      types: [{
        description: 'Markdown documents',
        accept: {
          'text/markdown': ['.md', '.markdown', '.mkd', '.mdx'],
          'text/plain': ['.txt'],
        },
      }],
    };
  }

  async function openFile() {
    if (!window.showOpenFilePicker) {
      notify('This Chromium version does not support opening writable files.', true);
      return;
    }
    if (isDirty() && !confirm('Discard the unsaved changes and open another file?')) return;
    try {
      const [handle] = await window.showOpenFilePicker(markdownPickerOptions());
      const file = await handle.getFile();
      setDocument(await file.text(), file.name, { fileHandle: handle });
      notify(`Opened ${file.name}`);
    } catch (error) {
      if (error?.name !== 'AbortError') notify(`Unable to open file: ${error.message}`, true);
    }
  }

  async function writeFile(handle) {
    const source = sourceInput.value;
    const writable = await handle.createWritable();
    try {
      await writable.write(source);
      await writable.close();
    } catch (error) {
      try {
        await writable.abort();
      } catch {
        // The stream may already be closed after a failed final write.
      }
      throw error;
    }
    state.fileHandle = handle;
    state.savedSource = source;
    document.querySelector('#zig-editor-name').textContent = handle.name;
    updateDocumentState();
    notify(`Saved ${handle.name}`);
    return true;
  }

  async function saveAs() {
    if (!window.showSaveFilePicker) {
      notify('This Chromium version does not support saving writable files.', true);
      return false;
    }
    try {
      const handle = await window.showSaveFilePicker({
        ...markdownPickerOptions(),
        suggestedName: document.querySelector('#zig-editor-name').textContent,
      });
      return await writeFile(handle);
    } catch (error) {
      if (error?.name !== 'AbortError') notify(`Unable to save file: ${error.message}`, true);
      return false;
    }
  }

  async function save() {
    if (!state.fileHandle) {
      return saveAs();
    }
    try {
      return await writeFile(state.fileHandle);
    } catch (error) {
      notify(`Unable to save file: ${error.message}`, true);
      return false;
    }
  }

  function returnToViewer() {
    state.allowClose = true;
    chrome.runtime.sendMessage(
      { action: 'closeEditor', returnTabId: state.returnTabId },
      result => {
        if (!chrome.runtime.lastError && result?.ok) return;
        state.allowClose = false;
        notify('Unable to return to the viewer.', true);
      }
    );
  }

  function requestReturnToViewer() {
    if (!isDirty()) {
      returnToViewer();
      return;
    }
    document.querySelector('#return-dialog').showModal();
  }

  function moveCursor(command) {
    if (!state.renderer) return;
    const backward = sourceInput.selectionDirection === 'backward';
    const anchor = backward ? sourceInput.selectionEnd : sourceInput.selectionStart;
    const focus = backward ? sourceInput.selectionStart : sourceInput.selectionEnd;
    state.renderer.setEditorSelection(anchor, focus);
    const selection = state.renderer.moveEditor(command);
    sourceInput.setSelectionRange(selection.start, selection.end);
    const lineHeight = Number.parseFloat(getComputedStyle(sourceInput).lineHeight) || 22;
    const line = sourceInput.value.slice(0, selection.end).split('\n').length - 1;
    const targetTop = line * lineHeight;
    if (targetTop < sourceInput.scrollTop) sourceInput.scrollTop = targetTop;
    else if (targetTop + lineHeight > sourceInput.scrollTop + sourceInput.clientHeight) {
      sourceInput.scrollTop = targetTop - sourceInput.clientHeight + lineHeight;
    }
  }

  function navigationCommand(event) {
    if (event.altKey && !event.ctrlKey && !event.metaKey) {
      if (event.key === 'ArrowUp') return 'heading-previous';
      if (event.key === 'ArrowDown') return 'heading-next';
    }
    if (state.mode !== 'navigation' || event.altKey || event.ctrlKey || event.metaKey) return null;
    return {
      h: 'left', ArrowLeft: 'left',
      l: 'right', ArrowRight: 'right',
      k: 'up', ArrowUp: 'up',
      j: 'down', ArrowDown: 'down',
      '0': 'line-start', '$': 'line-end',
      w: 'word-forward', b: 'word-backward',
      G: 'document-end',
      '{': 'heading-previous', '}': 'heading-next',
    }[event.key] || null;
  }

  function handleKeydown(event) {
    if (event.isComposing) return;
    const primary = event.ctrlKey || event.metaKey;
    if (primary && !event.altKey && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (event.shiftKey) saveAs();
      else save();
      return;
    }
    if (primary && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'o') {
      event.preventDefault();
      openFile();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      setMode('navigation');
      return;
    }
    if (state.mode === 'navigation' && !primary && !event.altKey) {
      if (event.key === 'i' || event.key === 'Enter') {
        event.preventDefault();
        setMode('insert');
        return;
      }
      if (event.key === 'a') {
        event.preventDefault();
        moveCursor('right');
        setMode('insert');
        return;
      }
      if (event.key === 'g') {
        event.preventDefault();
        if (state.pendingPrefix === 'g') {
          state.pendingPrefix = '';
          moveCursor('document-start');
        } else {
          state.pendingPrefix = 'g';
        }
        return;
      }
      state.pendingPrefix = '';
    }

    const command = navigationCommand(event);
    if (command) {
      event.preventDefault();
      moveCursor(command);
      return;
    }
    if (state.mode === 'navigation' && event.key.length === 1 && !primary && !event.altKey) {
      event.preventDefault();
    }
  }

  async function cycleTheme() {
    const themes = ['auto', 'light', 'dark'];
    state.theme = themes[(themes.indexOf(state.theme) + 1) % themes.length];
    document.documentElement.dataset.zigMarkdownTheme = state.theme;
    await storageSet({ theme: state.theme });
    notify(`Theme: ${state.theme}`);
  }

  function bindActions() {
    const returnDialog = document.querySelector('#return-dialog');
    document.querySelector('#return-viewer').addEventListener('click', requestReturnToViewer);
    document.querySelector('#cancel-return').addEventListener('click', () => returnDialog.close());
    document.querySelector('#discard-return').addEventListener('click', () => {
      returnDialog.close();
      returnToViewer();
    });
    document.querySelector('#save-return').addEventListener('click', async () => {
      returnDialog.close();
      if (await save() && !isDirty()) returnToViewer();
    });
    document.querySelector('#open-file').addEventListener('click', openFile);
    document.querySelector('#save-file').addEventListener('click', save);
    document.querySelector('#save-file-as').addEventListener('click', saveAs);
    document.querySelector('#toggle-theme').addEventListener('click', cycleTheme);
    document.querySelector('#toggle-mode').addEventListener('click', () => {
      setMode(state.mode === 'insert' ? 'navigation' : 'insert');
      sourceInput.focus();
    });
    sourceInput.addEventListener('keydown', handleKeydown);
    sourceInput.addEventListener('input', () => {
      const backward = sourceInput.selectionDirection === 'backward';
      const anchor = backward ? sourceInput.selectionEnd : sourceInput.selectionStart;
      const focus = backward ? sourceInput.selectionStart : sourceInput.selectionEnd;
      state.renderer?.setEditorSource(sourceInput.value, anchor, focus);
      updateDocumentState();
      renderSourceHighlight();
      scheduleRender();
    });
    sourceInput.addEventListener('scroll', handleSourceScroll, { passive: true });
    preview.addEventListener('scroll', handlePreviewScroll, { passive: true });
    window.addEventListener('beforeunload', event => {
      if (state.allowClose || !isDirty()) return;
      event.preventDefault();
      event.returnValue = '';
    });
    window.addEventListener('pagehide', event => {
      if (!event.persisted) state.renderer?.releaseEditor();
    }, { once: true });
  }

  async function initialize() {
    const settings = await storageGet({ theme: 'auto' });
    state.theme = settings.theme;
    document.documentElement.dataset.zigMarkdownTheme = state.theme;
    bindActions();
    setMode('insert');

    try {
      state.renderer = await globalThis.ZigMarkdownRenderer.load();
    } catch (error) {
      console.error('Unable to load the Markdown renderer:', error);
      preview.classList.add('is-error');
      preview.textContent = 'Unable to load the Markdown renderer.';
      return;
    }

    if (state.sourceUrl) {
      const response = await fetchSource(state.sourceUrl);
      if (response?.ok) {
        state.sourceUrl = response.url || state.sourceUrl;
        setDocument(response.source, fileName(state.sourceUrl), { sourceUrl: state.sourceUrl });
      } else {
        setDocument('# Untitled\n\n', 'Untitled.md');
        notify(response?.error || 'Unable to load the requested Markdown document.', true);
      }
    } else {
      setDocument('# Untitled\n\n', 'Untitled.md');
    }
    sourceInput.focus();
  }

  initialize();
})();
