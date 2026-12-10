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
