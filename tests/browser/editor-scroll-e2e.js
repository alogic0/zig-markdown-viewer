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
    const saveButton = document.querySelector('#save-file');
    const saveAsButton = document.querySelector('#save-file-as');
    assert(saveButton.hidden && getComputedStyle(saveButton).display === 'none', 'Save was visible before obtaining a writable handle');
    assert(!saveAsButton.hidden && saveAsButton.textContent === 'Save as', 'initial Save as control is missing');
    const fileUrl = new URL(new URL(location.href).searchParams.get('url'));
    const directory = decodeURIComponent(fileUrl.pathname.slice(0, fileUrl.pathname.lastIndexOf('/')) || '/');
    const directoryLabel = document.querySelector('#zig-editor-directory');
    assert(directoryLabel.textContent === directory, 'toolbar did not show the document directory');
    assert(document.querySelector('#zig-editor-state').textContent === 'Saved', 'initial document status was not Saved');
    assert(document.querySelector('#zig-editor-state').parentElement === document.querySelector('#zig-editor-name').parentElement, 'save status is not beside the filename');

    source.value = '😀 first\n字\n\n';
    source.dispatchEvent(new Event('input', { bubbles: true }));
    source.focus();
    source.setSelectionRange(2, 2);
    const lineButton = document.querySelector('#go-to-line');
    const lineDialog = document.querySelector('#line-dialog');
    const lineInput = lineDialog.querySelector('input');
    const go = lineDialog.querySelector('button[type=submit]');
    const lineShortcut = { key: 'g', ctrlKey: true, bubbles: true, cancelable: true };
    assert(!source.dispatchEvent(new KeyboardEvent('keydown', lineShortcut)), 'source did not consume Ctrl+G');
    assert(lineDialog.open && document.activeElement === lineInput && lineInput.value === '1',
      'Go to line did not start at the current logical line');
    for (const invalid of ['', '0', '-1', '1.5', '2e0', 'abc', '5']) {
      lineInput.value = invalid;
      go.click();
      assert(lineDialog.open && lineInput.getAttribute('aria-invalid') === 'true' && source.selectionStart === 2,
        'Go to line accepted invalid input: ' + invalid);
    }
    lineInput.value = '4';
    go.click();
    assert(!lineDialog.open && document.activeElement === source && source.selectionStart === source.value.length &&
      source.selectionEnd === source.value.length, 'Go to line missed the empty final line');
    assert(!source.dispatchEvent(new KeyboardEvent('keydown', { ...lineShortcut, ctrlKey: false, metaKey: true })),
      'source did not consume Command+G');
    assert(lineInput.value === '4', 'Go to line lost the current line');
    lineInput.value = '1';
    go.click();
    assert(source.selectionStart === 0 && document.activeElement === source, 'Go to line missed line one');
    lineButton.focus();
    lineButton.click();
    document.querySelector('#cancel-line').click();
    assert(!lineDialog.open && document.activeElement === lineButton && source.selectionStart === 0,
      'cancelling Go to line lost focus or moved the caret');

    const nested = 'stateDiagram-v2\nstate Group {\n  A --> B\n}';
    source.value = '~~~mermaid\nstateDiagram-v2\n[*] --> Live\nLive --> [*]\n~~~\n\n~~~mermaid\n' + nested + '\n~~~';
    source.dispatchEvent(new Event('input', { bubbles: true }));
    for (let attempt = 0; !preview.querySelector('.zig-diagram-state-end-dot') && attempt < 100; attempt += 1) {
      await wait(25);
    }
    assert(preview.querySelector('svg[aria-label="State diagram"] .zig-diagram-state-start'), 'edited state diagram lost its initial state');
    assert(preview.querySelector('pre[data-language="mermaid"] code')?.textContent.trim() === nested, 'nested state fallback changed source');

    source.value = '~~~mermaid\nerDiagram\nCUSTOMER ||--o{ ORDER : places\n~~~';
    source.dispatchEvent(new Event('input', { bubbles: true }));
    for (let attempt = 0; !preview.querySelector('.zig-diagram-er-many') && attempt < 100; attempt += 1) {
      await wait(25);
    }
    const er = preview.querySelector('svg[aria-label="Entity relationship diagram"]');
    assert(er?.querySelector('.zig-diagram-er-zero') && er.querySelector('.zig-diagram-edge-label')?.textContent === 'places',
      'edited entity relationship lost the optional endpoint or label');

    source.value = '# Heading\n\n- **bold** and *emphasis* with `code` and [a link](https://example.test).\n';
    source.dispatchEvent(new Event('input', { bubbles: true }));
    const highlightedSource = sourceHighlight.querySelector('code');
    assert(highlightedSource?.textContent === source.value,
      'Markdown highlighting changed the editable source text');
    for (const [scope, text] of [
      ['heading', '# Heading'], ['list', '-'], ['strong', '**bold**'],
      ['emphasis', '*emphasis*'], ['code', '`code`'],
      ['link', '[a link](https://example.test)'],
    ]) {
      const token = sourceHighlight.querySelector(`.syntax-markup-${scope}`);
      assert(token?.textContent === text, `Markdown ${scope} was not highlighted`);
      assert(getComputedStyle(token).color !== getComputedStyle(sourceHighlight).color,
        `Markdown ${scope} has no visible syntax color`);
    }

    source.value = '# HTML inserts\n\nПривет <span class="note">世界</span>.\n\n' +
      '<div id="box">\n<!-- comment -->\n<img src="x.png">\n</div>\n\n' +
      '<script>window.htmlInsertExecuted = true;</script>\n';
    source.dispatchEvent(new Event('input', { bubbles: true }));
    assert(sourceHighlight.querySelector('code')?.textContent === source.value,
      'HTML highlighting changed or removed source text');
    for (const [scope, text] of [
      ['tag', 'span'], ['attribute', 'class'], ['string', '"note"'],
      ['tag', 'div'], ['tag', 'img'], ['comment', '<!-- comment -->'],
    ]) {
      const token = [...sourceHighlight.querySelectorAll(`.syntax-${scope}`)]
        .find(element => element.textContent === text);
      assert(token, `embedded HTML ${scope} was not highlighted: ${text}`);
      assert(getComputedStyle(token).color !== getComputedStyle(sourceHighlight).color,
        `embedded HTML ${scope} has no visible syntax color`);
    }
    assert(!sourceHighlight.querySelector('img, script, .note, #box') && !window.htmlInsertExecuted,
      'HTML inserts became active markup inside the source editor');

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

    const beforeJump = source.value;
    source.value = '😀\n\n# Same\n\n~~~md\n# Not a heading\n~~~\n\n###### Same';
    source.dispatchEvent(new Event('input', { bubbles: true }));
    source.focus();
    const shortcut = { key: 'H', altKey: true, shiftKey: true, bubbles: true, cancelable: true };
    assert(source.dispatchEvent(new KeyboardEvent('keydown', { ...shortcut, isComposing: true })),
      'heading shortcut consumed a composition key');
    assert(!source.dispatchEvent(new KeyboardEvent('keydown', shortcut)), 'editor did not consume its heading shortcut');
    const picker = document.querySelector('dialog.zig-md-heading-picker[open]');
    assert(picker, 'heading picker did not open with hidden preview');
    const choices = picker.querySelectorAll('[role=option]');
    assert(choices.length === 2 && [...choices].every(choice => choice.textContent.includes('Same')),
      'picker did not reflect the unsaved parsed headings');
    choices[1].click();
    const secondOffset = source.value.indexOf('###### Same');
    assert(document.activeElement === source && source.selectionStart === secondOffset &&
      source.selectionEnd === secondOffset, 'editor did not focus the selected duplicate heading');
    const headingButton = document.querySelector('#find-heading');
    headingButton.focus();
    headingButton.click();
    const reopened = document.querySelector('dialog.zig-md-heading-picker[open]');
    reopened.dispatchEvent(new Event('cancel', { cancelable: true }));
    assert(!reopened.open && document.activeElement === headingButton, 'cancelling heading search lost toolbar focus');
    source.value = beforeJump;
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

    // Focus restoration must repair stale display-layer offsets while keeping
    // the textarea's selection and scroll position authoritative.
    const focusOffset = source.value.indexOf('Paragraph 30') + 5;
    source.setSelectionRange(focusOffset, focusOffset);
    document.querySelector('#toggle-theme').focus();
    const focusScrollTop = source.scrollTop;
    const focusScrollLeft = source.scrollLeft;
    sourceHighlight.scrollTop = focusScrollTop - sourceLineHeight;
    lineNumbers.scrollTop = focusScrollTop - sourceLineHeight;
    source.focus({ preventScroll: true });
    await wait(50);
    assert(source.selectionStart === focusOffset && source.selectionEnd === focusOffset,
      'restoring focus moved the edited character selection');
    assert(source.scrollTop === focusScrollTop && source.scrollLeft === focusScrollLeft,
      'restoring focus moved the source viewport');
    assert(Math.abs(sourceHighlight.scrollTop - source.scrollTop) <= 1,
      'restoring focus left the caret above the highlighted source');
    assert(Math.abs(lineNumbers.scrollTop - source.scrollTop) <= 1,
      'restoring focus left the line numbers misaligned');

    // Returning from another window can retain textarea focus, so no element
    // focus event fires. Also cover a late native update before the next frame.
    window.dispatchEvent(new Event('focus'));
    sourceHighlight.scrollTop -= sourceLineHeight;
    lineNumbers.scrollTop -= sourceLineHeight;
    await wait(50);
    assert(Math.abs(sourceHighlight.scrollTop - source.scrollTop) <= 1,
      'window focus did not align the caret after a deferred scroll update');
    assert(Math.abs(lineNumbers.scrollTop - source.scrollTop) <= 1,
      'window focus did not restore the line numbers');

    const edgeSelectionStart = source.value.indexOf('Paragraph 99');
    source.setSelectionRange(edgeSelectionStart, edgeSelectionStart + 'Paragraph 99'.length);
    source.scrollTop = source.scrollHeight;
    await wait(50);
    assert(sourceHighlight.clientHeight === source.clientHeight,
      `highlight viewport includes the horizontal scrollbar (${sourceHighlight.clientHeight}/${source.clientHeight})`);
    assert(sourceHighlight.clientWidth === source.clientWidth,
      `highlight viewport includes the vertical scrollbar (${sourceHighlight.clientWidth}/${source.clientWidth})`);
    assert(Math.abs(sourceHighlight.scrollTop - source.scrollTop) <= 1,
      `selection moved above highlighted text at the source bottom (${sourceHighlight.scrollTop}/${source.scrollTop})`);
    // Keep attempting to scroll after reaching the edge. The mirrored layer
    // must have enough scroll range to follow the native selection and caret.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      source.scrollBy(0, sourceLineHeight);
      await wait(25);
      assert(Math.abs(sourceHighlight.scrollTop - source.scrollTop) <= 1,
        'scrolling past the bottom separated the selection from highlighted text');
      assert(source.selectionStart === edgeSelectionStart &&
        source.selectionEnd === edgeSelectionStart + 'Paragraph 99'.length,
      'scrolling past the bottom changed the selected source region');
    }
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
    for (const [target, expected] of [[searchQuery, '2 of 2'], [source, '1 of 2']]) {
      target.focus();
      assert(!target.dispatchEvent(new KeyboardEvent('keydown', lineShortcut)), 'Find did not consume Ctrl+G');
      assert(!lineDialog.open && searchStatus.textContent === expected, 'Ctrl+G did not advance the open search');
    }
    searchQuery.focus();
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
      document.querySelector('#zig-editor-state').textContent === 'Unsaved',
      'substitution did not mark the document dirty'
    );
    assert(preview.textContent.includes('TargetScroll'), 'substitution did not refresh preview');

    // A burst of ordinary input restores the previous text and caret in one step.
    source.focus();
    const groupBase = source.value;
    source.setSelectionRange(groupBase.length, groupBase.length);
    for (const data of ['a', 'é', '🌱']) {
      source.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data, bubbles: true }));
      source.setRangeText(data, source.selectionStart, source.selectionEnd, 'end');
      source.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data, bubbles: true }));
    }
    source.dispatchEvent(new InputEvent('beforeinput', { inputType: 'historyUndo', bubbles: true, cancelable: true }));
    assert(source.value === groupBase && source.selectionStart === groupBase.length, 'typing burst split into separate undo steps');

    // Committed native input and replacements share the Zig undo history.
    const beforeTyping = source.value;
    source.focus();
    source.setSelectionRange(source.value.length, source.value.length);
    source.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: 'typed', bubbles: true }));
    source.setRangeText('typed', source.selectionStart, source.selectionEnd, 'end');
    source.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'typed', bubbles: true }));
    source.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
    assert(source.value === beforeTyping, 'Undo did not restore native text input');
    source.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    assert(source.value === `${beforeTyping}typed`, 'Redo did not restore native text input');
    source.dispatchEvent(new InputEvent('beforeinput', { inputType: 'historyUndo', bubbles: true, cancelable: true }));
    assert(source.value === beforeTyping, 'native Undo action bypassed Zig history');

    source.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    source.setRangeText('に', source.selectionStart, source.selectionEnd, 'end');
    source.dispatchEvent(new InputEvent('input', { inputType: 'insertCompositionText', isComposing: true, bubbles: true }));
    source.setRangeText('本', source.selectionStart, source.selectionEnd, 'end');
    source.dispatchEvent(new InputEvent('input', { inputType: 'insertCompositionText', isComposing: true, bubbles: true }));
    source.dispatchEvent(new CompositionEvent('compositionend', { data: 'に本', bubbles: true }));
    assert(source.value === `${beforeTyping}に本`, 'composition did not commit its final text');
    source.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
    assert(source.value === beforeTyping, 'composition became multiple undo transactions');

    let savePickerCalls = 0;
    let originalSaveOptions = null;
    let writtenSource = null;
    let closeGate = null;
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
          close: async () => { if (closeGate) await closeGate; },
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
    assert(!saveButton.hidden && getComputedStyle(saveButton).display !== 'none', 'Save did not appear after obtaining a writable handle');
    assert(originalSaveOptions.suggestedName === 'original.md', 'save picker did not suggest the original filename');
    assert(
      originalSaveOptions.id === 'zig-markdown-viewer-original',
      'save picker did not use its remembered original-file directory'
    );
    assert(writtenSource === source.value, 'Ctrl+S did not write the edited source');
    assert(
      document.querySelector('#zig-editor-state').textContent === 'Saved',
      'successful original-file save did not clear the dirty state'
    );

    source.value += '\nSnapshot saved while typing';
    assert(directoryLabel.textContent === directory && directoryLabel.title === directory, 'saving replaced the directory path');
    source.dispatchEvent(new Event('input', { bubbles: true }));
    const savingSnapshot = source.value;
    let finishSave;
    closeGate = new Promise(resolve => { finishSave = resolve; });
    source.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }));
    await wait(25);
    source.value += ' - later unsaved input';
    source.dispatchEvent(new Event('input', { bubbles: true }));
    finishSave();
    await wait(25);
    assert(writtenSource === savingSnapshot, 'save did not write its captured document revision');
    assert(document.querySelector('#zig-editor-state').textContent === 'Unsaved',
      'late save completion marked newer typing saved');
    assert(directoryLabel.textContent === directory, 'editing replaced the directory path');

    document.title = 'editor-scroll-e2e: pass';
  }

  run().catch(error => {
    console.error(error);
    document.title = `editor-scroll-e2e: fail: ${error.message}`;
  });
})();
