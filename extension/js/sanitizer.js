(() => {
  'use strict';
  let app;
  function initialize(core) {
    app = core;
    globalThis.ZigMarkdownMathMlPolicy.initialize(core);
    globalThis.ZigMarkdownHtmlMathPolicy.initialize(core);
  }
  // IDs are array indexes and live only during this synchronous parse/validate/apply.
  // Iterative traversal bounds work before encoding; Zig also checks tree limits.
  function snapshot(root, baseUrl) {
    const nodes = [], references = [];
    const stack = root.nodeType === 1 ? [[root, -1, 0]] : [...root.childNodes].reverse().map(node => [node, -1, 0]);
    const base = baseUrl ? new URL(baseUrl) : null;
    while (stack.length) {
      const [node, parent, depth] = stack.pop();
      if (nodes.length >= 100000 || depth > 256 || (node.attributes?.length || 0) > 256) throw new Error('Document tree exceeds validation limits.');
      const record = { parent, kind: node.nodeType };
      if (node.nodeType === 1) {
        Object.assign(record, { name: node.localName, namespace: node.namespaceURI || '',
          attributes: [...node.attributes].map(a => [a.name, a.value]), inputType: node.type || '', disabled: node.disabled || false });
        const raw = node.getAttribute(node.tagName === 'A' ? 'href' : 'src');
        if (base && raw && (node.tagName === 'A' || node.tagName === 'IMG')) {
          try {
            const url = new URL(raw, base);
            record.url = { valid: true, protocol: url.protocol, href: url.href, crossOrigin: url.origin !== base.origin };
          } catch { record.url = { valid: false }; }
        }
      } else record.text = node.nodeValue || '';
      const id = nodes.length;
      nodes.push(record);
      references.push(node);
      for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push([node.childNodes[i], id, depth + 1]);
    }
    return { nodes, references };
  }
  function check(mode, root) { return app.call(11, { mode, nodes: snapshot(root).nodes }); }
  function sanitize(html, baseUrl) {
    const template = document.createElement('template');
    template.innerHTML = html;
    const { nodes, references } = snapshot(template.content, baseUrl);
    const mutations = app.call(11, { nodes });
    for (const mutation of mutations) {
      const node = references[mutation.id];
      if (mutation.remove) node.remove();
      else for (const attribute of mutation.attributes) {
        if (attribute.value === null) node.removeAttribute(attribute.name);
        else node.setAttribute(attribute.name, attribute.value);
      }
    }
    return template.content;
  }
  globalThis.ZigMarkdownSanitizer = Object.freeze({ initialize, sanitize, check });
})();
