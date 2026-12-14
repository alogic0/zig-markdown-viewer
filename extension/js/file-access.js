(() => {
  'use strict';

  const guidance = document.getElementById('file-access-guidance');
  const ready = document.getElementById('file-access-ready');
  const status = document.getElementById('file-access-error');

  async function refresh() {
    if (document.hidden) return;
    try {
      const allowed = await chrome.extension.isAllowedFileSchemeAccess();
      guidance.hidden = allowed;
      if (ready) ready.hidden = !allowed;
      status.hidden = true;
    } catch {
      status.textContent = 'To check file access, open the extension’s details in Chrome.';
      status.hidden = false;
    }
  }

  document.getElementById('open-extension-settings').addEventListener('click', async () => {
    try {
      await chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
    } catch {
      status.textContent = 'Open chrome://extensions and choose Details for Zig Markdown Viewer.';
      status.hidden = false;
    }
  });
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('focus', refresh);
  refresh();
})();

(() => {
  'use strict';

  const open = document.getElementById('open-markdown');
  const error = document.getElementById('open-error');
  const core = globalThis.ZigViewerApp.load();
  document.getElementById('try-sample').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('sample.html') });
  });

  open.addEventListener('click', async () => {
    error.hidden = true;
    open.disabled = true;
    try {
      const [app, registration] = await Promise.all([core, navigator.serviceWorker.getRegistration()]);
      const [handle] = await window.showOpenFilePicker(app.ui('picker', { language: 'markdown' }));
      // Chrome can dismiss the toolbar popup as soon as a new tab opens.
      // The worker can pass the handle by structured clone without storing it.
      registration.active.postMessage({ action: 'openPickedDocument', handle });
    } catch (cause) {
      if (cause.name !== 'AbortError') {
        error.textContent = 'Unable to open that file. Try Open in the Markdown editor.';
        error.hidden = false;
      }
    } finally {
      open.disabled = false;
    }
  });
})();
