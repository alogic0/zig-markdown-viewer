(() => {
  'use strict';
  let app;
  const namespace = 'http://www.w3.org/1998/Math/MathML';
  function initialize(core) { app = core; }
  function allowsElement(name, namespace, attributes, root) {
    return app.call(12, { name, namespace, attributes, root });
  }
  function allowsTree(element) { return globalThis.ZigMarkdownSanitizer.check('math_tree', element); }
  const api = Object.freeze({ initialize, namespace, allowsElement, allowsTree });
  globalThis.ZigMarkdownMathMlPolicy = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})();
