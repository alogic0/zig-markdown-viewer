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
    await setupWebAccess(tab);
    const file = app.ui('file', globalThis.ZigBrowser.url(tab?.url));
    button.hidden = button.disabled = !file.canEditHtml;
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

  async function setupWebAccess(tab) {
    const web = globalThis.ZigWebAccess;
    const site = web.sitePattern(tab?.url);
    const markdown = web.isMarkdownLink(app, tab?.url);
    const status = document.getElementById('web-status');
    const all = document.getElementById('allow-all');
    const list = document.getElementById('site-list');
    const current = document.getElementById('grant-current-site');
    const once = document.getElementById('view-once');
    const always = document.getElementById('allow-site');
    const prompt = document.getElementById('web-document');

    function report(message) {
      status.hidden = !message;
      status.textContent = message;
    }

    async function refresh() {
      const grants = await web.grants();
      all.checked = web.allSites.every(origin => grants.includes(origin));
      const granted = web.covers(grants, tab?.url);
      current.hidden = !site || granted;
      prompt.hidden = !markdown || granted;
      if (site) {
        const host = site.slice(0, -2);
        current.textContent = 'Allow ' + host;
        document.getElementById('web-document-name').textContent = 'Markdown on ' + host;
      }
      list.replaceChildren();
      if (all.checked) return;
      for (const origin of grants) {
        const row = document.createElement('div');
        row.className = 'row';
        const label = document.createElement('span');
        label.textContent = origin.slice(0, -2);
        const remove = document.createElement('button');
        remove.className = 'text-button';
        remove.textContent = 'Remove';
        remove.setAttribute('aria-label', 'Remove access to ' + label.textContent);
        remove.addEventListener('click', () => change([origin], false));
        row.append(label, remove);
        list.append(row);
      }
    }

    async function view() {
      try {
        if ((await chrome.storage.local.get('enabled')).enabled === false) {
          report('Enable the viewer in Settings first.');
          return;
        }
        if (await web.view(tab)) window.close();
        else report('Open a raw Markdown link instead of an HTML page.');
      } catch (error) { report(error.message); }
    }

    async function change(origins, allow) {
      report('');
      try {
        const granted = allow ? await chrome.permissions.request({ origins })
          : await chrome.permissions.remove({ origins });
        if (!granted) report('Website access did not change.');
        else if (allow && markdown) window.close();
      } catch (error) { report(error.message); }
      await refresh();
    }

    once.addEventListener('click', view);
    for (const button of [always, current]) button.addEventListener('click', () => change([site], true));
    all.addEventListener('change', () => change(web.allSites, all.checked));
    await refresh();
  }

  async function renderRecent(query = '') {
    const request = app.begin('recent');
    const { recentDocuments, rememberRecent } = await storageGet({
      recentDocuments: [], rememberRecent: DEFAULTS.rememberRecent,
    });
    if (!app.current('recent', request)) return;
    const documents = rememberRecent ? app.recent(recentDocuments, null, query) : [];
    document.getElementById('recent-search').hidden = !rememberRecent;
    document.getElementById('clear-recent').hidden = !rememberRecent;
    const list = document.getElementById('recent-list');
    list.replaceChildren();
    if (documents.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      if (!rememberRecent) empty.textContent = 'Recent files are off. You can turn them on in Settings.';
      else if (query.trim()) empty.textContent = 'No matching documents.';
      else empty.innerHTML = '<strong>No recent documents</strong><span>Files opened directly in Chrome appear here.</span>';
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
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && (changes.rememberRecent || changes.recentDocuments)) {
        const input = document.getElementById('recent-search');
        if (changes.rememberRecent) input.value = '';
        renderRecent(input.value);
      }
    });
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
