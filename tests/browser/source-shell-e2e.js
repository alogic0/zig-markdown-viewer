(async () => {
  const wait = () => new Promise(resolve => setTimeout(resolve, 25));
  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }
  try {
    for (let attempt = 0; !document.title.startsWith('sample.SH ·') && attempt < 200; attempt++) {
      await wait();
    }
    const content = document.querySelector('#zig-md-document');
    assert(content?.querySelector('code')?.textContent === '#!/bin/sh\nprintf "Shell viewer fixture\\n"\n', 'shell source differs');
    assert(content.querySelector('span'), 'shell syntax was not highlighted');
    assert(document.querySelector('#zig-source-language').textContent === 'bash', 'wrong language');
    assert(document.querySelector('#zig-source-location').textContent === location.hash.slice(1), 'original URL lost');
    let values;
    for (let attempt = 0; attempt < 200; attempt++) {
      values = await chrome.storage.local.get({ recentDocuments: [] });
      if (values.recentDocuments[0]?.url === location.hash.slice(1)) break;
      await wait();
    }
    assert(values.recentDocuments[0]?.url === location.hash.slice(1), 'recent file has viewer URL');
    await Promise.all(Array.from({ length: 10 }, (_, index) => chrome.runtime.sendMessage({
      action: 'recentVisit',
      current: { url: `file:///tmp/concurrent-${index}.md`, title: `Concurrent ${index}`, visitedAt: index },
    })));
    const concurrent = (await chrome.storage.local.get({ recentDocuments: [] })).recentDocuments;
    assert(concurrent.filter(item => item.title.startsWith('Concurrent ')).length === 10,
      'concurrent recent visits overwrote one another');

    for (const setting of ['sourceViewer', 'enabled']) {
      await chrome.storage.local.set({ [setting]: false });
      for (let attempt = 0; attempt < 200; attempt++) {
        if (!(await chrome.declarativeNetRequest.getDynamicRules()).length) break;
        await wait();
      }
      assert(!(await chrome.declarativeNetRequest.getDynamicRules()).length, `${setting} left redirect enabled`);
      assert(document.querySelector('body > pre')?.textContent.includes('Shell viewer fixture'), 'raw source missing');
      await chrome.storage.local.set({ [setting]: true });
      for (let attempt = 0; attempt < 200; attempt++) {
        if ((await chrome.declarativeNetRequest.getDynamicRules()).length &&
            document.querySelector('#zig-md-document span')) break;
        await wait();
      }
      assert((await chrome.declarativeNetRequest.getDynamicRules()).length === 1, 'redirect was not restored');
      assert(document.querySelector('#zig-md-document span'), 'viewer was not restored');
    }
    const popup = document.createElement('iframe');
    popup.src = chrome.runtime.getURL('popup.html');
    document.body.append(popup);
    for (let attempt = 0; attempt < 200; attempt++) {
      if (popup.contentDocument?.querySelectorAll('.recent-item').length) break;
      await wait();
    }
    const popupDocument = popup.contentDocument;
    assert(popupDocument.getElementById('edit-current-file').disabled, 'HTML action enabled for the source viewer');
    assert(popupDocument.querySelectorAll('.recent-item').length >= 10, 'popup did not initialize recent documents');
    const size = popupDocument.getElementById('fontSize');
    size.value = '18';
    size.dispatchEvent(new popup.contentWindow.Event('input', { bubbles: true }));
    for (let attempt = 0; (await chrome.storage.local.get('fontSize')).fontSize !== 18 && attempt < 200; attempt++) await wait();
    assert((await chrome.storage.local.get('fontSize')).fontSize === 18, 'popup setting was not persisted');
    assert(popupDocument.getElementById('fontSize-output').textContent === '18px', 'popup output did not use validated setting');
    const sourceText = document.querySelector('#zig-md-document code');
    const originalSize = parseFloat(getComputedStyle(sourceText).fontSize);
    const increase = document.querySelector('[data-action="font-increase"]');
    const decrease = document.querySelector('[data-action="font-decrease"]');
    assert(increase.getBoundingClientRect().bottom <= decrease.getBoundingClientRect().top, 'source font buttons are not stacked in reading order');
    increase.click();
    for (let attempt = 0; size.value !== '20' && attempt < 200; attempt++) await wait();
    assert(size.value === '20' && popupDocument.getElementById('fontSize-output').textContent === '20px',
      'source toolbar did not update the popup font size');
    assert(parseFloat(getComputedStyle(sourceText).fontSize) > originalSize, 'source text did not grow');
    const search = popupDocument.getElementById('recent-search');
    search.value = 'Concurrent 3';
    search.dispatchEvent(new popup.contentWindow.Event('input', { bubbles: true }));
    for (let attempt = 0; popupDocument.querySelectorAll('.recent-item').length !== 1 && attempt < 200; attempt++) await wait();
    assert(popupDocument.querySelectorAll('.recent-item').length === 1, 'popup filtering failed');
    assert(popupDocument.querySelector('.recent-item strong').textContent === 'Concurrent 3', 'popup selected wrong recent item');
    popupDocument.getElementById('clear-recent').click();
    for (let attempt = 0; !popupDocument.querySelector('#recent-list .empty') && attempt < 200; attempt++) await wait();
    assert(popupDocument.querySelector('#recent-list .empty'), 'popup clear did not update');
    assert((await chrome.storage.local.get('recentDocuments')).recentDocuments.length === 0, 'coordinated recent clear failed');
    popup.remove();

    // Open the real local HTML tab, then exercise the popup against its active URL.
    const htmlUrl = new URL('sample.html', location.hash.slice(1)).href;
    const htmlTab = await chrome.tabs.create({ url: htmlUrl, active: true });
    const htmlPopup = document.createElement('iframe');
    htmlPopup.src = chrome.runtime.getURL('popup.html');
    document.body.append(htmlPopup);
    for (let attempt = 0; htmlPopup.contentDocument?.getElementById('edit-current-file')?.disabled !== false && attempt < 200; attempt++) await wait();
    const editButton = htmlPopup.contentDocument.getElementById('edit-current-file');
    assert(!editButton.disabled, 'popup did not enable HTML editing for the local file');
    const priorTabs = new Set((await chrome.tabs.query({})).map(tab => tab.id));
    editButton.click();
    let editorTab;
    for (let attempt = 0; !editorTab && attempt < 200; attempt++) {
      editorTab = (await chrome.tabs.query({})).find(tab => !priorTabs.has(tab.id));
      await wait();
    }
    assert(editorTab, 'popup did not open an editor tab');
    // Chrome does not expose extension-page tab URLs through the file/http host
    // permissions. Routing parameters are covered by the worker adapter test.
    const editorUrl = new URL(chrome.runtime.getURL('editor.html'));
    editorUrl.searchParams.set('url', htmlUrl);
    editorUrl.searchParams.set('returnTab', String(htmlTab.id));
    htmlPopup.remove();
    // A same-origin editor frame gives the harness access to the actual UI. Its
    // nested HTML preview must remain opaque, including to the editor itself.
    const editor = document.createElement('iframe');
    editor.src = editorUrl.href;
    document.body.append(editor);
    for (let attempt = 0; !editor.contentDocument?.querySelector('#zig-editor-source')?.value && attempt < 200; attempt++) await wait();
    const ed = editor.contentDocument;
    const source = ed.querySelector('#zig-editor-source');
    assert(source.value.includes('<title>Browser HTML Fixture</title>'), 'editor did not fetch original HTML source');
    assert(ed.querySelector('#source-heading').textContent === 'HTML', 'editor remained in Markdown mode');
    const lineButton = ed.querySelector('#go-to-line');
    assert(lineButton.checkVisibility() && !lineButton.disabled, 'HTML editor is missing Go to line');
    lineButton.click();
    ed.querySelector('#line-number').value = '2';
    ed.querySelector('#line-dialog button[type=submit]').click();
    assert(ed.activeElement === source && source.selectionStart === source.value.indexOf('\n') + 1,
      'Go to line did not focus the requested HTML source line');
    assert(ed.querySelector('#find-heading').hidden && source.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'H', altKey: true, shiftKey: true, bubbles: true, cancelable: true,
    })), 'HTML editor consumed the Markdown heading shortcut');
    assert(ed.querySelector('.language-html')?.textContent === source.value, 'HTML highlighting changed source');
    assert(ed.querySelector('#save-file').hidden, 'initial HTML Save button should be hidden');
    let htmlPreview = ed.querySelector('#zig-html-preview');
    const scriptToggle = ed.querySelector('#toggle-preview-js');
    assert(!scriptToggle.hidden && scriptToggle.getAttribute('aria-pressed') === 'false', 'HTML preview scripts did not default off');
    assert(!htmlPreview.hidden && htmlPreview.getAttribute('sandbox') === '', 'HTML preview is not sandboxed');
    assert(htmlPreview.contentDocument === null, 'HTML preview shares the extension origin');
    assert(htmlPreview.srcdoc.includes('<title>Browser HTML Fixture</title>'), 'preview lost HTML document metadata');
    assert(ed.querySelector('#zig-md-document').hidden, 'Markdown preview is visible for HTML');

    source.value += '\n<style>h1 { color: red; }</style><script>const greeting = "hello"; // JS comment\nparent.htmlPreviewEscaped = true;</script>\n';
    source.dispatchEvent(new editor.contentWindow.Event('input', { bubbles: true }));
    const highlighted = ed.querySelector('#zig-editor-highlight');
    assert(highlighted.querySelector('code')?.textContent === source.value, 'embedded JS highlighting changed source');
    for (const [scope, text] of [['keyword', 'const'], ['string', '"hello"'], ['comment', '// JS comment']]) {
      assert([...highlighted.querySelectorAll(`.syntax-${scope}`)].some(token => token.textContent === text), `embedded JavaScript ${scope} missing`);
    }
    for (let attempt = 0; !ed.querySelector('#zig-html-preview').srcdoc.includes('htmlPreviewEscaped') && attempt < 200; attempt++) await wait();
    htmlPreview = ed.querySelector('#zig-html-preview');
    assert(htmlPreview.srcdoc.includes('h1 { color: red; }'), 'live HTML preview lost styles');
    assert(!editor.contentWindow.htmlPreviewEscaped, 'preview script escaped its sandbox');
    const reports = [];
    const ticks = [];
    editor.contentWindow.addEventListener('message', event => {
      if (event.data?.kind === 'preview-execution-test') reports.push(event.data);
      if (event.data?.kind === 'preview-timer-test') ticks.push(event.data);
    });
    source.value += '<script>\n' +
      'let parentBlocked = false; try { parent.document.body; } catch { parentBlocked = true; }\n' +
      'document.body.dataset.executed = "yes";\n' +
      'parent.postMessage({kind:"preview-execution-test", parentBlocked, api:!!globalThis.chrome?.runtime?.id, dom:document.body.dataset.executed}, "*");\n' +
      'setInterval(() => parent.postMessage({kind:"preview-timer-test"}, "*"), 20);\n' +
      '</script>';
    source.dispatchEvent(new editor.contentWindow.Event('input', { bubbles: true }));
    for (let attempt = 0; !ed.querySelector('#zig-html-preview').srcdoc.includes('preview-execution-test') && attempt < 200; attempt++) await wait();
    assert(reports.length === 0, 'preview JavaScript executed before enabling it');
    const sourceBeforeToggle = source.value;
    scriptToggle.click();
    for (let attempt = 0; reports.length === 0 && attempt < 200; attempt++) await wait();
    assert(reports.length > 0, 'enabling preview JavaScript did not execute inline scripts');
    assert(reports[0].parentBlocked && !reports[0].api && reports[0].dom === 'yes', 'enabled scripts escaped isolation or could not update their own DOM');
    assert(source.value === sourceBeforeToggle && scriptToggle.getAttribute('aria-pressed') === 'true', 'toggle changed source or did not show enabled state');
    htmlPreview = ed.querySelector('#zig-html-preview');
    assert(htmlPreview.contentDocument === null && htmlPreview.getAttribute('sandbox') === 'allow-scripts', 'enabled preview lost its opaque sandbox');
    for (let attempt = 0; ticks.length < 2 && attempt < 200; attempt++) await wait();
    assert(ticks.length >= 2, 'preview timer did not run');
    scriptToggle.click();
    await wait();
    const stoppedAt = ticks.length;
    for (let attempt = 0; attempt < 8; attempt++) await wait();
    assert(ticks.length === stoppedAt && scriptToggle.getAttribute('aria-pressed') === 'false', 'disabling preview JavaScript left its timer running');
    assert(ed.querySelector('#zig-html-preview').getAttribute('sandbox') === '', 'disabled preview retained script permission');
    let saved;
    editor.contentWindow.showSaveFilePicker = async options => {
      assert(options.suggestedName === 'sample.html', 'Save as lost the HTML filename');
      assert(options.types[0].accept['text/html'].includes('.htm'), 'HTML picker types missing');
      return { name: 'sample.html', createWritable: async () => ({ write: async text => { saved = text; }, close: async () => {} }) };
    };
    ed.querySelector('#save-file-as').click();
    for (let attempt = 0; ed.querySelector('#save-file').hidden && attempt < 200; attempt++) await wait();
    assert(saved === source.value, 'HTML Save as changed raw source');
    assert(!ed.querySelector('#save-file').hidden, 'HTML Save did not appear after acquiring a handle');
    scriptToggle.click();
    editor.contentWindow.showOpenFilePicker = async () => [{ getFile: async () => ({ name: 'another.html', text: async () => '<h1>Another HTML file</h1>' }) }];
    ed.querySelector('#open-file').click();
    for (let attempt = 0; ed.querySelector('#zig-editor-name').textContent !== 'another.html' && attempt < 200; attempt++) await wait();
    assert(ed.querySelector('#zig-editor-name').textContent === 'another.html', 'second HTML file did not open');
    assert(!scriptToggle.hidden && scriptToggle.getAttribute('aria-pressed') === 'false', 'script permission carried over to another HTML file');
    assert(ed.querySelector('#zig-html-preview').getAttribute('sandbox') === '', 'another HTML file retained script permission');
    editor.contentWindow.showOpenFilePicker = async () => [{ getFile: async () => ({ name: 'notes.md', text: async () => '# Markdown again\n' }) }];
    ed.querySelector('#open-file').click();
    for (let attempt = 0; ed.querySelector('#source-heading').textContent !== 'Markdown' && attempt < 200; attempt++) await wait();
    htmlPreview = ed.querySelector('#zig-html-preview');
    assert(htmlPreview.hidden && !htmlPreview.hasAttribute('srcdoc') && !htmlPreview.hasAttribute('src'), 'opening Markdown left HTML preview active');
    assert(scriptToggle.hidden && scriptToggle.getAttribute('aria-pressed') === 'false', 'opening another document retained preview script permission');
    assert(ed.querySelector('#zig-md-document h1')?.textContent.includes('Markdown again'), 'Markdown mode did not recover');
    editor.remove();
    await chrome.tabs.remove([editorTab.id, htmlTab.id]);
    // Simulate a profile upgraded from the old all-source redirect ruleset.
    await chrome.declarativeNetRequest.updateDynamicRules({ addRules: [{
      id: 1008, priority: 1,
      action: { type: 'redirect', redirect: { regexSubstitution: chrome.runtime.getURL('source.html') + '#\\0' } },
      condition: { regexFilter: '^file://[^?#]*\\.(?:html|htm)(?:\\?[^#]*)?$', isUrlFilterCaseSensitive: false, resourceTypes: ['main_frame'] },
    }] });
    const previousBoot = (await chrome.runtime.sendMessage({ action: 'testWorkerBoot' })).boot;
    document.title = 'Shell worker restart READY';
    let newBoot = previousBoot;
    for (let attempt = 0; newBoot === previousBoot && attempt < 200; attempt++) {
      await wait();
      try { newBoot = (await chrome.runtime.sendMessage({ action: 'testWorkerBoot' }))?.boot || previousBoot; }
      catch { /* Chrome is stopping and restarting the worker. */ }
    }
    assert(newBoot !== previousBoot, 'service worker did not restart');
    for (let attempt = 0; (await chrome.declarativeNetRequest.getDynamicRules()).some(rule => rule.id === 1008) && attempt < 200; attempt++) await wait();
    const remainingRules = await chrome.declarativeNetRequest.getDynamicRules();
    assert(remainingRules.length === 1 && remainingRules[0].id === 1001, 'worker restart retained legacy HTML redirects');
    const normalHtmlTab = await chrome.tabs.create({ url: htmlUrl });
    let normalHtml;
    for (let attempt = 0; attempt < 200; attempt++) {
      normalHtml = await chrome.tabs.get(normalHtmlTab.id);
      if (normalHtml.status === 'complete') break;
      await wait();
    }
    assert(normalHtml.url === htmlUrl && normalHtml.title === 'Browser HTML Fixture', 'HTML navigation was intercepted after legacy rule cleanup');
    await chrome.tabs.remove(normalHtmlTab.id);
    assert((await chrome.runtime.sendMessage({ action: 'testHtmlMenu' }))?.ok, 'HTML context menu was not registered or did not survive restart');
    const visited = await chrome.runtime.sendMessage({ action: 'recentVisit', current: { url: 'file:///tmp/restarted.md', title: 'After restart', visitedAt: Date.now() } });
    assert(visited?.ok, 'restarted worker did not handle application effect');
    assert((await chrome.storage.local.get('recentDocuments')).recentDocuments[0].title === 'After restart', 'restarted worker lost storage coordination');
    document.title = 'Shell viewer E2E PASS';
  } catch (error) {
    document.title = `Shell viewer E2E FAIL: ${error.message}`;
    console.error(error);
  }
})();
