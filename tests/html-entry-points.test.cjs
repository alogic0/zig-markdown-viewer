'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const { App } = require('../extension/js/app.js');

test('worker install, upgrade and restart entry points', async t => {
  const menus = new Map();
  const rules = new Map(Array.from({ length: 11 }, (_, i) => [1001 + i, { id: 1001 + i }]));
  let enabled = true;
  let fileAccess = false;
  const createdTabs = [];
  let sourceUrl = 'file:///tmp/My%20page.HtM?view=1#heading';
  async function startWorker() {
    const { instance } = await WebAssembly.instantiate(fs.readFileSync('zig-out/extension/app.wasm'), {});
    const app = new App(instance);
    const listeners = {};
    const event = key => ({ addListener: listener => { listeners[key] = listener; } });
    const chrome = {
      extension: { isAllowedFileSchemeAccess: async () => fileAccess },
      runtime: { getURL: path => `chrome-extension://test/${path}`, onInstalled: event('installed'), onStartup: event('startup'), onMessage: event('message') },
      contextMenus: { onClicked: event('clicked'), removeAll: async () => menus.clear(), create: (item, callback) => { menus.set(item.id, item); callback(); } },
      storage: { local: { get: async defaults => ({ ...defaults, enabled }), remove: () => {} }, onChanged: event('storage') },
      declarativeNetRequest: {
        getDynamicRules: async () => [...rules.values()],
        updateDynamicRules: async ({ removeRuleIds, addRules }) => {
          for (const id of removeRuleIds) rules.delete(id);
          for (const rule of addRules) rules.set(rule.id, rule);
        },
      },
      tabs: { onRemoved: event('tabRemoved'), get: async id => ({ id, url: sourceUrl }), create: async tab => { createdTabs.push(tab); return { id: 101 }; } },
    };
    const context = vm.createContext({ self: { addEventListener() {} }, chrome, URL, console, ZigViewerApp: { load: async () => app },
      ZigWebAccess: { listen() {} }, ZigSourceLanguages: { initialize: () => {}, shellRedirectRule: () => ({ id: 1001 }) }, importScripts: () => {} });
    vm.runInContext(fs.readFileSync('extension/js/browser.js', 'utf8'), context);
    vm.runInContext(fs.readFileSync('extension/js/background.js', 'utf8'), context);
    return listeners;
  }
  const flush = () => new Promise(resolve => setImmediate(resolve));
  let worker = await startWorker();
  worker.installed({ reason: 'update' });
  await flush();
  assert.equal(createdTabs.length, 0, 'an update opened the welcome page');
  assert.equal(menus.size, 1);
  assert.deepEqual([...rules.keys()], [1001], 'upgrade retained obsolete source redirects');
  assert.ok(menus.get('edit-local-html').documentUrlPatterns.includes('file:///*.HtM?*'));
  rules.set(1008, { id: 1008 });
  enabled = false;
  worker = await startWorker(); // No onInstalled event on ordinary wake-up.
  await flush();
  assert.equal(rules.size, 0, 'disabled viewer retained legacy redirects after restart');
  enabled = true;
  worker.storage({ enabled: { newValue: true } }, 'local');
  await flush();
  assert.deepEqual([...rules.keys()], [1001]);
  worker.clicked({ menuItemId: 'edit-local-html', linkUrl: 'https://wrong.test/' }, { id: 42 });
  await flush();
  assert.equal(createdTabs.length, 1);
  const editor = new URL(createdTabs[0].url);
  assert.equal(editor.searchParams.get('url'), sourceUrl);
  assert.equal(editor.searchParams.get('returnTab'), '42');
  assert.equal(menus.size, 1);
  for (const url of ['https://example.test/page.html', 'file:///tmp/page.md', 'file:///tmp/page.html.bak']) {
    sourceUrl = url;
    worker.clicked({ menuItemId: 'edit-local-html', pageUrl: 'file:///tmp/old.html' }, { id: 42 });
    await flush();
  }
  assert.equal(createdTabs.length, 1, 'stale menu click opened an unsupported current tab');
  sourceUrl = 'file:///tmp/popup.html';
  const result = await new Promise(resolve => worker.message({ action: 'openLocalHtmlEditor', returnTabId: 73 }, {}, resolve));
  assert.equal(result.ok, true);
  assert.equal(new URL(createdTabs[1].url).searchParams.get('returnTab'), '73');

  await t.test('fresh install opens the welcome page only when file access is disabled', async () => {
    createdTabs.length = 0;
    worker.installed({ reason: 'install' });
    await flush();
    assert.deepEqual(createdTabs.map(tab => tab.url), ['chrome-extension://test/welcome.html']);

    createdTabs.length = 0;
    fileAccess = true;
    worker.installed({ reason: 'install' });
    await flush();
    assert.equal(createdTabs.length, 0);
  });
});
