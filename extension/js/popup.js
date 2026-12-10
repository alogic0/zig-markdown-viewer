(() => {
  'use strict';

  let app;
  let DEFAULTS = {};

  const { storageGet, storageSet } = globalThis.ZigBrowser;

  function setupTabs() {
    document.querySelectorAll('.tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach(item => item.classList.remove('is-active'));
        document.querySelectorAll('.panel').forEach(item => item.classList.remove('is-active'));
        tab.classList.add('is-active');
        document.getElementById(tab.dataset.tab).classList.add('is-active');
      });
    });
  }

  async function setupSettings() {
    const settings = app.settings(await storageGet(DEFAULTS));
    function showValue(input, key) {
      const value = settings[key];
      if (input.type === 'checkbox') input.checked = key === 'centered' ? !value : value;
      else input.value = String(value);
      updateOutput(key, value);
    }
    for (const key of Object.keys(DEFAULTS)) {
      const input = document.getElementById(key);
      if (!input) continue;
      showValue(input, key);
      input.addEventListener('input', () => {
        const next = input.type === 'checkbox'
          ? key === 'centered' ? !input.checked : input.checked
          : input.type === 'range' || key === 'autoRefreshInterval'
            ? Number(input.value)
            : input.value;
        Object.assign(settings, app.settings({ ...settings, [key]: next }));
        updateOutput(key, settings[key]);
        storageSet({ [key]: settings[key] });
      });
    }
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes.fontSize) return;
      settings.fontSize = app.settings({ fontSize: changes.fontSize.newValue }).fontSize;
      showValue(document.getElementById('fontSize'), 'fontSize');
    });
    document.getElementById('reset-settings').addEventListener('click', async () => {
      await storageSet(DEFAULTS);
      window.location.reload();
    });
    return settings;
  }

  function updateOutput(key, value) {
    const output = document.getElementById(`${key}-output`);
    if (!output) return;
    output.textContent = app.ui('output', { key, value });
  }

  async function setupCurrentFile() {
    const button = document.getElementById('edit-current-file');
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const file = app.ui('file', globalThis.ZigBrowser.url(tab?.url));
    button.disabled = !file.canEditHtml;
    if (file.canEditHtml) button.title = file.sourceName;
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        const result = await chrome.runtime.sendMessage({ action: 'openLocalHtmlEditor', returnTabId: tab.id });
        if (!result?.ok) throw new Error(result?.error || 'Unable to open the HTML editor.');
        window.close();
      } catch (error) {
        const status = document.getElementById('edit-current-error');
        status.textContent = error.message;
        status.hidden = false;
        button.disabled = false;
      }
    });
  }

  async function renderRecent(query = '') {
    const request = app.begin('recent');
    const { recentDocuments = [] } = await storageGet({ recentDocuments: [] });
    if (!app.current('recent', request)) return;
    const documents = app.recent(recentDocuments, null, query);
    const list = document.getElementById('recent-list');
    list.replaceChildren();
    if (documents.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.innerHTML = '<strong>No recent documents</strong><span>Open a Markdown URL and it will appear here.</span>';
      list.append(empty);
      return;
    }

    for (const item of documents) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'recent-item';
      const title = document.createElement('strong');
      title.textContent = item.title;
      const url = document.createElement('span');
      url.textContent = item.url;
      const time = document.createElement('time');
      time.textContent = new Date(item.visitedAt).toLocaleString();
      button.append(title, url, time);
      button.addEventListener('click', () => chrome.tabs.create({ url: item.url }));
      list.append(button);
    }
  }

  async function initialize() {
    app = await globalThis.ZigViewerApp.load();
    DEFAULTS = app.settings();
    await setupCurrentFile();
    setupTabs();
    await setupSettings();
    await renderRecent();
    document.getElementById('new-document').addEventListener('click', () => {
      chrome.runtime.sendMessage({ action: 'openEditor' });
    });
    document.getElementById('recent-search').addEventListener('input', event => {
      renderRecent(event.target.value);
    });
    document.getElementById('clear-recent').addEventListener('click', async () => {
      await chrome.runtime.sendMessage({ action: 'recentClear' });
      await renderRecent();
    });
    const manifest = chrome.runtime.getManifest();
    document.getElementById('version').textContent = `v${manifest.version}`;
  }

  initialize();
})();
