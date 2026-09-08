(() => {
  'use strict';

  let app;
  let DEFAULTS = {};

  const viewerPage = location.href.split('#')[0] === chrome.runtime.getURL('source.html');
  const state = {
    url: viewerPage ? location.hash.slice(1) : location.href,
    source: '',
    language: null,
    settings: { ...DEFAULTS },
    renderer: null,
    refreshTimer: null,
    active: false,
    initializing: false,
    originalTitle: document.title,
  };

  function transition(event, value = null) {
    const view = app.transition(event, value);
    state.settings = view.settings;
    state.refreshMilliseconds = view.refreshMilliseconds;
    return view;
  }

  function storageGet(keys) {
    return new Promise(resolve => chrome.storage.local.get(keys, resolve));
  }

  function storageSet(values) {
    return new Promise(resolve => chrome.storage.local.set(values, resolve));
  }

  function fetchSource() {
    return new Promise(resolve => {
      chrome.runtime.sendMessage(
        { action: 'fetchSource', url: state.url },
        result => resolve(chrome.runtime.lastError ? null : result)
      );
    });
  }

  function extractSource() {
    const pre = document.querySelector('body > pre') || document.querySelector('pre');
    if (pre) return pre.textContent || '';
    return document.body?.innerText || '';
  }

  function installAssets() {
    for (const path of ['css/content.css', 'css/source.css']) {
      if (document.head.querySelector(`link[data-zig-source-style="${path}"]`)) continue;
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = chrome.runtime.getURL(path);
      link.dataset.zigSourceStyle = path;
      document.head.append(link);
    }

    let favicon = document.head.querySelector('link[data-zig-source-favicon]');
    if (!favicon) {
      favicon = document.createElement('link');
      favicon.rel = 'icon';
      favicon.type = 'image/svg+xml';
      favicon.dataset.zigSourceFavicon = '';
      document.head.append(favicon);
    }
    favicon.href = chrome.runtime.getURL('icons/favicon.svg');
  }

  function buildShell() {
    installAssets();
    document.documentElement.dataset.zigMarkdownTheme = state.settings.theme;
    document.body.replaceChildren();
    document.body.className = 'zig-md-page zig-source-page';

    const shell = document.createElement('div');
    shell.id = 'zig-md-shell';
    const main = document.createElement('div');
    main.id = 'zig-md-main';
    const toolbar = document.createElement('header');
    toolbar.id = 'zig-md-toolbar';
    toolbar.setAttribute('aria-label', 'Source tools');
    const identity = document.createElement('div');
    identity.className = 'zig-source-identity';
    const name = document.createElement('strong');
    name.id = 'zig-source-name';
    name.textContent = 'Source file';
    const language = document.createElement('span');
    language.id = 'zig-source-language';
    const location = document.createElement('span');
    location.id = 'zig-source-location';
    identity.append(name, language, location);

    const actions = document.createElement('div');
    actions.className = 'zig-md-actions';
    actions.append(
      sourceButton('wrap', 'Toggle line wrapping', [
        ['path', { d: 'M4 6h13a3 3 0 0 1 0 6H8m0 0 3-3m-3 3 3 3M4 18h8' }],
      ]),
      sourceButton('theme', 'Cycle color theme', [
        ['path', { d: 'M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9Z' }],
      ]),
      sourceButton('copy', 'Copy source', [
        ['rect', { x: '8', y: '8', width: '11', height: '11', rx: '2' }],
        ['path', { d: 'M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3' }],
      ]),
      sourceButton('download', 'Download source', [
        ['path', { d: 'M12 3v12M7 10l5 5 5-5M5 21h14' }],
      ])
    );
    toolbar.append(identity, actions);

    const content = document.createElement('main');
    content.id = 'zig-md-document';
    content.tabIndex = -1;
    content.setAttribute('aria-live', 'polite');
    main.append(toolbar, content);
    shell.append(main);
    document.body.append(shell);
  }

  function sourceButton(action, label, shapes) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.action = action;
    button.title = label;
    button.setAttribute('aria-label', label);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    for (const [tag, attributes] of shapes) {
      const shape = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, value);
      svg.append(shape);
    }
    button.append(svg);
    return button;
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

  function applySettings() {
    const shell = document.querySelector('#zig-md-shell');
    if (!shell) return;
    document.documentElement.dataset.zigMarkdownTheme = state.settings.theme;
    shell.style.setProperty('--zig-md-width', `${state.settings.maxWidth}px`);
    shell.style.setProperty('--zig-md-font-size', `${state.settings.fontSize}px`);
    shell.style.setProperty('--zig-md-line-height', state.settings.lineHeight);
    shell.classList.toggle('is-centered', state.settings.centered);
    shell.classList.toggle('code-wrap', state.settings.codeWrap);
    startAutoRefresh();
  }

  function render() {
    const content = document.querySelector('#zig-md-document');
    if (!content || !state.renderer) return;
    content.classList.remove('is-loading', 'is-error');
    const rendered = new DOMParser().parseFromString(
      state.renderer.renderSource(state.language, state.source),
      'text/html'
    );
    content.replaceChildren(...rendered.body.childNodes);
  }

  function showError(message) {
    const content = document.querySelector('#zig-md-document');
    if (!content) return;
    content.classList.remove('is-loading');
    content.classList.add('is-error');
    content.textContent = message;
  }

  async function cycleTheme() {
    transition('theme');
    applySettings();
    await storageSet({ theme: state.settings.theme });
    notify(`Theme: ${state.settings.theme}`);
  }

  async function toggleWrap() {
    transition('wrap');
    applySettings();
    await storageSet({ codeWrap: state.settings.codeWrap });
    notify(state.settings.codeWrap ? 'Line wrapping enabled' : 'Line wrapping disabled');
  }

  async function copySource() {
    try {
      await navigator.clipboard.writeText(state.source);
      notify('Source copied');
    } catch {
      notify('Unable to copy source', true);
    }
  }

  function downloadSource() {
    const objectUrl = URL.createObjectURL(new Blob([state.source], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = globalThis.ZigSourceLanguages.fileName(state.url) || 'source.txt';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }

  function startAutoRefresh() {
    if (state.refreshTimer) clearInterval(state.refreshTimer);
    state.refreshTimer = null;
    if (!state.settings.autoRefresh || !state.active) return;
    const milliseconds = Math.max(1, state.settings.autoRefreshInterval) * 1000;
    state.refreshTimer = setInterval(refreshSource, milliseconds);
  }

  async function refreshSource() {
    const request = app.begin('refresh');
    const response = await fetchSource();
    if (!app.current('refresh', request)) return;
    if (!response?.ok || response.source === state.source || !state.active) return;
    state.source = response.source;
    render();
    notify('Source refreshed');
  }

  async function saveRecent() {
    const current = {
      url: state.url,
      title: globalThis.ZigSourceLanguages.fileName(state.url),
      visitedAt: Date.now(),
    };
    await new Promise(resolve => chrome.runtime.sendMessage(
      { action: 'recentVisit', current }, resolve
    ));
  }

  function bindActions() {
    document.querySelector('[data-action="wrap"]').addEventListener('click', toggleWrap);
    document.querySelector('[data-action="theme"]').addEventListener('click', cycleTheme);
    document.querySelector('[data-action="copy"]').addEventListener('click', copySource);
    document.querySelector('[data-action="download"]').addEventListener('click', downloadSource);
  }

  function restoreRawDocument() {
    app?.invalidate();
    state.initializing = false;
    if (!state.active) return;
    if (state.refreshTimer) clearInterval(state.refreshTimer);
    state.refreshTimer = null;
    state.active = false;
    state.initializing = false;
    document.documentElement.removeAttribute('data-zig-markdown-theme');
    document.head.querySelector('link[data-zig-source-favicon]')?.remove();
    for (const link of document.head.querySelectorAll('link[data-zig-source-style]')) link.remove();
    document.body.className = '';
    const pre = document.createElement('pre');
    pre.textContent = state.source;
    document.body.replaceChildren(pre);
    document.title = state.originalTitle;
  }

  async function initialize() {
    app = await globalThis.ZigViewerApp.load();
    DEFAULTS = app.settings();
    globalThis.ZigSourceLanguages.initialize(app);
    if (state.active || state.initializing) return;
    state.language = globalThis.ZigSourceLanguages.languageForUrl(state.url);
    if (!state.language) return;

    state.initializing = true;
    const request = app.begin('load');
    try {
      transition('settings', await storageGet(DEFAULTS));
      if (!app.current('load', request)) return;
      if (!state.settings.enabled || !state.settings.sourceViewer) return;

      const extractedSource = extractSource();
      buildShell();
      state.active = true;
      const content = document.querySelector('#zig-md-document');
      content.classList.add('is-loading');
      content.textContent = 'Loading source…';

      const name = globalThis.ZigSourceLanguages.fileName(state.url) || 'Source file';
      document.querySelector('#zig-source-name').textContent = name;
      document.querySelector('#zig-source-language').textContent = state.language;
      document.querySelector('#zig-source-location').textContent = state.url;
      applySettings();
      bindActions();

      const response = await fetchSource();
      if (!app.current('load', request)) return;
      if (viewerPage && !response?.ok) {
        showError('Unable to read this source file. Check that it exists and file URL access is enabled.');
        return;
      }
      state.source = response?.ok ? response.source : extractedSource;

      try {
        state.renderer = await globalThis.ZigMarkdownRenderer.load();
        if (!app.current('load', request)) return;
        render();
        document.title = `${name} · Zig Markdown Viewer`;
        await saveRecent();
      } catch (error) {
        console.error('Zig source viewer failed to initialize:', error);
        showError('Unable to render this source file.');
      }
    } finally {
      if (app.current('load', request)) state.initializing = false;
    }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !state.language || !app) return;
    for (const [key, change] of Object.entries(changes)) {
      if (key in DEFAULTS) state.settings[key] = change.newValue ?? DEFAULTS[key];
    }
    transition('settings', state.settings);
    if (!state.settings.enabled || !state.settings.sourceViewer) {
      restoreRawDocument();
      return;
    }
    if (!state.active) {
      initialize();
      return;
    }
    applySettings();
  });

  initialize();
})();
