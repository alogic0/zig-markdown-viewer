(() => {
  'use strict';
  let app;
  function initialize(core) { app = core; }
  function buildHtml(options) { return app.call(9, options); }
  function downloadName(sourceUrl) {
    let name = '';
    try {
      const segment = new URL(sourceUrl).pathname.split('/').filter(Boolean).pop();
      if (segment) name = decodeURIComponent(segment);
    } catch { /* The core supplies the fallback for malformed URLs. */ }
    return app.call(10, { name });
  }
  const api = Object.freeze({ initialize, buildHtml, downloadName });
  globalThis.ZigMarkdownStandalone = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})();
