(() => {
  'use strict';
  let app;
  const namespace = 'http://www.w3.org/1999/xhtml';
  function initialize(core) { app = core; }
  function allowsElement(name, namespace, attributes, root) {
    return app.call(13, { name, namespace, attributes, root });
  }
  function allowsTree(element) { return globalThis.ZigMarkdownSanitizer.check('visual_tree', element); }
  function allowsGlyphText(text) { return typeof text === 'string' && app.call(14, { text }); }
  function allowsStyle(element) {
    return element.closest('.zig-math-composite') !== null && allowsElement(element.localName, element.namespaceURI,
      [...element.attributes].map(a => [a.name, a.value]), element.classList.contains('zig-math-html'));
  }
  const api = Object.freeze({ initialize, namespace, allowsElement, allowsTree, allowsGlyphText, allowsStyle });
  globalThis.ZigMarkdownHtmlMathPolicy = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})();
