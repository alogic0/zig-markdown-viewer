(() => {
  'use strict';

  const sourceInput = document.querySelector('#zig-editor-source');
  const sourceHighlight = document.querySelector('#zig-editor-highlight');
  const sourceLineNumbers = document.querySelector('#zig-editor-line-numbers');
  const sourceStack = sourceInput.parentElement;
  const workspace = document.querySelector('.zig-editor-workspace');
  const previewPane = document.querySelector('#editor-preview-pane');
  const preview = document.querySelector('#zig-md-document');
  let htmlPreview = document.querySelector('#zig-html-preview');
  const previewScriptToggle = document.querySelector('#toggle-preview-js');
  const previewToggle = document.querySelector('#toggle-preview');
  const headingButton = document.querySelector('#find-heading');
  const lineButton = document.querySelector('#go-to-line');
  const lineDialog = document.querySelector('#line-dialog');
  const lineInput = document.querySelector('#line-number');
  const lineRange = document.querySelector('#line-range');
  const searchBar = document.querySelector('#editor-search');
  const searchQuery = document.querySelector('#editor-search-query');
  const searchStatus = document.querySelector('#editor-search-status');
  const searchPrevious = document.querySelector('#editor-search-previous');
  const searchNext = document.querySelector('#editor-search-next');
  const replaceToggle = document.querySelector('#editor-replace-toggle');
  const replaceRow = document.querySelector('#editor-replace-row');
  const replaceQuery = document.querySelector('#editor-replace-query');
  const replaceOne = document.querySelector('#editor-replace-one');
  const replaceAll = document.querySelector('#editor-replace-all');
  const openFileDialog = document.querySelector('#open-file-dialog');
  const editorUrl = new URL(location.href);
  const initialUrl = editorUrl.searchParams.get('url') || '';
  const rawReturnTabId = editorUrl.searchParams.get('returnTab');
  const returnTabId = rawReturnTabId === null ? null : Number(rawReturnTabId);
  const state = {
    renderer: null,
    app: null,
    composing: false,
    pendingNativeEdit: null,
    writeQueue: Promise.resolve(),
    fileHandle: null,
    sourceUrl: '',
    language: 'markdown',
    savedSource: '',
    renderTimer: null,
    sourceFocusFrame: null,
    scrollSyncFrame: null,
    scrollSyncOwner: null,
    searchOpen: false,
    searchMatches: [],
    searchActive: null,
    searchTruncated: false,
    previewVisible: true,
    previewScripts: false,
    lineCount: 0,
    theme: 'auto',
    returnTabId: Number.isInteger(returnTabId) && returnTabId >= 0 ? returnTabId : null,
    allowClose: false,
  };

  function sourceInfo(url) {
    const info = state.app.ui('file', { ...globalThis.ZigBrowser.url(url), fallback: 'Untitled.md' });
    try { info.directoryPath = decodeURIComponent(info.directoryPath); } catch { /* Show the encoded path if malformed. */ }
    return info;
  }
  function sourceFileName(url) { return sourceInfo(url).sourceName; }
  function fileName(url) { return sourceInfo(url).fileName; }

  const mac = /mac/i.test(navigator.userAgentData?.platform || navigator.platform);
  let paletteSelection, shortcuts;
  const palette = globalThis.ZigEditorPalette.create({
    getCatalog: commandCatalog, execute: id => executeCommand(id, paletteSelection), getSettings: () => shortcuts, mac,
  });

  function commandCatalog() {
    const history = state.renderer?.documentAction(5) || 0;
    return state.app.commandCatalog({
      mac,
      ready: !!state.renderer, markdown: state.language === 'markdown',
      multiple: state.renderer?.occurrenceCount() > 1,
      canUndo: !!(history & 2), canRedo: !!(history & 4),
      searchOpen: state.searchOpen, hasMatches: state.searchMatches.length > 0,
      replaceOpen: !replaceRow.hidden, truncated: state.searchTruncated,
    });
  }

  const { storageGet, storageSet, notify } = globalThis.ZigBrowser;
  const occurrences = globalThis.ZigEditorOccurrences.create({
    source: sourceInput, highlight: sourceHighlight, status: document.querySelector('#editor-selection-count'),
    renderer: () => state.renderer, reveal: revealSourceOffset, notify,
    edited() {
      renderLineNumbers();
      updateDocumentState();
      if (state.searchOpen) updateSearch(false);
      else renderSourceHighlight();
      scheduleRender();
    },
  });
  const headingPicker = globalThis.ZigHeadingPicker.create({
    getHeadings: () => state.renderer.editorHeadings(),
    onChoose: heading => jumpToSourceOffset(heading.offset),
  });

  function openHeadingSearch() {
    try {
      headingPicker.open();
    } catch (error) {
      notify(`Unable to find headings: ${error.message}`, true);
    }
  }

  function jumpToSourceOffset(offset) {
    state.renderer.setEditorSelection(offset, offset);
    sourceInput.focus({ preventScroll: true });
    selectSourceRange({ start: offset, end: offset });
    sourceInput.scrollLeft = 0;
    syncSourceScroll();
  }

  function resetLineHint() {
    lineInput.removeAttribute('aria-invalid');
    lineRange.textContent = `Lines 1–${state.lineCount}`;
  }

  function openLineDialog() {
    if (lineButton.disabled) return;
    lineInput.value = state.renderer.exports.editorLineForOffset(textareaSelection().focus) + 1;
    resetLineHint();
    lineDialog.showModal();
    lineInput.select();
  }

  function goToLine(event) {
    event.preventDefault();
    const offset = lineInput.validity.valid ? state.renderer.editorLineStart(Number(lineInput.value)) : null;
    if (offset === null) {
      lineInput.setAttribute('aria-invalid', 'true');
      lineRange.textContent = `Enter a whole line number from 1 to ${state.lineCount}.`;
      lineInput.focus();
      return;
    }
    lineDialog.close();
    jumpToSourceOffset(offset);
  }

  function fetchSource(url) {
    return globalThis.ZigBrowser.send({ action: 'fetchSource', url: url });
  }

  function isDirty() {
    return !!(state.renderer?.documentAction(5) & 1);
  }

  function documentModel() {
    const info = sourceInfo(state.sourceUrl);
    return state.app.ui('editor', { dirty: isDirty(), handle: !!state.fileHandle, local: info.local, hasSource: !!info.sourceUrl, directoryPath: info.directoryPath,
      language: state.language, name: document.querySelector('#zig-editor-name').textContent });
  }
  function updateDocumentState() {
    const model = documentModel();
    const status = document.querySelector('#zig-editor-state');
    status.textContent = model.status;
    status.title = model.status;
    const directory = document.querySelector('#zig-editor-directory');
    directory.textContent = model.directoryPath;
    directory.title = model.directoryPath;
    document.querySelector('#save-file').hidden = !model.canSave;
    status.classList.toggle('is-dirty', model.status === 'Unsaved');
    document.querySelector('#zig-editor-name').title = document.querySelector('#zig-editor-name').textContent;
    document.title = model.title;
  }

  function setPreviewVisible(visible) {
    visible = state.app.transition('preview', visible).previewVisible;
    state.previewVisible = visible;
    previewPane.hidden = !visible;
    workspace.classList.toggle('is-preview-hidden', !visible);
    previewToggle.textContent = visible ? 'Hide Preview' : 'Show Preview';
    previewToggle.title = (visible ? 'Hide preview pane' : 'Show preview pane') + (previewToggle.dataset.shortcutHint || '');
    previewToggle.setAttribute('aria-expanded', String(visible));
    previewToggle.setAttribute('aria-pressed', String(!visible));

    requestAnimationFrame(() => {
      syncSourceScroll();
      if (visible) syncPairedScroll(sourceInput, preview, 'source');
    });
  }

  function textareaSelection() {
    const backward = sourceInput.selectionDirection === 'backward';
    return {
      anchor: backward ? sourceInput.selectionEnd : sourceInput.selectionStart,
      focus: backward ? sourceInput.selectionStart : sourceInput.selectionEnd,
    };
  }

  function revealSourceOffset(offset) {
    const style = getComputedStyle(sourceInput);
    const lineHeight = Number.parseFloat(style.lineHeight) || 22;
    const line = state.renderer.exports.editorLineForOffset(offset);
    const targetTop = line * lineHeight + Number.parseFloat(style.paddingTop);
    if (targetTop < sourceInput.scrollTop) sourceInput.scrollTop = targetTop;
    else if (targetTop + lineHeight > sourceInput.scrollTop + sourceInput.clientHeight) {
      sourceInput.scrollTop = targetTop - sourceInput.clientHeight + lineHeight;
    }
  }

  function revealActiveSearchMatch() {
    if (state.searchActive === null) return false;
    const match = sourceHighlight.querySelector(
      `.zig-editor-search-match[data-search-index="${state.searchActive}"]`
    );
    if (!match) return false;

    const sourceRect = sourceInput.getBoundingClientRect();
    const matchRect = match.getBoundingClientRect();
    const gutterRect = sourceLineNumbers.getBoundingClientRect();
    const margin = 10;
    const visibleTop = sourceRect.top + margin;
    const visibleBottom = sourceRect.top + sourceInput.clientHeight - margin;
    const visibleLeft = Math.max(sourceRect.left, gutterRect.right) + margin;
    const visibleRight = sourceRect.left + sourceInput.clientWidth - margin;

    let verticalDelta = 0;
    if (matchRect.height > visibleBottom - visibleTop || matchRect.top < visibleTop) {
      verticalDelta = matchRect.top - visibleTop;
    } else if (matchRect.bottom > visibleBottom) {
      verticalDelta = matchRect.bottom - visibleBottom;
    }

    let horizontalDelta = 0;
    if (matchRect.width > visibleRight - visibleLeft || matchRect.left < visibleLeft) {
      horizontalDelta = matchRect.left - visibleLeft;
    } else if (matchRect.right > visibleRight) {
      horizontalDelta = matchRect.right - visibleRight;
    }

    sourceInput.scrollTop += verticalDelta;
    sourceInput.scrollLeft += horizontalDelta;
    syncSourceScroll();
    return true;
  }

  function selectSourceRange(selection, revealSearchMatch = false) {
    sourceInput.setSelectionRange(selection.start, selection.end);
    if (!revealSearchMatch || !revealActiveSearchMatch()) revealSourceOffset(selection.end);
  }

  function renderNow() {
    if (!state.renderer) return;
    if (state.renderTimer) clearTimeout(state.renderTimer);
    state.renderTimer = null;
    try {
      if (state.language === 'html') {
        const model = state.app.ui('htmlPreview', { scripts: state.previewScripts });
        // Browser-owned inert parsing preserves HTML styles/layout in an opaque
        // sandbox. Source bytes remain in Zig and are never serialized for saving.
        const document = new DOMParser().parseFromString(state.renderer.editorSource(), 'text/html');
        const policy = document.createElement('meta');
        policy.httpEquiv = 'Content-Security-Policy';
        policy.content = model.policy;
        const base = document.querySelector('base') || document.createElement('base');
        try { base.href = new URL(base.getAttribute('href') || '', state.sourceUrl || location.href).href; }
        catch { base.href = state.sourceUrl || location.href; }
        document.head.prepend(policy, base);
        const html = '<!doctype html>\n' + document.documentElement.outerHTML;
        // A fresh frame discards the previous document's timers and handlers.
        const frame = htmlPreview.cloneNode(false);
        frame.removeAttribute('src');
        frame.removeAttribute('srcdoc');
        frame.setAttribute('sandbox', model.sandbox);
        frame.title = model.title;
        frame.hidden = false;
        if (model.scripts) {
          frame.addEventListener('load', () => {
            if (htmlPreview !== frame) return;
            // The sandbox has an opaque origin, so targetOrigin must be '*'.
            frame.contentWindow.postMessage({ type: 'render-html', html }, '*');
          }, { once: true });
          frame.src = chrome.runtime.getURL('preview.html');
        } else frame.srcdoc = html;
        htmlPreview.replaceWith(frame);
        htmlPreview = frame;
        preview.hidden = true;
        return;
      }
      const html = state.renderer.renderEditor();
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
      htmlPreview.hidden = true;
      htmlPreview.removeAttribute('srcdoc');
      htmlPreview.removeAttribute('src');
      preview.hidden = false;
      preview.classList.add('is-error');
      preview.textContent = 'Unable to render this document.';
    }
  }

  function syncSourceScroll() {
    // Match the textarea's client area before copying offsets. Otherwise the
    // overlay clamps early at the bottom/right when native scrollbars are visible.
    const horizontalScrollbarHeight = Math.max(
      0,
      sourceInput.offsetHeight - sourceInput.clientHeight
    );
    sourceStack.style.setProperty(
      '--zig-editor-horizontal-scrollbar-height',
      `${horizontalScrollbarHeight}px`
    );
    const verticalScrollbarWidth = Math.max(
      0,
      sourceInput.offsetWidth - sourceInput.clientWidth
    );
    sourceStack.style.setProperty(
      '--zig-editor-vertical-scrollbar-width',
      `${verticalScrollbarWidth}px`
    );
    sourceHighlight.scrollTop = sourceInput.scrollTop;
    sourceHighlight.scrollLeft = sourceInput.scrollLeft;
    sourceLineNumbers.scrollTop = sourceInput.scrollTop;
  }

  function syncSourceFocus() {
    // Chromium can restore the textarea's caret scroll during focus handling.
    // Align the display layers now and again after that native update, without
    // changing the selection or scrolling the textarea to a different position.
    syncSourceScroll();
    if (state.sourceFocusFrame !== null) cancelAnimationFrame(state.sourceFocusFrame);
    state.sourceFocusFrame = requestAnimationFrame(() => {
      state.sourceFocusFrame = null;
      syncSourceScroll();
    });
  }

  function renderLineNumbers() {
    const lineCount = state.renderer?.documentAction(6) || 1;
    if (lineCount === state.lineCount) {
      syncSourceScroll();
      return;
    }
    state.lineCount = lineCount;
    sourceLineNumbers.textContent = state.renderer?.editorLineNumbers() || '1';
    const gutterWidth = Math.max(48, String(lineCount).length * 9 + 20);
    sourceStack.style.setProperty('--zig-editor-gutter-width', `${gutterWidth}px`);
    syncSourceScroll();
  }

  function syncPairedScroll(origin, target, owner) {
    if (state.language === 'html') return;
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

  function updateActiveSearchHighlights() {
    for (const mark of sourceHighlight.querySelectorAll('.zig-editor-search-match')) {
      mark.classList.toggle('is-active', Number(mark.dataset.searchIndex) === state.searchActive);
    }
  }

  function searchOptions() {
    return {
      caseSensitive: document.querySelector('#editor-search-case').checked,
      wholeWord: document.querySelector('#editor-search-word').checked,
      regex: document.querySelector('#editor-search-regex').checked,
    };
  }

  function updateSearchStatus(message = null, isError = false, invalidQuery = isError) {
    const model = state.app.ui('search', { count: state.searchMatches.length, active: state.searchActive,
      truncated: state.searchTruncated, invalid: invalidQuery });
    searchStatus.textContent = message ?? model.message;
    searchStatus.classList.toggle('is-error', isError);
    searchQuery.setAttribute('aria-invalid', String(invalidQuery));
    searchPrevious.disabled = model.disabled;
    searchNext.disabled = model.disabled;
    replaceOne.disabled = model.disabled;
    replaceAll.disabled = model.disabled;
  }

  function resetSearchState() {
    state.searchMatches = [];
    state.searchActive = null;
    state.searchTruncated = false;
  }

  function updateSearch(selectMatch = true) {
    if (!state.renderer) return;
    const query = searchQuery.value;
    if (query.length === 0) {
      state.renderer.clearEditorSearch();
      resetSearchState();
      updateSearchStatus('Type to search');
      renderSourceHighlight();
      return;
    }

    const selection = textareaSelection();
    state.renderer.setEditorSelection(selection.anchor, selection.focus);
    try {
      const result = state.renderer.searchEditor(query, searchOptions());
      state.searchMatches = result.matches;
      state.searchActive = result.active;
      state.searchTruncated = result.truncated;
      updateSearchStatus();
      renderSourceHighlight();
      if (selectMatch && result.active !== null) selectSourceRange(result.selection, true);
      else state.renderer.setEditorSelection(selection.anchor, selection.focus);
    } catch (error) {
      resetSearchState();
      updateSearchStatus(error.message, true);
      renderSourceHighlight();
    }
  }

  function moveSearch(backward) {
    if (!state.renderer || state.searchMatches.length === 0) return;
    const result = state.renderer.moveEditorSearch(backward);
    if (!result) return;
    state.searchActive = result.active;
    updateSearchStatus();
    updateActiveSearchHighlights();
    selectSourceRange(result.selection, true);
  }

  function substitute(replaceEveryMatch) {
    if (!state.renderer || state.searchMatches.length === 0) return;
    try {
      const result = state.renderer.substituteEditor(replaceQuery.value, replaceEveryMatch);
      if (result.count === 0) return;
      sourceInput.value = result.source;
      sourceInput.setSelectionRange(result.selection.start, result.selection.end);
      renderLineNumbers();
      updateDocumentState();
      updateSearch();
      const remainingStatus = searchStatus.textContent;
      updateSearchStatus(`${result.count} replaced · ${remainingStatus}`);
      scheduleRender();
    } catch (error) {
      updateSearchStatus(error.message, true, false);
    }
  }

  function setReplacementOpen(open, focusReplacement = false) {
    open = state.app.transition('replacement', open).replacementOpen;
    replaceRow.hidden = !open;
    replaceToggle.setAttribute('aria-expanded', String(open));
    replaceToggle.setAttribute('aria-pressed', String(open));
    replaceToggle.title = open ? 'Hide replacement controls' : 'Show replacement controls';
    if (open && focusReplacement) {
      replaceQuery.focus();
      replaceQuery.select();
    }
  }

  function openSearch(showReplacement = false) {
    occurrences.collapse();
    const wasOpen = state.searchOpen;
    state.searchOpen = state.app.transition('search', showReplacement).searchOpen;
    searchBar.hidden = false;
    if (!wasOpen) {
      const selection = sourceInput.value.slice(sourceInput.selectionStart, sourceInput.selectionEnd);
      const seed = state.app.ui('seed', { selection });
      if (seed !== null) searchQuery.value = seed;
      updateSearch();
    }
    setReplacementOpen(showReplacement);
    const target = showReplacement ? replaceQuery : searchQuery;
    target.focus();
    target.select();
  }

  function closeSearch() {
    if (!state.searchOpen) return;
    state.searchOpen = state.app.transition('closeSearch').searchOpen;
    searchBar.hidden = true;
    state.renderer?.clearEditorSearch();
    resetSearchState();
    renderSourceHighlight();
    sourceInput.focus();
  }

  function renderSourceHighlight() {
    if (!state.renderer) return;
    try {
      const html = state.renderer.renderEditor(true, state.language);
      const fragment = globalThis.ZigMarkdownSanitizer.sanitize(html, location.href);
      sourceHighlight.replaceChildren(fragment);
      sourceHighlight.classList.remove('is-plain');
    } catch (error) {
      console.error('Unable to highlight document source:', error);
      sourceHighlight.classList.add('is-plain');
      sourceHighlight.textContent = sourceInput.value;
    }
    occurrences.paint();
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
    state.app.invalidate();
    state.previewScripts = state.app.transition('previewScripts', false).previewScripts;
    state.renderer.documentAction(1, source);
    lineButton.disabled = false;
    sourceInput.value = state.renderer.editorSource();
    renderLineNumbers();
    state.savedSource = source;
    state.fileHandle = options.fileHandle || null;
    state.sourceUrl = options.sourceUrl || '';
    document.querySelector('#zig-editor-name').textContent = name || 'Untitled.md';
    updateLanguage(name);
    sourceInput.setSelectionRange(0, 0);
    updateDocumentState();
    if (state.searchOpen) updateSearch(false);
    else renderSourceHighlight();
    renderNow();
  }

  function updateLanguage(name) {
    state.language = state.app.ui('file', { name, fallback: 'Untitled.md' }).language;
    headingButton.hidden = state.language !== 'markdown';
    const label = state.language === 'html' ? 'HTML' : 'Markdown';
    document.querySelector('#source-heading').textContent = label;
    sourceInput.setAttribute('aria-label', `${label} source`);
    searchQuery.setAttribute('aria-label', `Find in ${label}`);
    searchQuery.placeholder = `Find in ${label}`;
    preview.hidden = state.language === 'html';
    htmlPreview.hidden = state.language !== 'html';
    if (htmlPreview.hidden) {
      state.previewScripts = state.app.transition('previewScripts', false).previewScripts;
      const empty = htmlPreview.cloneNode(false);
      empty.removeAttribute('src');
      empty.removeAttribute('srcdoc');
      empty.setAttribute('sandbox', '');
      htmlPreview.replaceWith(empty);
      htmlPreview = empty;
    }
    updatePreviewScriptToggle();
  }

  function updatePreviewScriptToggle() {
    const model = state.app.ui('htmlPreview', { scripts: state.previewScripts });
    previewScriptToggle.hidden = state.language !== 'html';
    previewScriptToggle.textContent = model.label;
    previewScriptToggle.title = model.action;
    previewScriptToggle.setAttribute('aria-pressed', String(model.scripts));
  }

  function documentPickerOptions() { return state.app.ui('picker', { language: state.language }); }

  async function loadPickedFile(handle, request) {
    const file = await handle.getFile();
    const text = await file.text();
    if (!state.app.current('open', request)) return;
    setDocument(text, file.name, { fileHandle: handle });
    notify(`Opened ${file.name}`);
  }

  async function receivePickedFile() {
    const channel = new BroadcastChannel(editorUrl.hash.slice('#open='.length));
    history.replaceState(null, '', location.pathname);
    let timer;
    const request = state.app.begin('open');
    try {
      const handle = await new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(Error('File selection expired.')), 10000);
        channel.onmessage = event => resolve(event.data);
        channel.postMessage('ready');
      });
      channel.postMessage('received');
      await loadPickedFile(handle, request);
    } catch {
      if (!state.app.current('open', request)) return;
      setDocument('# Untitled\n\n', 'Untitled.md');
      notify('Choose Open to select your file again.', true);
    } finally {
      clearTimeout(timer);
      channel.close();
    }
  }

  async function chooseFileToOpen() {
    if (!window.showOpenFilePicker) {
      notify('This Chromium version does not support opening writable files.', true);
      return;
    }
    try {
      const request = state.app.begin('open');
      const [handle] = await window.showOpenFilePicker(documentPickerOptions());
      await loadPickedFile(handle, request);
    } catch (error) {
      if (error?.name !== 'AbortError') notify(`Unable to open file: ${error.message}`, true);
    }
  }

  function requestOpenFile() {
    if (documentModel().openEffect === 'confirm') {
      openFileDialog.showModal();
      return;
    }
    chooseFileToOpen();
  }

  function writeFile(handle, request = state.app.begin('save')) {
    const fileSource = state.renderer.editorFileSource();
    state.writeQueue = state.writeQueue.catch(() => {}).then(() => writeFileSnapshot(handle, request, fileSource));
    return state.writeQueue;
  }

  async function writeFileSnapshot(handle, request, fileSource) {
    if (!state.app.current('save', request)) return false;
    const writable = await handle.createWritable();
    try {
      await writable.write(fileSource);
      await writable.close();
    } catch (error) {
      try {
        await writable.abort();
      } catch {
        // The stream may already be closed after a failed final write.
      }
      throw error;
    }
    if (!state.app.current('save', request)) return false;
    state.fileHandle = handle;
    state.savedSource = fileSource;
    state.renderer.documentAction(2, fileSource);
    document.querySelector('#zig-editor-name').textContent = handle.name;
    updateLanguage(handle.name);
    updateDocumentState();
    renderSourceHighlight();
    renderNow();
    notify(`Saved ${handle.name}`);
    return true;
  }

  async function saveAs() {
    if (!window.showSaveFilePicker) {
      notify('This Chromium version does not support saving writable files.', true);
      return false;
    }
    try {
      const request = state.app.begin('save');
      const handle = await window.showSaveFilePicker({
        ...documentPickerOptions(),
        suggestedName: document.querySelector('#zig-editor-name').textContent,
      });
      if (!state.app.current('save', request)) return false;
      return await writeFile(handle, request);
    } catch (error) {
      if (error?.name !== 'AbortError') notify(`Unable to save file: ${error.message}`, true);
      return false;
    }
  }

  async function saveOriginal() {
    if (!window.showSaveFilePicker) {
      notify('This Chromium version cannot save to the original file.', true);
      return false;
    }

    const expectedName = sourceFileName(state.sourceUrl);
    try {
      const request = state.app.begin('save');
      const handle = await window.showSaveFilePicker({
        ...documentPickerOptions(),
        id: 'zig-markdown-viewer-original',
        suggestedName: expectedName,
      });
      const file = await handle.getFile();
      if (!state.app.current('save', request)) return false;
      if (file.name !== expectedName) {
        throw new Error(`Save as ${expectedName}, not ${file.name}.`);
      }
      if (await file.text() !== state.savedSource) {
        throw new Error(
          `${expectedName} changed after it was opened. Reopen it before overwriting those changes.`
        );
      }

      if (!state.app.current('save', request)) return false;
      const saved = await writeFile(handle, request);
      if (saved) sourceInput.focus();
      return true;
    } catch (error) {
      if (error?.name !== 'AbortError') {
        notify(error.message || 'Unable to save the original file.', true);
      }
      return false;
    }
  }

  async function save() {
    const effect = documentModel().saveEffect;
    if (effect === 'original') return saveOriginal();
    if (effect === 'saveAs') return saveAs();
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
    if (documentModel().returnEffect === 'close') {
      returnToViewer();
      return;
    }
    document.querySelector('#return-dialog').showModal();
  }

  function handleGlobalKeydown(event) {
    if (!state.app) return;
    const active = event.target instanceof Element ? event.target : document.activeElement;
    const context = active === searchQuery ? 'search'
      : active === replaceQuery ? 'replacement' : active === sourceInput ? 'source' : 'page';
    const result = state.app.command({
      key: event.key, primary: event.ctrlKey || event.metaKey, mac, markdown: state.language === 'markdown', foreignPrimary: mac ? event.ctrlKey : event.metaKey,
      alt: event.altKey, shift: event.shiftKey, composing: state.composing || event.isComposing,
      altGraph: event.getModifierState('AltGraph'), cancelable: event.cancelable,
      dialogOpen: !!document.querySelector('dialog[open]'), searchOpen: state.searchOpen, context,
    });
    if (!result.consume) return;
    if (state.language !== 'markdown' && (result.command === 'heading.open' || result.command.startsWith('editor.markdown.'))) return;
    if (result.command === 'selection.collapse' && state.renderer?.occurrenceCount() < 2) return;
    const visualKey = nativeMovementKeys[result.command.split('.').at(-1)];
    if (visualKey === event.key && !event.altKey && !event.ctrlKey && !event.metaKey &&
        event.shiftKey === result.command.startsWith('editor.selection.')) {
      state.renderer?.endInputGroup();
      return; // Chromium retains its preferred visual column and scrolls the caret.
    }
    event.preventDefault();
    event.stopPropagation();
    executeCommand(result.command);
  }

  const nativeMovementKeys = Object.freeze({ visualUp: 'ArrowUp', visualDown: 'ArrowDown', pageUp: 'PageUp', pageDown: 'PageDown' });

  const navigationPoint = globalThis.ZigEditorLayout.textLocator(sourceHighlight);
  function revealNavigationOffset(offset) {
    revealSourceOffset(offset);
    if (sourceInput.scrollWidth <= sourceInput.clientWidth) return;
    const line = state.renderer.exports.editorLineForOffset(offset);
    if (state.renderer.exports.editorLineStart(line + 1) === offset) {
      sourceInput.scrollLeft = 0;
      return;
    }
    syncSourceScroll();
    const range = new Range();
    range.setStart(...navigationPoint(offset));
    range.collapse(true);
    const caret = range.getBoundingClientRect();
    if (!caret.height) return;
    const left = sourceLineNumbers.getBoundingClientRect().right + 4;
    const right = sourceInput.getBoundingClientRect().left + sourceInput.clientWidth - 4;
    if (caret.left < left) sourceInput.scrollLeft += caret.left - left;
    else if (caret.right > right) sourceInput.scrollLeft += caret.right - right;
  }

  function navigateSource(id, savedSelection) {
    if (!state.renderer || state.composing) return;
    const [namespace, kind, motion] = id.split('.');
    if (namespace !== 'editor') return;
    const extend = kind === 'selection';
    const selection = savedSelection || textareaSelection();
    sourceInput.focus({ preventScroll: true });
    if (savedSelection) sourceInput.setSelectionRange(Math.min(selection.anchor, selection.focus),
      Math.max(selection.anchor, selection.focus), selection.anchor > selection.focus ? 'backward' : 'forward');
    if (kind === 'scroll') {
      const line = parseFloat(getComputedStyle(sourceInput).lineHeight);
      sourceInput.scrollBy(0, motion === 'up' ? -line : line);
      return;
    }
    occurrences.collapse();
    if (nativeMovementKeys[motion]) {
      // Palette and rebound keys use Chromium's text layout for wrapped lines.
      const line = parseFloat(getComputedStyle(sourceInput).lineHeight);
      const steps = motion.startsWith('page') ? Math.max(1, Math.floor(sourceInput.clientHeight / line) - 1) : 1;
      const direction = motion.endsWith('Up') ? 'backward' : 'forward';
      for (let index = 0; index < steps; index++) window.getSelection().modify(extend ? 'extend' : 'move', direction, 'line');
      const moved = textareaSelection();
      state.renderer.setEditorSelection(moved.anchor, moved.focus);
    } else {
      state.renderer.setEditorSelection(selection.anchor, selection.focus);
      const moved = state.renderer.moveEditor(id);
      const direction = state.renderer.editorSelection().direction;
      sourceInput.setSelectionRange(moved.start, moved.end, direction);
      revealNavigationOffset(direction === 'backward' ? moved.start : moved.end);
    }
    syncSourceScroll();
  }

  function executeCommand(id, selection) {
    state.renderer?.endInputGroup();
    if (/^editor\.(cursor|selection|scroll)\./.test(id)) return navigateSource(id, selection);
    if (id.startsWith('editor.markdown.') && state.language !== 'markdown') return;
    if (id.startsWith('editor.line.') || id.startsWith('editor.markdown.')) return runTextCommand(id, selection);
    switch (id) {
      case 'selection.addNext': occurrences.select(false, selection); break;
      case 'selection.allOccurrences': occurrences.select(true, selection); break;
      case 'selection.collapse': occurrences.collapse(); break;
      case 'workbench.palette.open': paletteSelection = textareaSelection(); palette.open(); break;
      case 'workbench.shortcuts.open': palette.open(true); break;
      case 'view.preview.toggle': setPreviewVisible(!state.previewVisible); break;
      case 'view.theme.cycle': cycleTheme(); break;
      case 'view.return': requestReturnToViewer(); break;
      case 'editor.undo': restoreHistory(false); break;
      case 'editor.redo': restoreHistory(true); break;
      case 'file.open': requestOpenFile(); break;
      case 'file.save': save(); break;
      case 'file.saveAs': saveAs(); break;
      case 'search.open': openSearch(); break;
      case 'recent.open': globalThis.ZigBrowser.openRecent(); break;
      case 'heading.open': occurrences.collapse(); openHeadingSearch(); break;
      case 'line.open': occurrences.collapse(); openLineDialog(); break;
      case 'search.openReplace': openSearch(true); break;
      case 'search.close': closeSearch(); break;
      case 'search.next': moveSearch(false); break;
      case 'search.previous': moveSearch(true); break;
      case 'search.replace': substitute(false); break;
      case 'search.replaceAll': substitute(true); break;
    }
  }

  async function cycleTheme() {
    state.theme = state.app.transition('theme').settings.theme;
    document.documentElement.dataset.zigMarkdownTheme = state.theme;
    await storageSet({ theme: state.theme });
    notify(`Theme: ${state.theme}`);
  }

  function commitNativeInput(event) {
    if (!state.renderer) return;
    const selection = textareaSelection();
    try {
      const edit = state.pendingNativeEdit;
      state.pendingNativeEdit = null;
      if (!edit || edit.type !== event?.inputType ||
          !state.renderer.applyNativeInput(edit, selection, sourceInput.value.length)) {
        state.renderer.setEditorSource(sourceInput.value, selection.anchor, selection.focus);
      }
      renderLineNumbers();
      updateDocumentState();
      if (state.searchOpen) updateSearch(false);
      else renderSourceHighlight();
      scheduleRender();
    } catch (error) {
      sourceInput.value = state.renderer.editorSource();
      const previous = state.renderer.editorSelection();
      sourceInput.setSelectionRange(previous.start, previous.end, previous.direction);
      notify(error.message, true);
    }
  }

  function runTextCommand(id, selection = textareaSelection()) {
    if (!state.renderer || state.composing) return;
    occurrences.collapse();
    state.renderer.setEditorSelection(selection.anchor, selection.focus);
    try {
      if (state.renderer.textCommand(id)) refreshEditedSource();
      sourceInput.focus({ preventScroll: true });
    } catch (error) {
      notify(error.message, true);
    }
  }

  function restoreHistory(redo) {
    if (!state.renderer || state.composing) return;
    const selection = textareaSelection();
    state.renderer.setEditorSelection(selection.anchor, selection.focus);
    if (state.renderer.documentAction(redo ? 4 : 3)) refreshEditedSource();
  }

  function refreshEditedSource() {
    sourceInput.value = state.renderer.editorSource();
    const restored = state.renderer.editorSelection();
    sourceInput.setSelectionRange(restored.start, restored.end, restored.direction);
    renderLineNumbers();
    updateDocumentState();
    if (state.searchOpen) updateSearch(false);
    else renderSourceHighlight();
    revealSourceOffset(restored.direction === 'backward' ? restored.start : restored.end);
    scheduleRender();
  }

  function updateShortcutHints() {
    const { commands, bindings } = commandCatalog();
    function shortcuts(id) {
      return [...new Set(bindings.filter(binding => binding.command === id)
        .map(binding => globalThis.ZigEditorPalette.shortcut(binding, mac)))];
    }
    for (const button of document.querySelectorAll('button[data-command]')) {
      const id = button.dataset.command;
      const keys = shortcuts(id);
      const hint = keys.length ? ' (' + keys.join(', ') + ')' : '';
      button.dataset.shortcutHint = hint;
      button.dataset.baseTitle ??= button.title || commands.find(command => command.id === id).label;
      button.title = (button === previewToggle ? (state.previewVisible ? 'Hide preview pane' : 'Show preview pane') : button.dataset.baseTitle) + hint;
      if (keys.length) button.setAttribute('aria-keyshortcuts', keys.join(' ')
        .replaceAll('Ctrl+', 'Control+').replaceAll('Command+', 'Meta+').replaceAll('Option+', 'Alt+'));
      else button.removeAttribute('aria-keyshortcuts');
    }
    document.querySelector('#editor-shortcut-hints').textContent = ['search.open', 'search.openReplace', 'file.open', 'file.save']
      .filter(id => shortcuts(id).length).map(id => shortcuts(id)[0] + ' ' + commands.find(command => command.id === id).label).join(' · ');
  }

  function bindActions() {
    for (const button of document.querySelectorAll('button[data-command]')) {
      button.addEventListener('click', () => executeCommand(button.dataset.command));
    }
    const returnDialog = document.querySelector('#return-dialog');
    document.querySelector('#cancel-return').addEventListener('click', () => returnDialog.close());
    document.querySelector('#discard-return').addEventListener('click', () => {
      returnDialog.close();
      returnToViewer();
    });
    document.querySelector('#save-return').addEventListener('click', async () => {
      returnDialog.close();
      if (await save() && !isDirty()) returnToViewer();
    });
    document.querySelector('#cancel-open-file').addEventListener('click', () => {
      openFileDialog.close();
      sourceInput.focus();
    });
    document.querySelector('#confirm-open-file').addEventListener('click', () => {
      openFileDialog.close();
      chooseFileToOpen();
    });
    lineDialog.querySelector('form').addEventListener('submit', goToLine);
    lineInput.addEventListener('input', resetLineHint);
    document.querySelector('#cancel-line').addEventListener('click', () => lineDialog.close());
    previewScriptToggle.addEventListener('click', () => {
      state.previewScripts = state.app.transition('previewScripts', !state.previewScripts).previewScripts;
      updatePreviewScriptToggle();
      renderNow();
    });
    searchBar.addEventListener('submit', event => event.preventDefault());
    searchQuery.addEventListener('input', () => updateSearch());
    for (const option of searchBar.querySelectorAll('.zig-editor-search-option input')) {
      option.addEventListener('change', () => updateSearch());
    }
    replaceToggle.addEventListener('click', () => {
      setReplacementOpen(replaceRow.hidden, replaceRow.hidden);
    });
    sourceInput.addEventListener('beforeinput', event => {
      state.pendingNativeEdit = null;
      if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
        if (!event.cancelable || state.composing) return;
        event.preventDefault();
        restoreHistory(event.inputType === 'historyRedo');
        return;
      }
      if (occurrences.beforeInput(event)) return;
      const selection = textareaSelection();
      state.renderer?.setEditorSelection(selection.anchor, selection.focus);
      if (!state.composing && !event.isComposing) state.pendingNativeEdit = {
        type: event.inputType, time: event.timeStamp, start: sourceInput.selectionStart, end: sourceInput.selectionEnd,
        data: ['insertLineBreak', 'insertParagraph'].includes(event.inputType) ? '\n' : event.data,
      };
    });
    for (const event of ['pointerdown', 'blur']) {
      sourceInput.addEventListener(event, () => state.renderer?.endInputGroup());
    }
    sourceInput.addEventListener('compositionstart', () => {
      state.renderer?.endInputGroup();
      occurrences.collapse();
      state.composing = true;
      state.pendingNativeEdit = null;
      sourceStack.classList.add('is-composing');
    });
    sourceInput.addEventListener('compositionend', () => {
      state.composing = false;
      sourceStack.classList.remove('is-composing');
      commitNativeInput();
    });
    sourceInput.addEventListener('input', event => {
      if (!state.composing && !event.isComposing) commitNativeInput(event);
    });
    sourceInput.addEventListener('select', () => {
      if (!state.renderer || state.composing) return;
      const selection = textareaSelection();
      const previousCount = state.renderer.occurrenceCount();
      state.renderer.setEditorSelection(selection.anchor, selection.focus);
      if (previousCount !== state.renderer.occurrenceCount()) occurrences.paint();
    });
    sourceInput.addEventListener('scroll', handleSourceScroll, { passive: true });
    sourceInput.addEventListener('focus', syncSourceFocus);
    preview.addEventListener('scroll', handlePreviewScroll, { passive: true });
    window.addEventListener('focus', syncSourceFocus);
    window.addEventListener('resize', syncSourceScroll, { passive: true });
    window.addEventListener('keydown', handleGlobalKeydown, true);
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
    state.app = await globalThis.ZigViewerApp.load();
    globalThis.ZigMarkdownSanitizer.initialize(state.app);
    state.sourceUrl = sourceInfo(initialUrl).sourceUrl;
    const settings = state.app.transition('settings', await storageGet(state.app.settings())).settings;
    state.theme = settings.theme;
    document.documentElement.dataset.zigMarkdownTheme = state.theme;
    shortcuts = globalThis.ZigShortcutSettings.create(state.app, () => {
      updateShortcutHints();
      palette.refresh();
    });
    await shortcuts.start();
    bindActions();
    try {
      state.renderer = await globalThis.ZigMarkdownRenderer.load();
    } catch (error) {
      console.error('Unable to load the Markdown renderer:', error);
      preview.classList.add('is-error');
      preview.textContent = 'Unable to load the Markdown renderer.';
      return;
    }

    if (editorUrl.hash.startsWith('#open=')) {
      await receivePickedFile();
    } else if (initialUrl === chrome.runtime.getURL('moving-average.md')) {
      const response = await fetch(initialUrl);
      setDocument(await response.text(), 'moving-average.md');
    } else if (state.sourceUrl) {
      const response = await fetchSource(state.sourceUrl);
      if (response?.ok) {
        state.sourceUrl = response.url || state.sourceUrl;
        setDocument(response.source, fileName(state.sourceUrl), { sourceUrl: state.sourceUrl });
      } else {
        setDocument('# Untitled\n\n', 'Untitled.md');
        notify(response?.error || 'Unable to load the requested document.', true);
      }
    } else {
      setDocument('# Untitled\n\n', 'Untitled.md');
    }
    sourceInput.focus();
  }

  initialize();
})();
