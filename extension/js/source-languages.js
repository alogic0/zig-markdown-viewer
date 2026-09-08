(() => {
  'use strict';
  let app;
  function fileName(url) {
    try {
      const path = new URL(url).pathname;
      const encoded = path.slice(path.lastIndexOf('/') + 1);
      try {
        return decodeURIComponent(encoded);
      } catch {
        return encoded;
      }
    } catch {
      return '';
    }
  }

  function languageForUrl(url) {
    try { return app.language(new URL(url).protocol, fileName(url)); }
    catch { return null; }
  }
  function shellRedirectRule(id, destination) { return app.redirect(id, destination); }
  globalThis.ZigSourceLanguages = Object.freeze({
    initialize: instance => { app = instance; }, fileName, languageForUrl, shellRedirectRule,
  });
  if (typeof module === 'object' && module.exports) module.exports = globalThis.ZigSourceLanguages;
})();
