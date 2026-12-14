// Browser permissions are the source of truth. Never keep a second list of
// granted hosts in settings that can get out of sync with Chrome's controls.
(() => {
  'use strict';

  const scriptId = 'markdown-web';
  const isWeb = origin => /^https?:\/\//.test(origin);
  const allSites = ['http://*/*', 'https://*/*'];

  function sitePattern(url) {
    if (!url || !isWeb(url)) return null;
    const parsed = new URL(url);
    // Chrome host permissions cover every port for this scheme and host.
    return parsed.protocol + '//' + parsed.hostname + '/*';
  }

  async function grants() {
    const { origins } = await chrome.permissions.getAll();
    return origins.filter(isWeb).sort();
  }

  function markdownScript() {
    return chrome.runtime.getManifest().content_scripts.find(item => item.js.includes('js/content.js'));
  }

  async function reconcile() {
    const origins = await grants();
    const ids = [scriptId];
    const [previous] = await chrome.scripting.getRegisteredContentScripts({ ids });
    if (!origins.length) {
      if (previous) await chrome.scripting.unregisterContentScripts({ ids });
      return;
    }
    const local = markdownScript();
    const paths = local.matches.map(pattern => pattern.slice(pattern.indexOf('/', 'file://'.length)));
    const matches = origins.flatMap(origin => paths.map(path => origin.slice(0, -2) + path));
    const script = { id: scriptId, js: local.js, matches, runAt: local.run_at, persistAcrossSessions: true };
    if (previous) await chrome.scripting.updateContentScripts([script]);
    else await chrome.scripting.registerContentScripts([script]);
  }

  function listen() {
    let pending = Promise.resolve();
    function update() {
      pending = pending.then(reconcile).catch(error => console.error('Unable to update Markdown site access:', error));
    }
    chrome.permissions.onAdded.addListener(({ origins = [] }) => {
      if (!origins.some(isWeb)) return;
      update();
      // The native permission dialog can close the popup before request() resolves.
      // Render the approved document from the worker without reloading the site.
      viewGrantedTab(origins).catch(error => console.warn('Unable to show the current document:', error));
    });
    chrome.permissions.onRemoved.addListener(update);
    chrome.runtime.onInstalled.addListener(update);
    chrome.runtime.onStartup.addListener(update);
    update();
  }

  function covers(origins, url) {
    const pattern = sitePattern(url);
    return !!pattern && (origins.includes(pattern) || origins.includes(new URL(url).protocol + '//*/*'));
  }

  function isMarkdownLink(app, url) {
    return !!sitePattern(url) && app.ui('markdownDocument', {
      pathname: new URL(url).pathname, contentType: 'text/plain',
    }) === 'markdown';
  }

  async function viewGrantedTab(origins) {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!covers(origins, tab?.url)) return;
    const app = await globalThis.ZigViewerApp.load();
    if (isMarkdownLink(app, tab.url)) await view(tab);
  }

  async function view(tab) {
    const target = { tabId: tab.id };
    const [page] = await chrome.scripting.executeScript({
      target,
      func: () => ({ url: location.href, type: document.contentType, started: !!globalThis.zigMarkdownStarted }),
    });
    if (page.result.url !== tab.url) throw Error('The current tab changed. Reopen the popup.');
    if (page.result.started) return true;
    const app = await globalThis.ZigViewerApp.load();
    if (app.ui('markdownDocument', { pathname: new URL(tab.url).pathname, contentType: page.result.type }) !== 'markdown') {
      return false;
    }
    await chrome.scripting.executeScript({
      target: { tabId: tab.id, documentIds: [page.documentId] }, files: markdownScript().js,
    });
    return true;
  }

  globalThis.ZigWebAccess = { allSites, sitePattern, covers, isMarkdownLink, grants, listen, view };
})();
