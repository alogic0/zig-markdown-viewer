// Loaded only into the disposable Chromium test extension.
const lifecycleBoot = crypto.randomUUID();
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.action === 'testWorkerBoot') respond({ boot: lifecycleBoot });
  if (message?.action === 'testHtmlMenu') {
    chrome.contextMenus.update('edit-local-html', { title: 'Edit with Zig Markdown Viewer' })
      .then(() => respond({ ok: true }), error => respond({ ok: false, error: String(error) }));
    return true;
  }
});
