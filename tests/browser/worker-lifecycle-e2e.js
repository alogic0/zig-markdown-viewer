// Loaded only into the disposable Chromium test extension.
const lifecycleBoot = crypto.randomUUID();
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.action === 'testWorkerBoot') respond({ boot: lifecycleBoot });
});
