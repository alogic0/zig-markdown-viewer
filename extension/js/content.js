(() => {
  'use strict';

  let app;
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
    documentTitle: document.title || fileName(window.location.href),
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

  function storageGet(keys) {
    return new Promise(resolve => chrome.storage.local.get(keys, resolve));
  }

  function storageSet(values) {
    return new Promise(resolve => chrome.storage.local.set(values, resolve));
  }

  function fileName(url) {
    try {
      const name = new URL(url).pathname.split('/').filter(Boolean).pop();
      return name ? decodeURIComponent(name) : 'Markdown document';
    } catch {
      return 'Markdown document';
    }
  }

  function extractSource() {
    const pre = document.querySelector('body > pre') || document.querySelector('pre');
    if (pre) return pre.textContent || '';
    const contentType = document.contentType.toLowerCase();
    if (contentType.includes('text/plain') || contentType.includes('markdown')) {
      return document.body?.innerText || '';
    }
    return '';
  }

  function fetchSource() {
    return new Promise(resolve => {
      chrome.runtime.sendMessage(
        { action: 'fetchMarkdown', url: window.location.href },
        result => resolve(chrome.runtime.lastError ? null : result)
      );
    });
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
            <button type="button" data-action="raw" title="Toggle rendered and raw Markdown" aria-label="Toggle rendered and raw Markdown">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18-6-6 6-6M15 6l6 6-6 6"/></svg>
            </button>
            <button type="button" data-action="edit" title="Edit Markdown" aria-label="Edit Markdown">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13 7 4 4"/></svg>
            </button>
            <button type="button" data-action="theme" title="Cycle color theme" aria-label="Cycle color theme">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9Z"/></svg>
            </button>
            <button type="button" data-action="print" title="Print document" aria-label="Print document">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v7H6z"/></svg>
            </button>
            <button type="button" data-action="download" title="Download standalone HTML" aria-label="Download standalone HTML">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>
            </button>
          </div>
        </header>
        <main id="zig-md-document" tabindex="-1"></main>
        <button id="zig-md-scroll-top" type="button" aria-label="Scroll to top">↑</button>
      </div>`;
    document.body.append(shell);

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
    shell.querySelector('[data-action="download"]').addEventListener('click', event => {
      downloadStandalone(event.currentTarget);
    });
    shell.querySelector('#zig-md-scroll-top').addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    window.addEventListener('scroll', updateScrollState, { passive: true });
  }

  function openEditor() {
    chrome.runtime.sendMessage(
      { action: 'openEditor', url: window.location.href },
      result => {
        if (chrome.runtime.lastError || !result?.ok) notify('Unable to open editor', true);
      }
    );
  }

  function applySettings() {
    const shell = document.querySelector('#zig-md-shell');
    if (!shell) return;
    document.documentElement.dataset.zigMarkdownTheme = state.settings.theme;
    shell.style.setProperty('--zig-md-width', `${state.settings.maxWidth}px`);
    shell.style.setProperty('--zig-md-font-size', `${state.settings.fontSize}px`);
    shell.style.setProperty('--zig-md-line-height', state.settings.lineHeight);
    shell.classList.toggle('is-centered', state.settings.centered);
    shell.classList.toggle('has-toc', state.tocOpen);
    shell.classList.toggle('code-wrap', state.settings.codeWrap);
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
    content.replaceChildren();

    if (state.rawMode) {
      const raw = document.createElement('pre');
      raw.className = 'zig-md-raw';
      raw.textContent = state.source;
      content.append(raw);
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
    content.querySelectorAll('pre > code').forEach(code => {
      const pre = code.parentElement;
      if (pre.parentElement?.classList.contains('zig-md-code-block')) return;

      const block = document.createElement('div');
      block.className = 'zig-md-code-block';
      pre.before(block);
      block.append(pre);

      if (pre.dataset.language) {
        const language = document.createElement('span');
        language.className = 'zig-md-language';
        language.textContent = pre.dataset.language;
        block.append(language);
      }

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'zig-md-copy';
      button.textContent = 'Copy';
      button.addEventListener('click', async () => {
        await navigator.clipboard.writeText(code.textContent || '');
        button.textContent = 'Copied';
        setTimeout(() => { button.textContent = 'Copy'; }, 1200);
      });
      block.append(button);
    });
  }

  function standaloneTocHtml(content) {
    const nav = document.createElement('nav');
    for (const heading of content.querySelectorAll('h1,h2,h3')) {
      const link = document.createElement('a');
      link.href = `#${encodeURIComponent(heading.id)}`;
      link.className = `level-${heading.tagName.slice(1)}`;
      link.textContent = heading.textContent.replace(/^#/, '').trim();
      nav.append(link);
    }
    if (!nav.hasChildNodes()) {
      const empty = document.createElement('p');
      empty.className = 'zig-md-toc-empty';
      empty.textContent = 'No headings';
      nav.append(empty);
    }
    return nav.innerHTML;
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
      const name = globalThis.ZigMarkdownStandalone.downloadName(window.location.href);
      const objectUrl = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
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
    if (headings.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'zig-md-toc-empty';
      empty.textContent = 'No headings';
      nav.append(empty);
      return;
    }
    for (const heading of headings) {
      const link = document.createElement('a');
      link.href = `#${encodeURIComponent(heading.id)}`;
      link.className = `level-${heading.tagName.slice(1)}`;
      link.textContent = heading.textContent.replace(/^#/, '').trim();
      link.addEventListener('click', closeMobileToc);
      nav.append(link);
      state.tocEntries.push({ heading, link });
    }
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

  function notify(message, isError = false) {
    document.querySelector('.zig-md-notification')?.remove();
    const element = document.createElement('div');
    element.className = `zig-md-notification${isError ? ' is-error' : ''}`;
    element.textContent = message;
    document.body.append(element);
    requestAnimationFrame(() => element.classList.add('is-visible'));
    setTimeout(() => element.remove(), 2400);
  }

  async function saveRecent() {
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
    if (!state.refreshMilliseconds) return;
    const milliseconds = state.refreshMilliseconds;
    state.refreshTimer = setInterval(refreshSource, milliseconds);
  }

  async function refreshSource() {
    const request = app.begin('refresh');
    const response = await fetchSource();
    if (!app.current('refresh', request)) return;
    if (!response?.ok || response.source === state.source) return;
    state.source = response.source;
    renderCurrent();
    notify('Document refreshed');
  }

  function restoreRawDocument() {
    app?.invalidate();
    if (state.refreshTimer) clearInterval(state.refreshTimer);
    if (state.scrollFrame !== null) cancelAnimationFrame(state.scrollFrame);
    state.scrollFrame = null;
    state.tocEntries = [];
    state.activeHeadingId = null;
    document.documentElement.removeAttribute('data-zig-markdown-theme');
    document.querySelector('link[data-zig-md-favicon]')?.remove();
    document.body.className = '';
    const pre = document.createElement('pre');
    pre.textContent = state.source;
    document.body.replaceChildren(pre);
  }

  async function initialize() {
    app = await globalThis.ZigViewerApp.load();
    DEFAULTS = app.settings();
    const extractedSource = extractSource() || document.body?.innerText || '';
    const stored = await storageGet(DEFAULTS);
    transition('settings', stored);
    transition('mobile', mobileToc.matches);
    if (!state.settings.enabled) return;

    // Chromium can decode a raw local Markdown page using a legacy charset
    // before content scripts run. Fetching it again preserves its UTF-8 text;
    // keep the page source as a fallback for inaccessible remote documents.
    const request = app.begin('load');
    const response = await fetchSource();
    if (!app.current('load', request)) return;
    state.source = response?.ok ? response.source : extractedSource;

    try {
      state.renderer = await globalThis.ZigMarkdownRenderer.load();
      if (!app.current('load', request)) return;
      buildShell();
      applySettings();
      renderCurrent();
      document.title = state.documentTitle;
      await saveRecent();
      if (window.location.hash) {
        requestAnimationFrame(() => document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView());
      }
    } catch (error) {
      console.error('Zig Markdown Viewer failed to initialize:', error);
      restoreRawDocument();
    }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !app) return;
    for (const [key, change] of Object.entries(changes)) {
      if (key in DEFAULTS) {
        state.settings[key] = change.newValue ?? DEFAULTS[key];
      }
    }
    transition('settings', state.settings);
    if (changes.tocVisible) state.tocOpen = state.settings.tocVisible;
    if (changes.enabled?.newValue === false) {
      restoreRawDocument();
      return;
    }
    if (changes.enabled?.newValue === true && !document.querySelector('#zig-md-shell')) {
      initialize();
      return;
    }
    applySettings();
  });

  mobileToc.addEventListener('change', event => {
    transition('mobile', event.matches);
    applySettings();
  });

  initialize();
})();
