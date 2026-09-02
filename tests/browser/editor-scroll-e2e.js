(() => {
  'use strict';

  const source = document.querySelector('#zig-editor-source');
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
    assert(Math.abs(progress(preview) - 0.5) < 0.01, 'source-to-preview middle sync failed');

    preview.scrollTop = scrollRange(preview) / 4;
    await wait(50);
    assert(Math.abs(progress(source) - 0.25) < 0.01, 'preview-to-source middle sync failed');

    source.scrollTop = source.scrollHeight;
    await wait(50);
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

    document.title = 'editor-scroll-e2e: pass';
  }

  run().catch(error => {
    console.error(error);
    document.title = `editor-scroll-e2e: fail: ${error.message}`;
  });
})();
