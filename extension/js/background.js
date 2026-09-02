(() => {
  'use strict';

  importScripts('source-languages.js');

  const SOURCE_REDIRECT_RULE_ID = 1001;

  chrome.runtime.onInstalled.addListener(() => {
    chrome.storage.local.remove('mathMacros');
    configureSourceRedirect();
  });

  chrome.runtime.onStartup.addListener(configureSourceRedirect);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.enabled || changes.sourceViewer)) configureSourceRedirect();
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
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

  function configureSourceRedirect() {
    chrome.storage.local.get({ enabled: true, sourceViewer: true }, settings => {
      const rules = globalThis.ZigSourceLanguages.redirectRules(
        SOURCE_REDIRECT_RULE_ID,
        chrome.runtime.getURL('source.html')
      );
      const update = { removeRuleIds: rules.map(rule => rule.id) };
      if (settings.enabled && settings.sourceViewer) {
        update.addRules = rules;
      }
      chrome.declarativeNetRequest.updateDynamicRules(update, () => {
        if (chrome.runtime.lastError) {
          console.error('Unable to configure source redirects:', chrome.runtime.lastError.message);
        }
      });
    });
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

  configureSourceRedirect();
})();
