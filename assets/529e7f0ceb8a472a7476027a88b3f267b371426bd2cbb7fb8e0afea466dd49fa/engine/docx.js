(() => {
  'use strict';

  // Read only the inert, sanitized tree. Browser properties supply normalized
  // values and HTML table order. Word formatting and packaging live in Zig.
  function snapshot(fragment, baseUrl) {
    const fields = ['W1'];
    function visit(node, firstRow = false) {
      if (node.nodeType === 3) { fields.push('#', node.data); return; }
      if (node.nodeType !== 1 || node.hidden) return;
      fields.push(node.tagName, node.id);
      switch (node.tagName) {
        case 'A': {
          let href = node.getAttribute('href') || '', id = '';
          if (href.startsWith('#')) {
            id = href.slice(1);
            try { id = decodeURIComponent(id); } catch { /* Keep literal fragment. */ }
            href = new URL(href, baseUrl).href;
          }
          fields.push(href, id);
          break;
        }
        case 'IMG': fields.push(node.getAttribute('src') || '', node.alt); break;
        case 'INPUT': fields.push(node.type === 'checkbox' ? Number(node.checked) : ''); break;
        case 'OL': fields.push(node.hasAttribute('start') ? node.start : '', Number(node.reversed)); break;
        case 'LI': fields.push(node.hasAttribute('value') ? node.value : ''); break;
        case 'TH': case 'TD': fields.push(node.colSpan, node.rowSpan, node.style.textAlign); break;
        case 'TR': fields.push(Number(firstRow)); break;
      }
      if (node.tagName === 'TABLE') {
        if (node.caption) visit(node.caption);
        let group;
        for (const row of node.rows) {
          if (row.hidden || row.parentElement.hidden) continue;
          visit(row, group !== row.parentElement);
          group = row.parentElement;
        }
      } else if (node.tagName === 'PRE') {
        fields.push(node.textContent);
      } else {
        for (const child of node.tagName === 'TR' ? node.cells : node.childNodes) visit(child);
      }
      fields.push(''); // end of children
    }
    for (const child of fragment.childNodes) visit(child);
    fields.push('');
    return fields.map(value => String(value).replaceAll('\0', '\ufffd')).join('\0');
  }
  globalThis.ZigMarkdownDocx = Object.freeze({ snapshot, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
})();
