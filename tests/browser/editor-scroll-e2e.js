(() => {
  'use strict';

  const source = document.querySelector('#zig-editor-source');
  const lineNumbers = document.querySelector('#zig-editor-line-numbers');
  const preview = document.querySelector('#zig-md-document');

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

    source.value = Array.from({ length: 100 }, (_, index) =>
      `## Heading ${index + 1}\n\nParagraph ${index + 1} with enough text to render.\n`
    ).join('\n');
    source.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(300);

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
    assert(!searchBar.hidden, 'custom search bar did not open');
    assert(document.activeElement === searchQuery, 'search query did not receive focus');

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

    document.title = 'editor-scroll-e2e: pass';
  }

  run().catch(error => {
    console.error(error);
    document.title = `editor-scroll-e2e: fail: ${error.message}`;
  });
})();
