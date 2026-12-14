(() => {
  'use strict';
  let app;
  function initialize(core) { app = core; }
  function buildHtml(options) { return app.call(9, options); }
  // The inert, sanitized fragment contains document content only. Read its DOM
  // semantics without relying on browser selection, current view or CSS layout.
  function plainText(fragment) {
    const block = /^(?:P|H[1-6]|PRE|BLOCKQUOTE|OL|UL|TABLE|DIV|MAIN|HEADER|FOOTER|NAV|ASIDE|SECTION|ARTICLE|ADDRESS|DETAILS|SUMMARY|HR|DL|DT|DD|FIGURE|FIGCAPTION)$/;

    function inline(node) {
      if (node.nodeType === 3) {
        const text = node.data.replace(/[\t\n\f\r ]+/g, ' ');
        return node.previousSibling?.nodeName === 'BR' ? text.replace(/^ /, '') : text;
      }
      if (node.nodeType !== 1 || node.hidden) return '';
      const children = () => Array.from(node.childNodes, inline).join('');
      switch (node.tagName) {
        case 'BR': return '\n';
        case 'CODE': return node.textContent;
        case 'INPUT': return node.type === 'checkbox' ? (node.checked ? '☑' : '☐') : '';
        case 'IMG':
        case 'A': {
          const image = node.tagName === 'IMG';
          const label = image ? node.alt : children();
          if (node.hasAttribute('data-footnote-ref')) return '[' + label + ']';
          const url = node.getAttribute(image ? 'src' : 'href');
          if (!url || url.startsWith('data:') || url === label) return label;
          if (URL.canParse(label) && new URL(label).href === url) return label;
          return label ? label + ' (' + url + ')' : url;
        }
        default: return children();
      }
    }

    function blocks(parent, separator = '\n\n') {
      const parts = [];
      let run = '';
      function flush() {
        const prose = run.trim();
        if (prose) parts.push(prose);
        run = '';
      }
      for (const node of parent.childNodes) {
        if (node.nodeType !== 1 || !block.test(node.tagName)) {
          run += inline(node);
          continue;
        }
        if (node.hidden) continue;
        flush();
        const value = blockText(node);
        if (value) parts.push(value);
      }
      flush();
      return parts.join(separator);
    }

    function blockText(node) {
      switch (node.tagName) {
        case 'PRE': return node.textContent.replace(/\r\n?/g, '\n').replace(/\n$/, '');
        case 'HR': return '';
        case 'TABLE': {
          const lines = [];
          if (node.caption && !node.caption.hidden) lines.push(blocks(node.caption));
          for (const row of node.rows) {
            if (row.hidden || row.parentElement.hidden) continue;
            lines.push(Array.from(row.cells).filter(cell => !cell.hidden).map(cell => blocks(cell)).join('\t'));
          }
          return lines.join('\n');
        }
        case 'OL':
        case 'UL': {
          const items = Array.from(node.children).filter(item => item.tagName === 'LI' && !item.hidden);
          let number = node.reversed && !node.hasAttribute('start') ? items.length : node.start;
          return items.map(item => {
            let marker = '• ';
            if (node.tagName === 'OL') {
              if (item.hasAttribute('value')) number = item.value;
              marker = number + '. ';
              number += node.reversed ? -1 : 1;
            }
            const content = blocks(item, '\n').replace(/\n(?=.)/g, '\n' + ' '.repeat(marker.length));
            return marker + content;
          }).join('\n');
        }
        default: return blocks(node);
      }
    }
    const text = blocks(fragment);
    return text ? text + '\n' : '';
  }
  function downloadName(sourceUrl, format = 'html') {
    let name = '';
    try {
      const segment = new URL(sourceUrl).pathname.split('/').filter(Boolean).pop();
      if (segment) name = decodeURIComponent(segment);
    } catch { /* The core supplies the fallback for malformed URLs. */ }
    return app.call(10, { name, format });
  }
  const api = Object.freeze({ initialize, buildHtml, downloadName, plainText });
  globalThis.ZigMarkdownStandalone = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})();
