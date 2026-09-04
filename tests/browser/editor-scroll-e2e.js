(() => {
  'use strict';

  const source = document.querySelector('#zig-editor-source');
  const sourcePane = source.closest('.zig-editor-pane');
  const sourceHighlight = document.querySelector('#zig-editor-highlight');
  const lineNumbers = document.querySelector('#zig-editor-line-numbers');
  const workspace = document.querySelector('.zig-editor-workspace');
  const previewPane = document.querySelector('#editor-preview-pane');
  const preview = document.querySelector('#zig-md-document');
  const previewToggle = document.querySelector('#toggle-preview');

  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }

  function scrollRange(element) {
    return Math.max(0, element.scrollHeight - element.clientHeight);
  }

  function progress(element) {
    const range = scrollRange(element);
    return range === 0 ? 0 : element.scrollTop / range;
  }

  function wait(milliseconds) {
    return new Promise(resolve => setTimeout(resolve, milliseconds));
  }

  async function run() {
    for (let attempt = 0; source.value.length === 0 && attempt < 100; attempt += 1) {
      await wait(25);
    }
    assert(source.value.length > 0, 'editor did not initialize');
    const originalSource = source.value;

    source.value = Array.from({ length: 100 }, (_, index) =>
      `## Heading ${index + 1}${index === 0 || index === 89 ? ' ScrollTarget' : ''}` +
      `\n\nParagraph ${index + 1} with enough text to render.\n`
    ).join('\n') + `\nHorizontalTarget\n${'x'.repeat(240)} HorizontalTarget\n`;
    source.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(300);

    const splitSourceWidth = sourcePane.getBoundingClientRect().width;
    const normalPreviewToggleBackground = getComputedStyle(previewToggle).backgroundColor;
    previewToggle.click();
    await wait(25);
    assert(previewPane.hidden, 'preview toggle did not hide the preview pane');
    assert(workspace.classList.contains('is-preview-hidden'), 'workspace kept its split layout');
    assert(previewToggle.textContent === 'Show Preview', 'preview toggle did not offer restoration');
    assert(previewToggle.getAttribute('aria-expanded') === 'false', 'hidden preview remained expanded');
    assert(previewToggle.getAttribute('aria-pressed') === 'true', 'hidden-preview toggle is not active');
    assert(
      getComputedStyle(previewToggle).backgroundColor !== normalPreviewToggleBackground,
      'hidden-preview toggle is not highlighted'
    );
    assert(
      sourcePane.getBoundingClientRect().width >= workspace.getBoundingClientRect().width - 1,
      'source pane did not expand across the hidden preview'
    );
    assert(source.clientHeight > window.innerHeight / 2, 'hidden preview collapsed the source height');
    assert(
      sourceHighlight.textContent.includes('Heading 1 ScrollTarget') &&
        sourceHighlight.querySelector('pre').getBoundingClientRect().height > 0,
      'source text disappeared after hiding the preview'
    );
    assert(!source.readOnly, 'source became read-only after hiding the preview');
    assert(
      source.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      })),
      'Escape still activated modal navigation'
    );
    assert(!source.readOnly, 'source entered navigation mode after Escape');

    source.value += '\nPreviewToggleTarget\n';
    source.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(180);
    assert(preview.textContent.includes('PreviewToggleTarget'), 'hidden preview stopped rendering');

    previewToggle.click();
    await wait(25);
    assert(!previewPane.hidden, 'second preview toggle click did not restore the preview pane');
    assert(!workspace.classList.contains('is-preview-hidden'), 'workspace stayed in one-pane layout');
    assert(previewToggle.textContent === 'Hide Preview', 'restored toggle label is incorrect');
    assert(previewToggle.getAttribute('aria-expanded') === 'true', 'restored preview is not expanded');
    assert(previewToggle.getAttribute('aria-pressed') === 'false', 'restored-preview toggle stayed active');
    assert(
      getComputedStyle(previewToggle).backgroundColor === normalPreviewToggleBackground,
      'restored-preview toggle did not return to normal styling'
    );
    assert(
      sourcePane.getBoundingClientRect().width <= splitSourceWidth + 1,
      'source pane did not return to the split layout'
    );

    const expectedLineCount = source.value.split('\n').length;
    const renderedLineNumbers = lineNumbers.textContent.split('\n');
    assert(renderedLineNumbers.length === expectedLineCount, 'line-number count is incorrect');
    assert(renderedLineNumbers[0] === '1', 'line-number gutter does not start at one');
    assert(
      renderedLineNumbers.at(-1) === String(expectedLineCount),
      'line-number gutter does not include the final line'
    );
    assert(
      Number.parseFloat(getComputedStyle(source).paddingLeft) >
        Number.parseFloat(getComputedStyle(lineNumbers).width),
      'source text does not begin to the right of the line-number gutter'
    );
    const sourceLineHeight = Number.parseFloat(getComputedStyle(source).lineHeight);
    assert(Number.isInteger(sourceLineHeight), 'source uses a fractional line height that can misalign the caret');
    assert(
      sourceLineHeight === Number.parseFloat(getComputedStyle(sourceHighlight).lineHeight),
      'source and highlight line heights differ'
    );
    assert(
      sourceLineHeight === Number.parseFloat(getComputedStyle(lineNumbers).lineHeight),
      'source and line-number line heights differ'
    );

    assert(scrollRange(source) > 0, 'source pane is not independently scrollable');
    assert(scrollRange(preview) > 0, 'preview pane is not independently scrollable');
    assert(getComputedStyle(source).scrollbarWidth !== 'none', 'source scrollbar is hidden');
    assert(getComputedStyle(preview).scrollbarWidth === 'none', 'preview scrollbar is visible');
    assert(
      getComputedStyle(preview, '::-webkit-scrollbar').width === '0px',
      'preview WebKit scrollbar still occupies space'
    );

    source.scrollTop = scrollRange(source) / 2;
    await wait(50);
    assert(
      Math.abs(lineNumbers.scrollTop - source.scrollTop) <= 1,
      'line numbers did not follow source scrolling'
    );
    assert(Math.abs(progress(preview) - 0.5) < 0.01, 'source-to-preview middle sync failed');

    preview.scrollTop = scrollRange(preview) / 4;
    await wait(50);
    assert(Math.abs(progress(source) - 0.25) < 0.01, 'preview-to-source middle sync failed');

    source.scrollTop = source.scrollHeight;
    await wait(50);
    assert(
      Math.abs(lineNumbers.scrollTop - source.scrollTop) <= 1,
      `line numbers did not remain aligned at the source bottom (${lineNumbers.scrollTop}/${source.scrollTop})`
    );
    assert(
      Math.abs(preview.scrollTop - scrollRange(preview)) <= 1,
      'source bottom did not map to preview bottom'
    );
    assert(
      preview.lastElementChild.getBoundingClientRect().bottom <=
        preview.getBoundingClientRect().bottom + 1,
      'last rendered block is not visible at the bottom'
    );

    preview.scrollTop = preview.scrollHeight;
    await wait(50);
    assert(
      Math.abs(source.scrollTop - scrollRange(source)) <= 1,
      'preview bottom did not map to source bottom'
    );

    const searchShortcut = new KeyboardEvent('keydown', {
      key: 'f',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    assert(!window.dispatchEvent(searchShortcut), 'Ctrl+F did not prevent browser search');
    const searchBar = document.querySelector('#editor-search');
    const searchQuery = document.querySelector('#editor-search-query');
    const searchRegex = document.querySelector('#editor-search-regex');
    const searchStatus = document.querySelector('#editor-search-status');
    const searchNext = document.querySelector('#editor-search-next');
    const replaceToggle = document.querySelector('#editor-replace-toggle');
    const replaceRow = document.querySelector('#editor-replace-row');
    assert(!searchBar.hidden, 'custom search bar did not open');
    assert(document.activeElement === searchQuery, 'search query did not receive focus');
    assert(replaceRow.hidden, 'Ctrl+F opened replacement controls');
    assert(replaceToggle.getAttribute('aria-pressed') === 'false', 'collapsed toggle is active');

    const collapsedToggleBackground = getComputedStyle(replaceToggle).backgroundColor;
    replaceToggle.click();
    assert(!replaceRow.hidden, 'replacement toggle did not expand the replacement row');
    assert(replaceToggle.getAttribute('aria-expanded') === 'true', 'expanded state was not exposed');
    assert(replaceToggle.getAttribute('aria-pressed') === 'true', 'expanded toggle is not active');
    assert(
      getComputedStyle(replaceToggle).backgroundColor !== collapsedToggleBackground,
      'expanded replacement toggle is not highlighted'
    );
    replaceToggle.click();
    assert(replaceRow.hidden, 'second replacement toggle click did not collapse the row');
    assert(replaceToggle.getAttribute('aria-expanded') === 'false', 'collapsed state was not exposed');
    assert(replaceToggle.getAttribute('aria-pressed') === 'false', 'collapsed toggle remained active');
    assert(
      getComputedStyle(replaceToggle).backgroundColor === collapsedToggleBackground,
      'collapsed replacement toggle did not return to its normal style'
    );

    searchRegex.checked = true;
    searchRegex.dispatchEvent(new Event('change', { bubbles: true }));
    searchQuery.value = '(?m)^## Heading (9|10)$';
    searchQuery.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(50);
    assert(searchStatus.textContent === '1 of 2', 'regex match count is incorrect');
    assert(
      document.querySelectorAll('.zig-editor-search-match').length === 2,
      'search matches were not highlighted'
    );
    const initialActiveMatch = document.querySelector('.zig-editor-search-match.is-active');
    const initialInactiveMatch = document.querySelector('.zig-editor-search-match:not(.is-active)');
    assert(initialActiveMatch, 'current search match was not marked active');
    assert(initialInactiveMatch, 'other search match was not marked inactive');
    assert(
      getComputedStyle(initialActiveMatch).backgroundColor !==
        getComputedStyle(initialInactiveMatch).backgroundColor,
      'current search match is not visually distinct'
    );
    assert(
      getComputedStyle(initialActiveMatch).color === 'rgb(31, 35, 40)' &&
        getComputedStyle(initialInactiveMatch).color === 'rgb(31, 35, 40)',
      'search-match text does not contrast with its yellow background'
    );

    searchQuery.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    }));
    await wait(25);
    assert(searchStatus.textContent === '2 of 2', 'Enter did not select the next match');
    assert(
      source.value.slice(source.selectionStart, source.selectionEnd) === '## Heading 10',
      'next match was not selected in the source'
    );

    searchRegex.checked = false;
    searchRegex.dispatchEvent(new Event('change', { bubbles: true }));
    source.setSelectionRange(0, 0);
    source.scrollTop = 0;
    searchQuery.value = 'ScrollTarget';
    searchQuery.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(25);
    assert(searchStatus.textContent === '1 of 2', 'vertical reveal search setup failed');
    searchNext.click();
    await wait(25);
    const verticalMatch = document.querySelector('.zig-editor-search-match.is-active');
    const verticalSourceRect = source.getBoundingClientRect();
    const verticalMatchRect = verticalMatch.getBoundingClientRect();
    assert(source.scrollTop > 0, 'Next did not scroll down to the distant match');
    assert(
      verticalMatchRect.top >= verticalSourceRect.top &&
        verticalMatchRect.bottom <= verticalSourceRect.top + source.clientHeight,
      'Next left the distant match below the visible source area'
    );

    source.setSelectionRange(0, 0);
    source.scrollLeft = 0;
    searchQuery.value = 'HorizontalTarget';
    searchQuery.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(25);
    assert(searchStatus.textContent === '1 of 2', 'horizontal reveal search setup failed');
    searchNext.click();
    await wait(25);
    const horizontalMatch = document.querySelector('.zig-editor-search-match.is-active');
    const horizontalSourceRect = source.getBoundingClientRect();
    const horizontalMatchRect = horizontalMatch.getBoundingClientRect();
    const gutterRect = lineNumbers.getBoundingClientRect();
    assert(source.scrollLeft > 0, 'Next did not scroll across the long source line');
    assert(
      horizontalMatchRect.left >= gutterRect.right - 1 &&
        horizontalMatchRect.right <= horizontalSourceRect.left + source.clientWidth + 1,
      `Next left the long-line match outside the visible source area ` +
        `(${horizontalMatchRect.left}-${horizontalMatchRect.right}, ` +
        `${gutterRect.right}-${horizontalSourceRect.left + source.clientWidth}, ` +
        `scroll ${source.scrollLeft})`
    );

    searchRegex.checked = true;
    searchRegex.dispatchEvent(new Event('change', { bubbles: true }));
    searchQuery.value = '[';
    searchQuery.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(25);
    assert(searchQuery.getAttribute('aria-invalid') === 'true', 'invalid regex was not reported');

    searchQuery.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    }));
    assert(searchBar.hidden, 'Escape did not close custom search');
    assert(document.activeElement === source, 'closing search did not restore editor focus');

    source.setSelectionRange(0, 0);
    const substituteShortcut = new KeyboardEvent('keydown', {
      key: 'h',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    assert(!window.dispatchEvent(substituteShortcut), 'Ctrl+H did not prevent browser history');
    const replaceQuery = document.querySelector('#editor-replace-query');
    const replaceOne = document.querySelector('#editor-replace-one');
    const replaceAll = document.querySelector('#editor-replace-all');
    assert(!searchBar.hidden, 'substitute shortcut did not open custom search');
    assert(!replaceRow.hidden, 'substitute shortcut did not expand replacement controls');
    assert(replaceToggle.getAttribute('aria-pressed') === 'true', 'substitute toggle is not active');
    assert(document.activeElement === replaceQuery, 'replacement field did not receive focus');

    searchRegex.checked = true;
    searchRegex.dispatchEvent(new Event('change', { bubbles: true }));
    searchQuery.value = '(Scroll)([A-Za-z]+)';
    searchQuery.dispatchEvent(new Event('input', { bubbles: true }));
    replaceQuery.value = '$2$1';
    await wait(25);
    replaceOne.click();
    await wait(25);
    assert(searchStatus.textContent === '1 replaced · 1 of 1', 'Replace status is incorrect');
    assert(
      source.value.includes('ScrollTarget') && source.value.includes('TargetScroll'),
      'Replace did not mutate only the active match'
    );
    replaceAll.click();
    await wait(180);
    assert(searchStatus.textContent === '1 replaced · No results', 'Replace All status is incorrect');
    assert(!source.value.includes('ScrollTarget'), 'Replace All left a matching occurrence');
    assert(
      source.value.match(/TargetScroll/g)?.length === 2,
      'substitution did not expand both numbered-group replacements'
    );
    assert(
      lineNumbers.textContent.split('\n').length === expectedLineCount,
      'substitution changed line-number alignment'
    );
    assert(
      document.querySelector('#zig-editor-state').textContent === 'Unsaved changes',
      'substitution did not mark the document dirty'
    );
    assert(preview.textContent.includes('TargetScroll'), 'substitution did not refresh preview');

    let savePickerCalls = 0;
    let originalSaveOptions = null;
    let writtenSource = null;
    window.showOpenFilePicker = async () => {
      throw new Error('Opening files must not handle Ctrl+S for an original local file.');
    };
    window.showSaveFilePicker = async options => {
      savePickerCalls += 1;
      originalSaveOptions = options;
      const selectedName = savePickerCalls === 1 ? 'different.md' : 'original.md';
      const selectedSource = savePickerCalls === 2 ? '# Changed outside the editor\n' : originalSource;
      return {
        name: selectedName,
        getFile: async () => ({
          name: selectedName,
          text: async () => selectedSource,
        }),
        createWritable: async () => ({
          write: async value => { writtenSource = value; },
          close: async () => {},
          abort: async () => {},
        }),
      };
    };

    source.focus();
    source.dispatchEvent(new KeyboardEvent('keydown', {
      key: 's',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    }));
    await wait(25);
    assert(
      document.querySelector('.zig-md-notification')?.textContent.includes('Save as original.md'),
      'saving with a different filename did not show a useful error'
    );
    source.dispatchEvent(new KeyboardEvent('keydown', {
      key: 's',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    }));
    await wait(25);
    assert(
      document.querySelector('.zig-md-notification')?.textContent.includes('changed after it was opened'),
      'external file changes were not reported before overwrite'
    );
    source.dispatchEvent(new KeyboardEvent('keydown', {
      key: 's',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    }));
    await wait(25);
    assert(savePickerCalls === 3, 'Ctrl+S did not retry through the save picker');
    assert(originalSaveOptions.suggestedName === 'original.md', 'save picker did not suggest the original filename');
    assert(
      originalSaveOptions.id === 'zig-markdown-viewer-original',
      'save picker did not use its remembered original-file directory'
    );
    assert(writtenSource === source.value, 'Ctrl+S did not write the edited source');
    assert(
      document.querySelector('#zig-editor-state').textContent === 'Saved locally',
      'successful original-file save did not clear the dirty state'
    );

    document.title = 'editor-scroll-e2e: pass';
  }

  run().catch(error => {
    console.error(error);
    document.title = `editor-scroll-e2e: fail: ${error.message}`;
  });
})();
