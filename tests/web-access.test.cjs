'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const manifest = require('../extension/manifest.json');

function browser() {
  const events = {};
  const event = key => ({ addListener: listener => { events[key] = listener; } });
  const registrations = new Map();
  const chrome = {
    permissions: {
      origins: ['file:///*'],
      getAll: async () => ({ origins: chrome.permissions.origins }),
      onAdded: event('grant'), onRemoved: event('revoke'),
    },
    tabs: { query: async () => [] },
    runtime: { getManifest: () => manifest, onStartup: event('startup'), onInstalled: event('install') },
    scripting: {
      getRegisteredContentScripts: async ({ ids }) => ids.map(id => registrations.get(id)).filter(Boolean),
      registerContentScripts: async ([item]) => registrations.set(item.id, item),
      updateContentScripts: async ([item]) => registrations.set(item.id, item),
      unregisterContentScripts: async ({ ids }) => ids.forEach(id => registrations.delete(id)),
    },
  };
  const context = vm.createContext({ chrome, URL, console });
  vm.runInContext(fs.readFileSync('extension/js/web-access.js', 'utf8'), context);
  return { web: context.ZigWebAccess, events, registrations, chrome };
}

test('only files have mandatory access and sites match a single scheme and hostname', () => {
  const { web } = browser();
  assert.deepEqual(manifest.host_permissions, ['file:///*']);
  assert.deepEqual(manifest.optional_host_permissions, Array.from(web.allSites));
  for (const { matches } of manifest.content_scripts) assert.ok(matches.every(m => m.startsWith('file://')));
  assert.equal(web.sitePattern('https://docs.example:8443/intro.md?raw=1'), 'https://docs.example/*');
  assert.equal(web.sitePattern('chrome://extensions/'), null);
  assert.equal(web.sitePattern(undefined), null);
  assert.equal(web.covers(['https://docs.example/*'], 'http://docs.example/a.md'), false);
  assert.equal(web.covers(['https://docs.example/*'], 'https://other.docs.example/a.md'), false);
  assert.equal(web.covers(web.allSites, 'https://example.org/a.md'), true);
});

test('registration mirrors grants, preserves Markdown paths and removes stale scripts', async () => {
  const { web, chrome, registrations, events } = browser();
  const flush = () => new Promise(resolve => setImmediate(resolve));
  web.listen();
  await flush();
  assert.equal(registrations.size, 0);
  const site = 'https://docs.example/*';
  chrome.permissions.origins.push(site);
  events.grant({ origins: [site] });
  await flush();
  const first = registrations.get('markdown-web');
  assert.deepEqual(first.js, manifest.content_scripts[0].js);
  assert.ok(first.matches.includes('https://docs.example/*.md'));
  assert.ok(first.matches.includes('https://docs.example/*.MDX?*'));
  assert.ok(first.matches.every(m => m.startsWith('https://docs.example/*.')));
  chrome.permissions.origins = Array.from(web.allSites);
  events.grant({ origins: web.allSites });
  await flush();
  assert.equal(registrations.size, 1);
  assert.equal(registrations.get('markdown-web').matches.length, first.matches.length * 2);
  chrome.permissions.origins = ['file:///*'];
  events.revoke();
  await flush();
  assert.equal(registrations.size, 0);
  registrations.set(first.id, first);
  events.startup();
  await flush();
  assert.equal(registrations.size, 0);
});
