(() => {
  'use strict';

  importScripts('app.js', 'source-languages.js');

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
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: [rule.id],
        addRules: settings.enabled && settings.sourceViewer ? [rule] : [],
      });
    }).catch(error => console.error('Unable to configure shell-file viewing:', error));
  }

  chrome.runtime.onInstalled.addListener(() => {
    chrome.storage.local.remove('mathMacros');
    configureShellRedirect();
  });
  chrome.runtime.onStartup.addListener(configureShellRedirect);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.enabled || changes.sourceViewer)) configureShellRedirect();
  });

  let recentUpdate = Promise.resolve();
  function updateRecent(current, clear) {
    recentUpdate = recentUpdate.catch(() => {}).then(async () => {
      const app = await globalThis.ZigViewerApp.load();
      const { recentDocuments = [] } = await chrome.storage.local.get({ recentDocuments: [] });
      const next = clear ? [] : app.recent(recentDocuments, current);
      await chrome.storage.local.set({ recentDocuments: next });
      return { ok: true };
    });
    return recentUpdate;
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.action === 'recentVisit' || message?.action === 'recentClear') {
      updateRecent(message.current, message.action === 'recentClear').then(sendResponse)
        .catch(error => sendResponse({ ok: false, error: String(error) }));
      return true;
    }
    if (message?.action === 'openEditor') {
      openEditor(message.url || '', sender.tab?.id)
        .then(sendResponse)
        .catch(error => sendResponse({ ok: false, error: String(error) }));
      return true;
    }
    if (message?.action === 'closeEditor') {
      closeEditor(sender.tab?.id, message.returnTabId)
        .then(sendResponse)
        .catch(error => sendResponse({ ok: false, error: String(error) }));
      return true;
    }
    if (!['fetchMarkdown', 'fetchSource'].includes(message?.action)) return false;
    fetchDocument(message.url || sender.url, message.action === 'fetchSource')
      .then(sendResponse)
      .catch(error => sendResponse({ ok: false, error: String(error) }));
    return true;
  });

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

  async function fetchDocument(url, sourceMode) {
    if (!url) return { ok: false, error: 'No document URL was provided.' };
    const response = await fetch(url, {
      cache: 'no-store',
      credentials: 'omit',
      headers: {
        Accept: sourceMode
          ? 'text/plain,text/*;q=0.9,*/*;q=0.1'
          : 'text/markdown,text/plain;q=0.9,*/*;q=0.1',
      },
    });
    if (!response.ok) {
      return { ok: false, error: `HTTP ${response.status}: ${response.statusText}` };
    }
    return {
      ok: true,
      source: await response.text(),
      url: response.url || url,
    };
  }
  configureShellRedirect();
})();
