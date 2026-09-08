(async () => {
  const wait = () => new Promise(resolve => setTimeout(resolve, 25));
  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }
  try {
    for (let attempt = 0; !document.title.startsWith('sample.SH ·') && attempt < 200; attempt++) {
      await wait();
    }
    const content = document.querySelector('#zig-md-document');
    assert(content?.querySelector('code')?.textContent === '#!/bin/sh\nprintf "Shell viewer fixture\\n"\n', 'shell source differs');
    assert(content.querySelector('span'), 'shell syntax was not highlighted');
    assert(document.querySelector('#zig-source-language').textContent === 'bash', 'wrong language');
    assert(document.querySelector('#zig-source-location').textContent === location.hash.slice(1), 'original URL lost');
    let values;
    for (let attempt = 0; attempt < 200; attempt++) {
      values = await chrome.storage.local.get({ recentDocuments: [] });
      if (values.recentDocuments[0]?.url === location.hash.slice(1)) break;
      await wait();
    }
    assert(values.recentDocuments[0]?.url === location.hash.slice(1), 'recent file has viewer URL');
    await Promise.all(Array.from({ length: 10 }, (_, index) => chrome.runtime.sendMessage({
      action: 'recentVisit',
      current: { url: `file:///tmp/concurrent-${index}.md`, title: `Concurrent ${index}`, visitedAt: index },
    })));
    const concurrent = (await chrome.storage.local.get({ recentDocuments: [] })).recentDocuments;
    assert(concurrent.filter(item => item.title.startsWith('Concurrent ')).length === 10,
      'concurrent recent visits overwrote one another');

    for (const setting of ['sourceViewer', 'enabled']) {
      await chrome.storage.local.set({ [setting]: false });
      for (let attempt = 0; attempt < 200; attempt++) {
        if (!(await chrome.declarativeNetRequest.getDynamicRules()).length) break;
        await wait();
      }
      assert(!(await chrome.declarativeNetRequest.getDynamicRules()).length, `${setting} left redirect enabled`);
      assert(document.querySelector('body > pre')?.textContent.includes('Shell viewer fixture'), 'raw source missing');
      await chrome.storage.local.set({ [setting]: true });
      for (let attempt = 0; attempt < 200; attempt++) {
        if ((await chrome.declarativeNetRequest.getDynamicRules()).length &&
            document.querySelector('#zig-md-document span')) break;
        await wait();
      }
      assert((await chrome.declarativeNetRequest.getDynamicRules()).length === 1, 'redirect was not restored');
      assert(document.querySelector('#zig-md-document span'), 'viewer was not restored');
    }
    const popup = document.createElement('iframe');
    popup.src = chrome.runtime.getURL('popup.html');
    document.body.append(popup);
    for (let attempt = 0; attempt < 200; attempt++) {
      if (popup.contentDocument?.querySelectorAll('.recent-item').length) break;
      await wait();
    }
    const popupDocument = popup.contentDocument;
    assert(popupDocument.querySelectorAll('.recent-item').length >= 10, 'popup did not initialize recent documents');
    const size = popupDocument.getElementById('fontSize');
    size.value = '18';
    size.dispatchEvent(new popup.contentWindow.Event('input', { bubbles: true }));
    for (let attempt = 0; (await chrome.storage.local.get('fontSize')).fontSize !== 18 && attempt < 200; attempt++) await wait();
    assert((await chrome.storage.local.get('fontSize')).fontSize === 18, 'popup setting was not persisted');
    assert(popupDocument.getElementById('fontSize-output').textContent === '18px', 'popup output did not use validated setting');
    const search = popupDocument.getElementById('recent-search');
    search.value = 'Concurrent 3';
    search.dispatchEvent(new popup.contentWindow.Event('input', { bubbles: true }));
    for (let attempt = 0; popupDocument.querySelectorAll('.recent-item').length !== 1 && attempt < 200; attempt++) await wait();
    assert(popupDocument.querySelectorAll('.recent-item').length === 1, 'popup filtering failed');
    assert(popupDocument.querySelector('.recent-item strong').textContent === 'Concurrent 3', 'popup selected wrong recent item');
    popupDocument.getElementById('clear-recent').click();
    for (let attempt = 0; !popupDocument.querySelector('#recent-list .empty') && attempt < 200; attempt++) await wait();
    assert(popupDocument.querySelector('#recent-list .empty'), 'popup clear did not update');
    assert((await chrome.storage.local.get('recentDocuments')).recentDocuments.length === 0, 'coordinated recent clear failed');
    popup.remove();
    const previousBoot = (await chrome.runtime.sendMessage({ action: 'testWorkerBoot' })).boot;
    document.title = 'Shell worker restart READY';
    let newBoot = previousBoot;
    for (let attempt = 0; newBoot === previousBoot && attempt < 200; attempt++) {
      await wait();
      try { newBoot = (await chrome.runtime.sendMessage({ action: 'testWorkerBoot' }))?.boot || previousBoot; }
      catch { /* Chrome is stopping and restarting the worker. */ }
    }
    assert(newBoot !== previousBoot, 'service worker did not restart');
    const visited = await chrome.runtime.sendMessage({ action: 'recentVisit', current: { url: 'file:///tmp/restarted.md', title: 'After restart', visitedAt: Date.now() } });
    assert(visited?.ok, 'restarted worker did not handle application effect');
    assert((await chrome.storage.local.get('recentDocuments')).recentDocuments[0].title === 'After restart', 'restarted worker lost storage coordination');
    document.title = 'Shell viewer E2E PASS';
  } catch (error) {
    document.title = `Shell viewer E2E FAIL: ${error.message}`;
    console.error(error);
  }
})();
