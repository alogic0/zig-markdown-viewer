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
    document.title = 'Shell viewer E2E PASS';
  } catch (error) {
    document.title = `Shell viewer E2E FAIL: ${error.message}`;
    console.error(error);
  }
})();
