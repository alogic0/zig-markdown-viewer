(() => {
  'use strict';

  // The navigation already belongs to the site's HTML renderer.
  const sample = location.href.split('#')[0] === chrome.runtime.getURL('sample.html');
  const documentUrl = sample ? chrome.runtime.getURL('moving-average.md') : location.href;
  if (!sample && (document.contentType === 'text/html' || document.contentType === 'application/xhtml+xml')) return;

  // A popup action can coincide with automatic injection on a newly allowed site.
  if (globalThis.zigMarkdownStarted) return;
  globalThis.zigMarkdownStarted = true;

  let app;
  let headingPicker;
  const allHeadingLevels = 'h1,h2,h3,h4,h5,h6';
  let DEFAULTS = {};
  const mobileToc = window.matchMedia('(max-width: 680px)');

  const state = {
    source: '',
    settings: { ...DEFAULTS },
    renderer: null,
    refreshTimer: null,
    rawMode: false,
    tocEntries: [],
    activeHeadingId: null,
    scrollFrame: null,
    tocOpen: true,
    documentTitle: document.title,
    exportStylesPromise: null,
    mathExportStylesPromise: null,
  };

  function transition(event, value = null) {
    const view = app.transition(event, value);
    state.settings = view.settings;
    state.refreshMilliseconds = view.refreshMilliseconds;
    state.tocOpen = view.tocOpen;
    state.rawMode = view.rawMode;
    return view;
  }

  const { storageGet, storageSet, notify } = globalThis.ZigBrowser;

  function fileName(url) { return app.ui('file', { ...globalThis.ZigBrowser.url(url), fallback: 'Markdown document' }).sourceName; }

  function extractSource() {
    return document.querySelector('body > pre')?.textContent ?? document.body?.textContent ?? '';
  }

  function documentKind(url, contentType, source = '') {
    return app.ui('markdownDocument', {
      pathname: globalThis.ZigBrowser.url(url).pathname, contentType, sourceStart: source.slice(0, 1024),
    });
  }

  function fetchedKind(response) {
    // Local file reads can omit the MIME header. Chromium already classified the navigation.
    const contentType = response.contentType || (location.protocol === 'file:' ? document.contentType : '');
    return documentKind(response.url || location.href, contentType, response.source);
  }

  function fetchSource() {
    return globalThis.ZigBrowser.send({ action: 'fetchMarkdown', url: window.location.href });
  }

  function setFavicon() {
    let favicon = document.querySelector('link[data-zig-md-favicon]');
    if (!favicon) {
      favicon = document.createElement('link');
      favicon.rel = 'icon';
      favicon.type = 'image/svg+xml';
      favicon.dataset.zigMdFavicon = '';
      document.head.append(favicon);
    }
    favicon.href = chrome.runtime.getURL('icons/favicon.svg');
  }

  function sanitize(html) {
    return globalThis.ZigMarkdownSanitizer.sanitize(html, window.location.href);
  }

  function buildShell() {
    for (const path of ['css/content.css', 'css/math.css']) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = chrome.runtime.getURL(path);
      link.dataset.zigMdStyle = '';
      document.head.append(link);
    }
    document.documentElement.dataset.zigMarkdownTheme = state.settings.theme;
    setFavicon();
    document.body.replaceChildren();
    document.body.className = 'zig-md-page';

    const shell = document.createElement('div');
    shell.id = 'zig-md-shell';
    shell.innerHTML = `
      <aside id="zig-md-toc" aria-label="Table of contents">
        <div class="zig-md-toc-heading">On this page</div>
        <nav></nav>
      </aside>
      <div id="zig-md-main">
        <header id="zig-md-toolbar" aria-label="Document tools">
          <div class="zig-md-actions">
            <button type="button" data-action="toc" title="Toggle table of contents" aria-label="Toggle table of contents">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
            </button>
            <button type="button" data-action="recent" title="Open recent document (Alt+Shift+R)" aria-label="Open recent document" aria-keyshortcuts="Alt+Shift+R">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11a9 9 0 1 1 2.4 7M3 5v6h6M12 7v5l3 2"/></svg>
            </button>
            <button type="button" data-action="headings" title="Go to heading (Alt+Shift+H)" aria-label="Go to heading" aria-keyshortcuts="Alt+Shift+H">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5M7 9h6M7 12h4"/></svg>
            </button>
            <button type="button" data-action="raw" title="Toggle rendered and raw Markdown" aria-label="Toggle rendered and raw Markdown">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18-6-6 6-6M15 6l6 6-6 6"/></svg>
            </button>
            <button type="button" data-action="edit" title="Edit Markdown" aria-label="Edit Markdown">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13 7 4 4"/></svg>
            </button>
            <button type="button" data-action="theme" title="Cycle color theme" aria-label="Cycle color theme">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9Z"/></svg>
            </button>
            <button type="button" popovertarget="zig-md-downloads" title="Download or print" aria-label="Download or print">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3v11m-5-5 5 5 5-5M3 18h12m1-7 3 3 3-3"/></svg>
            </button>
          </div>
          <div id="zig-md-downloads" popover role="group" aria-label="Download or print">
            <button type="button" data-action="download" autofocus>Standalone HTML (.html)</button>
            <button type="button" data-action="download-text">Plain text (.txt)</button>
            <button type="button" data-action="download-docx">Word document (.docx)</button>
            <button type="button" data-action="print">Print…</button>
          </div>
        </header>
        <main id="zig-md-document" tabindex="-1"></main>
        <button id="zig-md-scroll-top" type="button" aria-label="Scroll to top">↑</button>
      </div>`;
    document.body.append(shell);
    globalThis.ZigBrowser.installFontSizeControls(shell, app, transition);

    headingPicker = globalThis.ZigHeadingPicker.create({
      getHeadings() {
        const content = state.rawMode ? sanitize(state.renderer.render(state.source)) : shell.querySelector('#zig-md-document');
        return headingSnapshot(content, allHeadingLevels).map((heading, ordinal) => ({ ...heading, ordinal }));
      },
      onChoose(heading) {
        if (state.rawMode) {
          transition('raw');
          renderCurrent();
        }
        const target = shell.querySelector('#zig-md-document').querySelectorAll(allHeadingLevels)[heading.ordinal];
        if (!target) return;
        closeMobileToc();
        if (target.id && document.getElementById(target.id) === target) location.hash = encodeURIComponent(target.id);
        if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'start' });
      },
    });
    shell.querySelector('[data-action="recent"]').addEventListener('click', globalThis.ZigBrowser.openRecent);
    shell.querySelector('[data-action="headings"]').addEventListener('click', () => headingPicker.open());
    document.addEventListener('keydown', handleNavigationShortcut);
    shell.querySelector('[data-action="toc"]').addEventListener('click', () => {
      transition('toc');
      applySettings();
      storageSet({ tocVisible: state.settings.tocVisible });
    });
    shell.querySelector('[data-action="raw"]').addEventListener('click', () => {
      transition('raw');
      renderCurrent();
    });
    shell.querySelector('[data-action="edit"]').addEventListener('click', openEditor);
    shell.querySelector('[data-action="theme"]').addEventListener('click', cycleTheme);
    shell.querySelector('[data-action="print"]').addEventListener('click', () => window.print());
    const downloads = shell.querySelector('#zig-md-downloads');
    downloads.addEventListener('click', event => {
      if (event.target.closest('button')) downloads.hidePopover();
    }, true);
    downloads.addEventListener('keydown', event => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      const choices = [...downloads.querySelectorAll('button:enabled')];
      const next = choices.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1);
      choices[(next + choices.length) % choices.length].focus();
    });
    downloads.addEventListener('focusout', event => {
      if (event.relatedTarget && event.relatedTarget.popoverTargetElement !== downloads &&
          !downloads.contains(event.relatedTarget)) downloads.hidePopover();
    });
    shell.querySelector('[data-action="download"]').addEventListener('click', event => {
      downloadStandalone(event.currentTarget);
    });
    shell.querySelector('[data-action="download-text"]').addEventListener('click', () => {
      try {
        const document = sanitize(state.renderer.textExportHtml(state.source));
        const name = globalThis.ZigMarkdownStandalone.downloadName(documentUrl, 'txt');
        globalThis.ZigBrowser.download(globalThis.ZigMarkdownStandalone.plainText(document), 'text/plain;charset=utf-8', name);
        notify(`Downloaded ${name}`);
      } catch (error) {
        console.error('Unable to export plain text:', error);
        notify('Unable to download plain text', true);
      }
    });
    shell.querySelector('[data-action="download-docx"]').addEventListener('click', () => {
      try {
        const fragment = sanitize(state.renderer.textExportHtml(state.source));
        const bytes = app.docx(globalThis.ZigMarkdownDocx.parts(fragment, location.href));
        const name = globalThis.ZigMarkdownStandalone.downloadName(documentUrl, 'docx');
        globalThis.ZigBrowser.download(bytes, globalThis.ZigMarkdownDocx.mime, name);
        notify(`Downloaded ${name}`);
      } catch (error) {
        console.error('Unable to export Word document:', error);
        notify('Unable to download Word document', true);
      }
    });
    shell.querySelector('#zig-md-scroll-top').addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    window.addEventListener('scroll', updateScrollState, { passive: true });
  }

  function handleNavigationShortcut(event) {
    if (event.defaultPrevented || !event.altKey || !event.shiftKey) return;
    const result = app.command({
      key: event.key, primary: event.ctrlKey || event.metaKey, alt: event.altKey, shift: event.shiftKey,
      composing: event.isComposing, altGraph: event.getModifierState('AltGraph'), cancelable: event.cancelable,
      dialogOpen: !!document.querySelector('dialog:modal'),
    });
    if (!result.consume) return;
    if (result.command === 'heading.open') {
      event.preventDefault();
      headingPicker.open();
    } else if (result.command === 'recent.open') {
      event.preventDefault();
      globalThis.ZigBrowser.openRecent();
    }
  }

  function openEditor() {
    chrome.runtime.sendMessage(
      { action: 'openEditor', url: documentUrl },
      result => {
        if (chrome.runtime.lastError || !result?.ok) notify('Unable to open editor', true);
      }
    );
  }

  function applySettings() {
    const shell = document.querySelector('#zig-md-shell');
    if (!shell) return;
    globalThis.ZigBrowser.applySettings(shell, state.settings);
    shell.classList.toggle('has-toc', state.tocOpen);
    startAutoRefresh();
  }

  async function cycleTheme() {
    transition('theme');
    applySettings();
    await storageSet({ theme: state.settings.theme });
    notify(`Theme: ${state.settings.theme}`);
  }

  function renderCurrent() {
    const content = document.querySelector('#zig-md-document');
    if (!content) return;
    headingPicker?.close();
    content.replaceChildren();

    if (state.rawMode) {
      content.innerHTML = app.presentation({ raw: state.source }).raw;
      document.querySelector('#zig-md-toc nav').replaceChildren();
      state.tocEntries = [];
      state.activeHeadingId = null;
      return;
    }

    const html = state.renderer.render(state.source);
    content.append(sanitize(html));
    enhanceCodeBlocks(content);
    buildToc(content);
  }

  function enhanceCodeBlocks(content) {
    const codes = [...content.querySelectorAll('pre > code')].filter(code =>
      !code.parentElement.parentElement?.classList.contains('zig-md-code-block'));
    const result = app.presentation({ languages: codes.map(code => code.parentElement.dataset.language || '') });
    codes.forEach((code, index) => {
      const pre = code.parentElement;
      const template = document.createElement('template');
      template.innerHTML = result.blocks[index];
      const block = template.content.firstElementChild;
      pre.before(block);
      block.prepend(pre);
    });
    content.onclick = async event => {
      const button = event.target.closest('.zig-md-copy');
      if (!button || !content.contains(button)) return;
      await navigator.clipboard.writeText(button.parentElement.querySelector('code')?.textContent || '');
      button.textContent = 'Copied';
      setTimeout(() => { button.textContent = 'Copy'; }, 1200);
    };
  }

  function headingSnapshot(content, levels = 'h1,h2,h3') {
    const metadata = new Map();
    for (const record of state.renderer.headings || []) {
      metadata.set(record.id, metadata.has(record.id) ? null : record);
    }
    return [...content.querySelectorAll(levels)].map(heading => {
      const record = metadata.get(heading.id);
      const anchor = heading.firstElementChild;
      const generated = anchor?.matches('a.zig-md-heading-anchor') && heading.firstChild === anchor;
      // Use the visible heading when raw HTML or colliding IDs have no unique parser record.
      return record && generated ? record : {
        id: heading.id, level: Number(heading.tagName.slice(1)),
        label: generated ? heading.textContent.slice(anchor.textContent.length) : heading.textContent,
        raw: !generated,
      };
    });
  }

  function standaloneTocHtml(content) {
    return app.presentation({ headings: headingSnapshot(content) }).toc;
  }

  function closeMobileToc() {
    if (!mobileToc.matches || !state.tocOpen) return;
    transition('closeMobileToc');
    applySettings();
  }

  async function exportStyles(includeMath) {
    if (!state.exportStylesPromise) {
      state.exportStylesPromise = fetch(chrome.runtime.getURL('css/content.css')).then(response => {
        if (!response.ok) throw new Error(`Unable to load viewer styles (${response.status})`);
        return response.text();
      });
    }
    if (!includeMath) return state.exportStylesPromise;
    if (!state.mathExportStylesPromise) {
      const mathFontPath = 'css/fonts/ZigMathSTIX.woff2';
      const mathFontUrl = chrome.runtime.getURL(mathFontPath);
      state.mathExportStylesPromise = Promise.all([
        fetch(chrome.runtime.getURL('css/math.css')),
        fetch(mathFontUrl),
      ]).then(async responses => {
        for (const response of responses) {
          if (!response.ok) throw new Error(`Unable to load math styles (${response.status})`);
        }
        const mathStyles = await responses[0].text();
        const fontBuffer = await responses[1].arrayBuffer();
        let binary = '';
        const bytes = new Uint8Array(fontBuffer);
        for (let offset = 0; offset < bytes.length; offset += 0x8000) {
          binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
        }
        const fontUrl = `data:font/woff2;base64,${btoa(binary)}`;
        return mathStyles
          .replace(`chrome-extension://__MSG_@@extension_id__/${mathFontPath}`, fontUrl)
          .replace(mathFontUrl, fontUrl);
      });
    }
    try {
      return `${await state.exportStylesPromise}\n${await state.mathExportStylesPromise}`;
    } catch (error) {
      state.mathExportStylesPromise = null;
      throw error;
    }
  }

  async function downloadStandalone(button) {
    button.disabled = true;
    try {
      const content = document.createElement('main');
      content.append(sanitize(state.renderer.render(state.source)));
      enhanceCodeBlocks(content);

      const html = globalThis.ZigMarkdownStandalone.buildHtml({
        title: state.documentTitle,
        theme: state.settings.theme,
        centered: state.settings.centered,
        tocVisible: state.tocOpen,
        codeWrap: state.settings.codeWrap,
        maxWidth: state.settings.maxWidth,
        fontSize: state.settings.fontSize,
        lineHeight: state.settings.lineHeight,
        css: await exportStyles(content.querySelector('.zig-math-composite') !== null),
        documentHtml: content.innerHTML,
        tocHtml: standaloneTocHtml(content),
      });
      const name = globalThis.ZigMarkdownStandalone.downloadName(documentUrl);
      globalThis.ZigBrowser.download(html, 'text/html;charset=utf-8', name);
      notify(`Downloaded ${name}`);
    } catch (error) {
      console.error('Unable to export standalone HTML:', error);
      notify('Unable to download HTML', true);
    } finally {
      button.disabled = false;
    }
  }

  function buildToc(content) {
    const nav = document.querySelector('#zig-md-toc nav');
    nav.replaceChildren();
    state.tocEntries = [];
    state.activeHeadingId = null;
    const headings = [...content.querySelectorAll('h1,h2,h3')];
    nav.innerHTML = standaloneTocHtml(content);
    nav.onclick = closeMobileToc;
    const links = [...nav.querySelectorAll('a')];
    state.tocEntries = headings.map((heading, index) => ({ heading, link: links[index] }));
    updateActiveTocLink();
  }

  function updateScrollButton() {
    document.querySelector('#zig-md-scroll-top')?.classList.toggle('is-visible', scrollY > 500);
  }

  function updateActiveTocLink() {
    if (state.tocEntries.length === 0) return;

    let active = state.tocEntries[0];
    const atBottom = scrollY > 0 && innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
    if (atBottom) {
      active = state.tocEntries[state.tocEntries.length - 1];
    } else {
      for (const entry of state.tocEntries) {
        if (entry.heading.getBoundingClientRect().top > 96) break;
        active = entry;
      }
    }

    for (const entry of state.tocEntries) {
      const isActive = entry === active;
      entry.link.classList.toggle('is-active', isActive);
      if (isActive) entry.link.setAttribute('aria-current', 'location');
      else entry.link.removeAttribute('aria-current');
    }

    if (state.activeHeadingId === active.heading.id) return;
    state.activeHeadingId = active.heading.id;
    const toc = document.querySelector('#zig-md-toc');
    const linkRect = active.link.getBoundingClientRect();
    const tocRect = toc.getBoundingClientRect();
    if (linkRect.top < tocRect.top + 16) toc.scrollTop -= tocRect.top + 16 - linkRect.top;
    else if (linkRect.bottom > tocRect.bottom - 16) toc.scrollTop += linkRect.bottom - tocRect.bottom + 16;
  }

  function updateScrollState() {
    if (state.scrollFrame !== null) return;
    state.scrollFrame = requestAnimationFrame(() => {
      state.scrollFrame = null;
      updateScrollButton();
      updateActiveTocLink();
    });
  }


  async function saveRecent() {
    if (!state.settings.rememberRecent) return;
    const current = {
      url: window.location.href,
      title: state.documentTitle,
      visitedAt: Date.now(),
    };
    await new Promise(resolve => chrome.runtime.sendMessage(
      { action: 'recentVisit', current }, resolve
    ));
  }

  function startAutoRefresh() {
    if (state.refreshTimer) clearInterval(state.refreshTimer);
    state.refreshTimer = null;
    if (sample || !state.refreshMilliseconds) return;
    const milliseconds = state.refreshMilliseconds;
    state.refreshTimer = setInterval(refreshSource, milliseconds);
  }

  async function refreshSource() {
    const request = app.begin('refresh');
    const response = await globalThis.ZigBrowser.send({ action: 'refreshMarkdown', contentType: document.contentType });
    if (!app.current('refresh', request)) return;
    if (response?.reload) {
      // Navigate normally so the site controls its origin, headers and scripts.
      location.reload();
      return;
    }
    if (typeof response?.source !== 'string' || response.source === state.source) return;
    state.source = response.source;
    renderCurrent();
    notify('Document refreshed');
  }

  function restoreRawDocument() {
    app?.invalidate();
    document.removeEventListener('keydown', handleNavigationShortcut);
    headingPicker?.close();
    headingPicker = null;
    if (!document.querySelector('#zig-md-shell')) return;
    if (state.refreshTimer) clearInterval(state.refreshTimer);
    if (state.scrollFrame !== null) cancelAnimationFrame(state.scrollFrame);
    state.scrollFrame = null;
    state.tocEntries = [];
    state.activeHeadingId = null;
    document.documentElement.removeAttribute('data-zig-markdown-theme');
    document.querySelector('link[data-zig-md-favicon]')?.remove();
    for (const link of document.head.querySelectorAll('link[data-zig-md-style]')) link.remove();
    document.body.className = '';
    const pre = document.createElement('pre');
    pre.textContent = state.source;
    document.body.replaceChildren(pre);
  }

  async function initialize(extractedSource = extractSource()) {
    state.documentTitle ||= fileName(location.href);
    const stored = await storageGet(DEFAULTS);
    transition('settings', stored);
    transition('mobile', mobileToc.matches);
    if (!sample && !state.settings.enabled) return;

    const request = app.begin('load');
    const local = location.protocol === 'file:';
    // Chromium sometimes guesses Windows-1252 for UTF-8 files without a charset.
    const legacyEncoding = document.characterSet.toLowerCase() === 'windows-1252' && /[^\x00-\x7f]/.test(extractedSource);
    const response = !sample && (local || legacyEncoding) ? await fetchSource() : null;
    if (!app.current('load', request)) return;
    const kind = response?.ok ? fetchedKind(response) : null;
    if (local && kind === 'html') return;
    state.source = extractedSource;
    if (kind === 'markdown' && local) {
      state.source = response.source;
    } else if (kind === 'markdown') {
      // An anonymous fetch can return a different document. Only repair web
      // text when its UTF-8 bytes reproduce the original navigation's text.
      const bytes = new TextEncoder().encode(response.source);
      const browserText = new TextDecoder('windows-1252').decode(bytes).replace(/\r\n?/g, '\n');
      if (browserText === extractedSource) state.source = response.source;
    }

    try {
      state.renderer = await globalThis.ZigMarkdownRenderer.load();
      if (!app.current('load', request)) return;
      buildShell();
      applySettings();
      renderCurrent();
      document.title = state.documentTitle;
      if (!sample) await saveRecent();
      if (window.location.hash) {
        requestAnimationFrame(() => document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView());
      }
    } catch (error) {
      console.error('Zig Markdown Viewer failed to initialize:', error);
      restoreRawDocument();
    }
  }

  function settingsChanged(changes, area) {
    if (area !== 'local' || !app) return;
    for (const [key, change] of Object.entries(changes)) {
      if (key in DEFAULTS) {
        state.settings[key] = change.newValue ?? DEFAULTS[key];
      }
    }
    transition('settings', state.settings);
    if (!sample && changes.enabled?.newValue === false) {
      restoreRawDocument();
      return;
    }
    if (changes.enabled?.newValue === true && !document.querySelector('#zig-md-shell')) {
      initialize();
      return;
    }
    applySettings();
  }

  async function start() {
    app = await globalThis.ZigViewerApp.load();
    if (!sample && documentKind(location.href, document.contentType) !== 'markdown') return;
    const source = sample ? await (await fetch(documentUrl)).text() : extractSource();
    if (!sample && documentKind(location.href, document.contentType, source) !== 'markdown') return;
    globalThis.ZigMarkdownStandalone.initialize(app);
    globalThis.ZigMarkdownSanitizer.initialize(app);
    DEFAULTS = app.settings();
    chrome.storage.onChanged.addListener(settingsChanged);
    mobileToc.addEventListener('change', event => {
      transition('mobile', event.matches);
      applySettings();
    });
    await initialize(source);
  }

  start().catch(error => {
    if (sample) document.body.textContent = 'Unable to open the sample. Reload this tab to try again.';
    console.error('Zig Markdown Viewer failed to start:', error);
  });
})();
