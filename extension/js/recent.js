// Runs only in the extension's own tab. Recent URLs never enter the opener's DOM.
(() => {
  'use strict';
  const input = document.getElementById('recent-search');
  const list = document.getElementById('recent-list');
  const status = document.getElementById('recent-status');
  let app;
  let records = [];
  let enabled = true;

  async function cancel() {
    const tab = await chrome.tabs.getCurrent();
    if (tab.openerTabId !== undefined) {
      try { await chrome.tabs.update(tab.openerTabId, { active: true }); }
      catch { /* The opener may have closed. */ }
    }
    await chrome.tabs.remove(tab.id);
  }

  async function choose(item) {
    try {
      // Recheck storage so a file cleared after this page opened cannot be selected.
      const { recentDocuments, rememberRecent } = await chrome.storage.local.get({ recentDocuments: [], rememberRecent: true });
      if (!rememberRecent) return;
      const stored = app.recent(recentDocuments).find(record => record.url === item.url);
      if (!stored) {
        records = recentDocuments;
        render();
        return;
      }
      const url = globalThis.ZigBrowser.url(stored.url);
      if (!url.href) throw new Error('Invalid recent URL');
      const tab = await chrome.tabs.getCurrent();
      await chrome.tabs.update(tab.id, { url: url.href });
    } catch {
      status.textContent = 'Unable to open this document.';
    }
  }

  function render() {
    const items = app.recent(records, null, input.value);
    const fragment = document.createDocumentFragment();
    const focusedUrl = document.activeElement?.dataset.url;
    let restoreFocus;
    for (const item of items) {
      const url = globalThis.ZigBrowser.url(item.url);
      if (!url.href) continue;
      const button = document.createElement('button');
      button.className = 'recent-item';
      button.type = 'button';
      button.dataset.url = item.url;
      if (item.url === focusedUrl) restoreFocus = button;
      const name = document.createElement('strong');
      name.textContent = url.name || item.title;
      const path = document.createElement('span');
      path.textContent = globalThis.ZigViewerApp.displayRecentUrl(item.url);
      button.append(name, path);
      button.addEventListener('click', () => choose(item));
      fragment.append(button);
    }
    list.replaceChildren(fragment);
    if (focusedUrl) (restoreFocus || input).focus();
    const count = list.childElementCount;
    if (!enabled) status.textContent = 'Recent files are off. Enable them in the extension settings.';
    else if (count) status.textContent = count + (count === 1 ? ' document' : ' documents');
    else status.textContent = input.value.trim() ? 'No matching documents.' : 'No recent documents.';
  }

  document.getElementById('cancel-recent').addEventListener('click', cancel);
  document.addEventListener('keydown', event => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'Escape') { event.preventDefault(); cancel(); return; }
    const onInput = event.target === input;
    if (!onInput && !list.contains(event.target)) return;
    const buttons = list.children;
    if (!buttons.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? event.target.nextElementSibling : event.target.previousElementSibling;
      if (onInput) buttons[event.key === 'ArrowDown' ? 0 : buttons.length - 1].focus();
      else (next || input).focus();
    } else if (event.key === 'Enter' && onInput) {
      event.preventDefault();
      buttons[0].click();
    }
  });

  async function initialize() {
    app = await globalThis.ZigViewerApp.load();
    const refresh = async () => {
      const token = app.begin('recent');
      const { recentDocuments, rememberRecent } = await chrome.storage.local.get({ recentDocuments: [], rememberRecent: true });
      if (!app.current('recent', token)) return;
      enabled = rememberRecent;
      input.disabled = !enabled;
      if (!enabled) input.value = '';
      records = enabled ? recentDocuments : [];
      render();
    };
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && (changes.recentDocuments || changes.rememberRecent)) refresh();
    });
    input.addEventListener('input', render);
    await refresh();
  }
  initialize().catch(() => { status.textContent = 'Unable to load recent documents.'; });
})();
