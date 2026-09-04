(() => {
  'use strict';

  const sourceInput = document.querySelector('#zig-editor-source');
  const sourceHighlight = document.querySelector('#zig-editor-highlight');
  const sourceLineNumbers = document.querySelector('#zig-editor-line-numbers');
  const sourceStack = sourceInput.parentElement;
  const workspace = document.querySelector('.zig-editor-workspace');
  const previewPane = document.querySelector('#editor-preview-pane');
  const preview = document.querySelector('#zig-md-document');
  const previewToggle = document.querySelector('#toggle-preview');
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
  const originalFileDialog = document.querySelector('#original-file-dialog');
  const originalFileError = document.querySelector('#original-file-error');
  const chooseOriginalFile = document.querySelector('#choose-original-file');
  const openFileDialog = document.querySelector('#open-file-dialog');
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
    searchOpen: false,
    searchMatches: [],
    searchActive: null,
    searchTruncated: false,
    previewVisible: true,
    lineCount: 0,
    theme: 'auto',
    returnTabId: Number.isInteger(returnTabId) && returnTabId >= 0 ? returnTabId : null,
    allowClose: false,
    returnAfterOriginalSave: false,
  };

  function safeSourceUrl(value) {
    try {
      const parsed = new URL(value);
      return ['file:', 'http:', 'https:'].includes(parsed.protocol) ? parsed.href : '';
    } catch {
      return '';
    }
  }

  function sourceFileName(url) {
    try {
      const name = new URL(url).pathname.split('/').filter(Boolean).pop();
      return name ? decodeURIComponent(name) : 'Untitled.md';
    } catch {
      return 'Untitled.md';
    }
  }

  function fileName(url) {
    return sourceFileName(url).replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Untitled.md';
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

  function hasLocalSource() {
    try {
      return new URL(state.sourceUrl).protocol === 'file:';
    } catch {
      return false;
    }
  }

  function updateDocumentState() {
    const dirty = isDirty();
    const status = document.querySelector('#zig-editor-state');
    status.textContent = dirty
      ? 'Unsaved changes'
      : state.fileHandle
        ? 'Saved locally'
        : hasLocalSource()
          ? 'Permission required to save original'
          : 'Save As required';
    status.classList.toggle('is-dirty', dirty);
    document.title = `${dirty ? '● ' : ''}${document.querySelector('#zig-editor-name').textContent} · Markdown Editor`;
  }

  function setPreviewVisible(visible) {
    state.previewVisible = visible;
    previewPane.hidden = !visible;
    workspace.classList.toggle('is-preview-hidden', !visible);
    previewToggle.textContent = visible ? 'Hide Preview' : 'Show Preview';
    previewToggle.title = visible ? 'Hide preview pane' : 'Show preview pane';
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
    const lineHeight = Number.parseFloat(getComputedStyle(sourceInput).lineHeight) || 22;
    const line = sourceInput.value.slice(0, offset).split('\n').length - 1;
    const targetTop = line * lineHeight;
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
    const horizontalScrollbarHeight = Math.max(
      0,
      sourceInput.offsetHeight - sourceInput.clientHeight
    );
    sourceStack.style.setProperty(
      '--zig-editor-horizontal-scrollbar-height',
      `${horizontalScrollbarHeight}px`
    );
    sourceLineNumbers.scrollTop = sourceInput.scrollTop;
  }

  function renderLineNumbers() {
    let lineCount = 1;
    for (let index = 0; index < sourceInput.value.length; index += 1) {
      if (sourceInput.value.charCodeAt(index) === 10) lineCount += 1;
    }
    if (lineCount === state.lineCount) {
      syncSourceScroll();
      return;
    }
    state.lineCount = lineCount;
    const numbers = new Array(lineCount);
    for (let index = 0; index < lineCount; index += 1) numbers[index] = String(index + 1);
    sourceLineNumbers.textContent = numbers.join('\n');
    const gutterWidth = Math.max(48, String(lineCount).length * 9 + 20);
    sourceStack.style.setProperty('--zig-editor-gutter-width', `${gutterWidth}px`);
    syncSourceScroll();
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

  function decorateSearchMatches() {
    if (state.searchMatches.length === 0) return;
    const walker = document.createTreeWalker(sourceHighlight, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let offset = 0;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      nodes.push({ node, start: offset, end: offset + node.data.length });
      offset += node.data.length;
    }

    for (const entry of nodes) {
      const overlaps = [];
      for (let index = 0; index < state.searchMatches.length; index += 1) {
        const match = state.searchMatches[index];
        if (match.end <= entry.start) continue;
        if (match.start >= entry.end) break;
        if (match.end > match.start) overlaps.push({ match, index });
      }
      if (overlaps.length === 0) continue;

      const fragment = document.createDocumentFragment();
      let localOffset = 0;
      for (const { match, index } of overlaps) {
        const start = Math.max(match.start, entry.start) - entry.start;
        const end = Math.min(match.end, entry.end) - entry.start;
        if (start > localOffset) fragment.append(entry.node.data.slice(localOffset, start));
        const mark = document.createElement('mark');
        mark.className = `zig-editor-search-match${index === state.searchActive ? ' is-active' : ''}`;
        mark.dataset.searchIndex = String(index);
        mark.textContent = entry.node.data.slice(start, end);
        fragment.append(mark);
        localOffset = end;
      }
      if (localOffset < entry.node.data.length) {
        fragment.append(entry.node.data.slice(localOffset));
      }
      entry.node.replaceWith(fragment);
    }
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
    const count = state.searchMatches.length;
    const suffix = state.searchTruncated ? '+' : '';
    searchStatus.textContent = message ?? (
      count === 0
        ? 'No results'
        : `${state.searchActive + 1} of ${count}${suffix}`
    );
    searchStatus.classList.toggle('is-error', isError);
    searchQuery.setAttribute('aria-invalid', String(invalidQuery));
    searchPrevious.disabled = count === 0 || invalidQuery;
    searchNext.disabled = count === 0 || invalidQuery;
    replaceOne.disabled = count === 0 || invalidQuery;
    replaceAll.disabled = count === 0 || invalidQuery;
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
    const wasOpen = state.searchOpen;
    state.searchOpen = true;
    searchBar.hidden = false;
    if (!wasOpen) {
      const selection = sourceInput.value.slice(sourceInput.selectionStart, sourceInput.selectionEnd);
      if (selection.length > 0 && selection.length <= 256 && !selection.includes('\n')) {
        searchQuery.value = selection;
      }
      updateSearch();
    }
    setReplacementOpen(showReplacement);
    const target = showReplacement ? replaceQuery : searchQuery;
    target.focus();
    target.select();
  }

  function closeSearch() {
    if (!state.searchOpen) return;
    state.searchOpen = false;
    searchBar.hidden = true;
    state.renderer?.clearEditorSearch();
    resetSearchState();
    renderSourceHighlight();
    sourceInput.focus();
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
    decorateSearchMatches();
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
    renderLineNumbers();
    state.savedSource = source;
    state.fileHandle = options.fileHandle || null;
    state.sourceUrl = options.sourceUrl || '';
    document.querySelector('#zig-editor-name').textContent = name || 'Untitled.md';
    sourceInput.setSelectionRange(0, 0);
    state.renderer?.setEditorSource(source, 0, 0);
    updateDocumentState();
    if (state.searchOpen) updateSearch(false);
    else renderSourceHighlight();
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

  async function chooseFileToOpen() {
    if (!window.showOpenFilePicker) {
      notify('This Chromium version does not support opening writable files.', true);
      return;
    }
    try {
      const [handle] = await window.showOpenFilePicker(markdownPickerOptions());
      const file = await handle.getFile();
      setDocument(await file.text(), file.name, { fileHandle: handle });
      notify(`Opened ${file.name}`);
    } catch (error) {
      if (error?.name !== 'AbortError') notify(`Unable to open file: ${error.message}`, true);
    }
  }

  function requestOpenFile() {
    if (isDirty()) {
      openFileDialog.showModal();
      return;
    }
    chooseFileToOpen();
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

  function requestOriginalFileSave(returnAfterSave = false) {
    state.returnAfterOriginalSave = returnAfterSave;
    document.querySelector('#original-file-name').textContent = sourceFileName(state.sourceUrl);
    originalFileError.hidden = true;
    originalFileError.textContent = '';
    originalFileDialog.showModal();
  }

  async function authorizeAndSaveOriginal() {
    if (!window.showOpenFilePicker) {
      originalFileError.textContent = 'This Chromium version cannot grant access to the original file.';
      originalFileError.hidden = false;
      return false;
    }

    const expectedName = sourceFileName(state.sourceUrl);
    chooseOriginalFile.disabled = true;
    chooseOriginalFile.setAttribute('aria-busy', 'true');
    originalFileError.hidden = true;
    originalFileError.textContent = '';
    try {
      const [handle] = await window.showOpenFilePicker(markdownPickerOptions());
      const file = await handle.getFile();
      if (file.name !== expectedName) {
        throw new Error(`Select ${expectedName}, not ${file.name}.`);
      }
      if (await file.text() !== state.savedSource) {
        throw new Error(
          `${expectedName} changed after it was opened. Reopen it before overwriting those changes.`
        );
      }

      const saved = await writeFile(handle);
      if (!saved) return false;
      const returnAfterSave = state.returnAfterOriginalSave;
      state.returnAfterOriginalSave = false;
      originalFileDialog.close();
      if (returnAfterSave) returnToViewer();
      else sourceInput.focus();
      return true;
    } catch (error) {
      if (error?.name !== 'AbortError') {
        originalFileError.textContent = error.message || 'Unable to access the original file.';
        originalFileError.hidden = false;
      }
      return false;
    } finally {
      chooseOriginalFile.disabled = false;
      chooseOriginalFile.removeAttribute('aria-busy');
    }
  }

  async function save(options = {}) {
    if (!state.fileHandle) {
      if (hasLocalSource()) {
        requestOriginalFileSave(options.returnAfterSave === true);
        return false;
      }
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

  function handleGlobalKeydown(event) {
    if (event.isComposing) return;
    const primary = event.ctrlKey || event.metaKey;
    if (primary && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      openSearch();
      return;
    }
    if (primary && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'h') {
      event.preventDefault();
      openSearch(true);
      return;
    }
    if (state.searchOpen && event.key === 'F3' && !primary && !event.altKey) {
      event.preventDefault();
      moveSearch(event.shiftKey);
    }
  }

  function handleSearchKeydown(event) {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeSearch();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      moveSearch(event.shiftKey);
    }
  }

  function handleReplaceKeydown(event) {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeSearch();
      return;
    }
    if (event.key === 'Enter' && !event.altKey && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      substitute(event.ctrlKey || event.metaKey);
    }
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
      requestOpenFile();
      return;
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
      if (await save({ returnAfterSave: true }) && !isDirty()) returnToViewer();
    });
    document.querySelector('#open-file').addEventListener('click', requestOpenFile);
    document.querySelector('#save-file').addEventListener('click', save);
    document.querySelector('#save-file-as').addEventListener('click', saveAs);
    document.querySelector('#cancel-original-file').addEventListener('click', () => {
      state.returnAfterOriginalSave = false;
      originalFileDialog.close();
      sourceInput.focus();
    });
    chooseOriginalFile.addEventListener('click', authorizeAndSaveOriginal);
    originalFileDialog.addEventListener('cancel', () => {
      state.returnAfterOriginalSave = false;
    });
    document.querySelector('#cancel-open-file').addEventListener('click', () => {
      openFileDialog.close();
      sourceInput.focus();
    });
    document.querySelector('#confirm-open-file').addEventListener('click', () => {
      openFileDialog.close();
      chooseFileToOpen();
    });
    previewToggle.addEventListener('click', () => setPreviewVisible(!state.previewVisible));
    document.querySelector('#toggle-theme').addEventListener('click', cycleTheme);
    searchBar.addEventListener('submit', event => event.preventDefault());
    searchQuery.addEventListener('input', () => updateSearch());
    searchQuery.addEventListener('keydown', handleSearchKeydown);
    replaceQuery.addEventListener('keydown', handleReplaceKeydown);
    for (const option of searchBar.querySelectorAll('.zig-editor-search-option input')) {
      option.addEventListener('change', () => updateSearch());
    }
    searchPrevious.addEventListener('click', () => moveSearch(true));
    searchNext.addEventListener('click', () => moveSearch(false));
    replaceToggle.addEventListener('click', () => {
      setReplacementOpen(replaceRow.hidden, replaceRow.hidden);
    });
    replaceOne.addEventListener('click', () => substitute(false));
    replaceAll.addEventListener('click', () => substitute(true));
    document.querySelector('#editor-search-close').addEventListener('click', closeSearch);
    sourceInput.addEventListener('keydown', handleKeydown);
    sourceInput.addEventListener('input', () => {
      const selection = textareaSelection();
      state.renderer?.setEditorSource(sourceInput.value, selection.anchor, selection.focus);
      renderLineNumbers();
      updateDocumentState();
      if (state.searchOpen) updateSearch(false);
      else renderSourceHighlight();
      scheduleRender();
    });
    sourceInput.addEventListener('scroll', handleSourceScroll, { passive: true });
    preview.addEventListener('scroll', handlePreviewScroll, { passive: true });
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
    const settings = await storageGet({ theme: 'auto' });
    state.theme = settings.theme;
    document.documentElement.dataset.zigMarkdownTheme = state.theme;
    bindActions();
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
