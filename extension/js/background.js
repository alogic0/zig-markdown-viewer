(() => {
  'use strict';

  importScripts('app.js', 'browser.js', 'source-languages.js', 'web-access.js');
  globalThis.ZigWebAccess.listen();

  async function configureHtmlMenu() {
    const app = await globalThis.ZigViewerApp.load();
    await chrome.contextMenus.removeAll();
    chrome.contextMenus.create(app.ui('htmlMenu'), () => {
      if (chrome.runtime.lastError) console.error('Unable to create HTML edit menu:', chrome.runtime.lastError.message);
    });
  }

  // Register before loading Wasm so a click can wake a suspended worker.
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== 'edit-local-html' || !Number.isInteger(tab?.id)) return;
    openLocalHtmlEditor(tab.id).catch(error => console.error('Unable to open HTML editor:', error));
  });

  async function openLocalHtmlEditor(tabId) {
    if (!Number.isInteger(tabId)) return { ok: false, error: 'No source tab was found.' };
    const tab = await chrome.tabs.get(tabId);
    const app = await globalThis.ZigViewerApp.load();
    const file = app.ui('file', globalThis.ZigBrowser.url(tab.url));
    if (!file.canEditHtml) return { ok: false, error: 'Open a local .html or .htm file to edit it.' };
    return openEditor(file.sourceUrl, tab.id);
  }

  // Serialize updates so rapid setting changes cannot leave an older rule active.
  let redirectUpdate = Promise.resolve();
  function configureShellRedirect() {
    redirectUpdate = redirectUpdate.then(async () => {
      const app = await globalThis.ZigViewerApp.load();
      globalThis.ZigSourceLanguages.initialize(app);
      const settings = app.settings(await chrome.storage.local.get(app.settings()));
      const rule = globalThis.ZigSourceLanguages.shellRedirectRule(
        1001, chrome.runtime.getURL('source.html')
      );
      // Dynamic rules survive extension upgrades. Replace this extension's
      // complete viewer ruleset, including older redirects for HTML/source files.
      const previousRules = await chrome.declarativeNetRequest.getDynamicRules();
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: previousRules.map(previous => previous.id),
        addRules: settings.enabled && settings.sourceViewer ? [rule] : [],
      });
    }).catch(error => console.error('Unable to configure shell-file viewing:', error));
  }

  async function welcomeLocalFileUsers() {
    if (!await chrome.extension.isAllowedFileSchemeAccess()) {
      await chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
    }
  }

  chrome.runtime.onInstalled.addListener(({ reason }) => {
    chrome.storage.local.remove('mathMacros');
    configureShellRedirect();
    configureHtmlMenu().catch(error => console.error('Unable to configure HTML edit menu:', error));
    if (reason === 'install') {
      welcomeLocalFileUsers().catch(error => console.error('Unable to open local-file setup:', error));
    }
  });
  chrome.runtime.onStartup.addListener(configureShellRedirect);
  chrome.tabs.onRemoved.addListener(id => chrome.storage.session.remove(`markdownHtmlReload:${id}`));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.enabled || changes.sourceViewer) configureShellRedirect();
    if (changes.rememberRecent?.newValue === false) updateRecent(null, true);
  });

  let recentUpdate = Promise.resolve();
  function updateRecent(current, clear) {
    recentUpdate = recentUpdate.catch(() => {}).then(async () => {
      const app = await globalThis.ZigViewerApp.load();
      const { recentDocuments, rememberRecent } = await chrome.storage.local.get({
        recentDocuments: [], rememberRecent: app.settings().rememberRecent,
      });
      const next = clear || rememberRecent === false ? [] : app.recent(recentDocuments, current);
      await chrome.storage.local.set({ recentDocuments: next });
      return { ok: true };
    });
    return recentUpdate;
  }

  let core;
  function getCore() { return globalThis.ZigViewerApp.load().then(app => { core = app; return app; }); }
  function routeMessage(app, message, sender) {
    return app.message({ ...message, senderUrl: sender.url || '' });
  }
  function executeMessage(request, sender) {
    if (!request) return Promise.resolve(null);
    switch (request.effect) {
      case 'recent': return updateRecent(request.current, false);
      case 'clearRecent': return updateRecent(null, true);
      case 'openRecent':
        return chrome.tabs.create({
          url: chrome.runtime.getURL('recent.html'),
          windowId: sender.tab.windowId, openerTabId: sender.tab.id,
        }).then(() => ({ ok: true }));
      case 'openEditor': return openEditor(request.url, sender.tab?.id);
      case 'openLocalHtmlEditor': return openLocalHtmlEditor(request.returnTabId ?? sender.tab?.id);
      case 'closeEditor': return closeEditor(sender.tab?.id, request.returnTabId);
      case 'fetch': return fetchDocument(request.url, request.accept);
      case 'refreshMarkdown': return refreshMarkdown(request, sender.tab.id);
      default: return Promise.reject(new Error('Unknown browser effect.'));
    }
  }
  // Register synchronously even during Wasm startup; keep asynchronous response
  // channels alive until the typed browser effect completes.
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    try {
      const request = core ? routeMessage(core, message, sender) : undefined;
      if (request === null) return false;
      const pending = core ? executeMessage(request, sender)
        : getCore().then(app => executeMessage(routeMessage(app, message, sender), sender));
      pending.then(sendResponse).catch(error => sendResponse({ ok: false, error: String(error) }));
    } catch (error) { sendResponse({ ok: false, error: String(error) }); }
    return true;
  });

  // Extension runtime messages use JSON. Service worker messages and
  // BroadcastChannel preserve the file handle selected in the native picker.
  self.addEventListener('message', event => {
    if (event.data?.action !== 'openPickedDocument' || event.data.handle?.kind !== 'file') return;
    event.waitUntil(openPickedDocument(event.data.handle));
  });

  async function openPickedDocument(handle) {
    const id = crypto.randomUUID();
    const channel = new BroadcastChannel(id);
    let timer;
    try {
      const received = new Promise(resolve => {
        timer = setTimeout(resolve, 15000);
        channel.onmessage = ({ data }) => {
          if (data === 'ready') channel.postMessage(handle);
          if (data === 'received') resolve();
        };
      });
      await chrome.tabs.create({ url: chrome.runtime.getURL('editor.html#open=' + id) });
      await received;
    } finally {
      clearTimeout(timer);
      channel.close();
    }
  }

  async function openEditor(sourceUrl, returnTabId) {
    const editorUrl = new URL(chrome.runtime.getURL('editor.html'));
    if (sourceUrl) editorUrl.searchParams.set('url', sourceUrl);
    if (Number.isInteger(returnTabId)) editorUrl.searchParams.set('returnTab', returnTabId);
    const tab = await chrome.tabs.create({ url: editorUrl.href });
    return { ok: true, tabId: tab.id };
  }

  async function closeEditor(editorTabId, returnTabId) {
    if (!Number.isInteger(editorTabId)) return { ok: false, error: 'No editor tab was found.' };
    if (Number.isInteger(returnTabId)) {
      try {
        await chrome.tabs.update(returnTabId, { active: true });
      } catch {
        // The originating viewer may have been closed while editing.
      }
    }
    await chrome.tabs.remove(editorTabId);
    return { ok: true };
  }

  async function fetchDocument(url, accept) {
    if (!url) return { ok: false, error: 'No document URL was provided.' };
    const response = await fetch(url, {
      cache: 'no-store',
      credentials: 'omit',
      headers: {
        Accept: accept,
      },
    });
    const metadata = {
      ok: response.ok,
      url: response.url || url,
      contentType: response.headers.get('Content-Type') || '',
    };
    if (!response.ok) return { ...metadata, error: `HTTP ${response.status}: ${response.statusText}` };
    return { ...metadata, source: await response.text() };
  }

  async function refreshMarkdown(request, tabId) {
    const response = await fetchDocument(request.url, request.accept);
    const url = globalThis.ZigBrowser.url(response.url);
    const kind = core.ui('markdownDocument', {
      pathname: url.pathname,
      contentType: response.contentType || (url.protocol === 'file:' ? request.contentType : ''),
      sourceStart: response.source?.slice(0, 1024),
    });
    const key = `markdownHtmlReload:${tabId}`;
    if (kind === 'html') {
      // A normal navigation may still receive Markdown when an anonymous poll
      // sees a login page. Hand off once until polling sees Markdown again.
      if ((await chrome.storage.session.get(key))[key] === request.url) return {};
      await chrome.storage.session.set({ [key]: request.url });
      return { reload: true };
    }
    if (kind !== 'markdown' || !response.ok) return {};
    await chrome.storage.session.remove(key);
    return { source: response.source };
  }
  configureShellRedirect();
})();
