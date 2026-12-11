(() => {
  'use strict';

  const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const packageRel = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const block = /^(P|H[1-6]|PRE|BLOCKQUOTE|OL|UL|TABLE|DIV|MAIN|HEADER|FOOTER|NAV|ASIDE|SECTION|ARTICLE|ADDRESS|DETAILS|SUMMARY|HR|DL|DT|DD|FIGURE|FIGCAPTION)$/;
  const heading = /^H[1-6]$/;
  const xml = value => value.replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '\ufffd')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const documentXml = (tag, body) => '<w:' + tag + ' xmlns:w="' + word + '" xmlns:r="' + rel + '">' + body + '</w:' + tag + '>';
  const relationship = (id, type, target, external = false) => '<Relationship Id="' + id + '" Type="' + rel + '/' + type +
    '" Target="' + xml(target) + '"' + (external ? ' TargetMode="External"' : '') + '/>';

  function styles() {
    const paragraphStyle = (id, name, rules) => '<w:style w:type="paragraph" w:styleId="' + id + '"><w:name w:val="' +
      name + '"/><w:basedOn w:val="Normal"/>' + rules + '</w:style>';
    let definitions = '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>';
    for (let level = 1; level <= 6; level++) {
      definitions += paragraphStyle('Heading' + level, 'heading ' + level, '<w:next w:val="Normal"/><w:qFormat/>' +
        '<w:pPr><w:keepNext/><w:spacing w:before="180" w:after="80"/><w:outlineLvl w:val="' + (level - 1) +
        '"/></w:pPr><w:rPr><w:b/><w:sz w:val="' + [36, 30, 26, 24, 22, 22][level - 1] + '"/></w:rPr>');
    }
    definitions += paragraphStyle('CodeBlock', 'Code Block', '<w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/></w:rPr>');
    return documentXml('styles', definitions);
  }

  // A Word numbering instance restarts independently for each HTML list.
  function numbering(instances) {
    let definitions = '';
    for (const [id, format] of ['bullet', 'decimal'].entries()) {
      definitions += '<w:abstractNum w:abstractNumId="' + id + '"><w:multiLevelType w:val="multilevel"/>';
      for (let level = 0; level < 9; level++) {
        const mark = format === 'bullet' ? '•' : '%' + (level + 1) + '.';
        definitions += '<w:lvl w:ilvl="' + level + '"><w:start w:val="1"/><w:numFmt w:val="' + format +
          '"/><w:lvlText w:val="' + mark + '"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="' +
          (360 * (level + 1)) + '" w:hanging="240"/></w:pPr></w:lvl>';
      }
      definitions += '</w:abstractNum>';
    }
    for (const [i, list] of instances.entries()) {
      definitions += '<w:num w:numId="' + (i + 1) + '"><w:abstractNumId w:val="' + Number(list.ordered) +
        '"/><w:lvlOverride w:ilvl="' + list.level + '"><w:startOverride w:val="' + list.start + '"/></w:lvlOverride></w:num>';
    }
    return documentXml('numbering', definitions);
  }

  // Word supports up to 63 grid columns. Unrepresentably wide HTML rows keep
  // all authored cells as consecutive editable rows without synthetic spans.
  function tableGrid(rows) {
    const limit = 63, layout = [], active = new Map();
    let groupEnd = 0;
    for (const [index, row] of rows.entries()) {
      if (index === groupEnd) {
        active.clear();
        while (groupEnd < rows.length && rows[groupEnd].parentElement === row.parentElement) groupEnd++;
      }
      const slots = [];
      for (const [column, span] of active) {
        if (index >= span.end) { active.delete(column); continue; }
        slots[column] = { width: span.width, merge: 'continue' };
        for (let offset = 1; offset < span.width; offset++) slots[column + offset] = null;
      }
      let column = 0;
      for (const cell of row.cells) {
        if (cell.hidden) continue;
        while (slots[column] !== undefined) column++;
        const width = cell.colSpan, end = Math.min(groupEnd, index + (cell.rowSpan || groupEnd - index));
        if (column + width > limit || slots.slice(column, column + width).some(slot => slot !== undefined)) {
          return rows.flatMap(row => {
            const values = [...row.cells].filter(cell => !cell.hidden).map(cell => ({ cell, width: 1 }));
            const chunks = [];
            for (let i = 0; i < values.length; i += limit) chunks.push({ row, slots: values.slice(i, i + limit) });
            return chunks;
          });
        }
        slots[column] = { cell, width, merge: end > index + 1 ? 'restart' : '' };
        if (end > index + 1) active.set(column, { width, end });
        for (let offset = 1; offset < width; offset++) slots[column + offset] = null;
        column += width;
      }
      if (slots.length) layout.push({ row, slots });
    }
    return layout;
  }

  // The caller provides only the inert, sanitized semantic HTML. The package
  // contains editable Word elements and never embeds HTML, scripts or remote media.
  function parts(fragment, baseUrl) {
    const links = new Map(), bookmarks = new Map(), lists = [];
    for (const node of fragment.querySelectorAll('[id]')) {
      if (!node.closest('[hidden]') && !bookmarks.has(node.id)) bookmarks.set(node.id, { index: bookmarks.size, node });
    }
    const claimed = new WeakSet();
    let pendingBookmarks = '';
    function bookmark(node) {
      const target = bookmarks.get(node.id);
      if (target?.node !== node || claimed.has(node)) return '';
      claimed.add(node);
      return '<w:bookmarkStart w:id="' + target.index + '" w:name="Anchor_' + target.index + '"/><w:bookmarkEnd w:id="' + target.index + '"/>';
    }

    function hyperLink(raw) {
      if (!raw) return '';
      if (raw.startsWith('#')) {
        let id = raw.slice(1);
        try { id = decodeURIComponent(id); } catch { /* Keep literal fragment. */ }
        const target = bookmarks.get(id);
        if (target) return { attribute: 'w:anchor="Anchor_' + target.index + '"' };
        raw = new URL(raw, baseUrl).href;
      }
      if (!links.has(raw)) links.set(raw, 'link' + (links.size + 1));
      return { attribute: 'r:id="' + links.get(raw) + '"' };
    }

    function inline(nodes, bold = false, literal = false) {
      const runs = [];
      function visit(node, marks, link, preserve) {
        if (node.nodeType === 3) {
          runs.push({ text: preserve ? node.data : node.data.replace(/[\t\n\f\r ]+/g, ' '), marks, link, preserve });
          return;
        }
        if (node.nodeType !== 1 || node.hidden) return;
        const anchor = bookmark(node);
        if (anchor) runs.push({ anchor });
        switch (node.tagName) {
          case 'BR': runs.push({ text: '\n', marks, link, preserve: true }); return;
          case 'IMG': {
            const src = node.getAttribute('src');
            const url = src && !src.startsWith('data:') ? src : '';
            runs.push({ text: node.alt || url, marks, link: link || hyperLink(url) });
            return;
          }
          case 'INPUT': if (node.type === 'checkbox') runs.push({ text: node.checked ? '☑' : '☐', marks, link }); return;
          case 'STRONG': case 'B': marks |= 1; break;
          case 'EM': case 'I': marks |= 2; break;
          case 'DEL': case 'S': case 'STRIKE': marks |= 4; break;
          case 'CODE': case 'KBD': case 'SAMP': marks |= 8; preserve = true; break;
          case 'U': marks |= 16; break;
          case 'SUP': marks = (marks & ~64) | 32; break;
          case 'SUB': marks = (marks & ~32) | 64; break;
          case 'A': link = hyperLink(node.getAttribute('href')); break;
        }
        for (const child of node.childNodes) visit(child, marks, link, preserve);
      }
      for (const node of nodes) visit(node, bold ? 1 : 0, '', literal);
      let output = '', previousSpace = true, currentLink = '';
      function changeLink(link) {
        if (link === currentLink) return;
        if (currentLink) output += '</w:hyperlink>';
        if (link) output += '<w:hyperlink ' + link.attribute + '>';
        currentLink = link;
      }
      for (const run of runs) {
        if (run.anchor) { changeLink(''); output += run.anchor; continue; }
        let text = run.text;
        if (!run.preserve && previousSpace) text = text.replace(/^ /, '');
        if (!text) continue;
        previousSpace = /[\n ]$/.test(text);
        // Keep mixed run boundaries, whitespace, tab stops, and hard line breaks in Word.
        const value = text.split(/(\r\n?|\n|\t)/).filter(Boolean).map(part =>
          part === '\t' ? '<w:tab/>' : /^[\r\n]/.test(part) ? '<w:br/>' : '<w:t xml:space="preserve">' + xml(part) + '</w:t>').join('');
        const properties = ((run.marks & 8) ? '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>' : '') +
          ((run.marks & 1) ? '<w:b/>' : '') + ((run.marks & 2) ? '<w:i/>' : '') + ((run.marks & 4) ? '<w:strike/>' : '') +
          (run.link ? '<w:color w:val="0563C1"/>' : '') + ((run.marks & 16) || run.link ? '<w:u w:val="single"/>' : '') +
          ((run.marks & 32) ? '<w:vertAlign w:val="superscript"/>' : (run.marks & 64) ? '<w:vertAlign w:val="subscript"/>' : '');
        changeLink(run.link);
        output += '<w:r>' + (properties ? '<w:rPr>' + properties + '</w:rPr>' : '') + value + '</w:r>';
      }
      changeLink('');
      return output;
    }

    function paragraph(body, context, style = '') {
      let props = style ? '<w:pStyle w:val="' + style + '"/>' : '';
      const item = context.item;
      if (item?.pending) {
        props += '<w:numPr><w:ilvl w:val="' + item.level + '"/><w:numId w:val="' + item.num + '"/></w:numPr>';
        item.pending = false;
      } else if (context.depth || context.quote) {
        props += '<w:ind w:left="' + (360 * (context.depth + context.quote)) + '"/>';
      }
      if (context.align) props += '<w:jc w:val="' + context.align + '"/>';
      body = pendingBookmarks + body;
      pendingBookmarks = '';
      return '<w:p>' + (props ? '<w:pPr>' + props + '</w:pPr>' : '') + body + '</w:p>';
    }

    function list(node, context) {
      const children = [...node.children].filter(item => item.tagName === 'LI' && !item.hidden);
      const ordered = node.tagName === 'OL', level = Math.min(8, context.depth);
      let start = ordered ? (node.reversed && !node.hasAttribute('start') ? children.length : node.start) : 1;
      let num = 0, result = '';
      for (const li of children) {
        if (!num || (ordered && (node.reversed || li.hasAttribute('value')))) {
          if (ordered && li.hasAttribute('value')) start = li.value;
          num = lists.push({ level, ordered, start });
        }
        const item = { pending: true, num, level };
        const nested = { ...context, depth: context.depth + 1, item };
        result += blocks(li, nested);
        if (item.pending) result += paragraph('', nested);
        start += node.reversed ? -1 : 1;
      }
      return result;
    }

    function table(node, context) {
      const rows = [...node.rows].filter(r => !r.hidden && !r.parentElement.hidden);
      const layout = tableGrid(rows);
      let columns = 0;
      for (const { slots } of layout) columns = Math.max(columns, slots.length);
      let result = node.caption && !node.caption.hidden ? blocks(node.caption, context) : '';
      if (!columns) return result;
      const border = side => '<w:' + side + ' w:val="single" w:sz="4" w:color="BFC5CA"/>';
      result += '<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>' +
        ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('') + '</w:tblBorders></w:tblPr>' +
        '<w:tblGrid>' + ('<w:gridCol w:w="' + Math.max(1, Math.floor(9000 / columns)) + '"/>').repeat(columns) + '</w:tblGrid>';
      for (const { row, slots } of layout) {
        pendingBookmarks += bookmark(row);
        const header = slots.some(slot => slot?.cell) && slots.every(slot => !slot?.cell || slot.cell.tagName === 'TH');
        result += '<w:tr>' + (header ? '<w:trPr><w:tblHeader/></w:trPr>' : '');
        for (let column = 0; column < columns; column++) {
          const slot = slots[column];
          if (slot === null) continue; // Previous cell covers this grid column.
          let props = '', content = '';
          if (slot?.width > 1) props += '<w:gridSpan w:val="' + slot.width + '"/>';
          if (slot?.merge) props += '<w:vMerge w:val="' + slot.merge + '"/>';
          if (slot?.cell) {
            const cell = slot.cell;
            const align = ['left', 'center', 'right'].includes(cell.style.textAlign) ? cell.style.textAlign : '';
            content = blocks(cell, { ...context, bold: cell.tagName === 'TH', item: null, align });
          }
          result += '<w:tc>' + (props ? '<w:tcPr>' + props + '</w:tcPr>' : '') + content +
            (!content || content.endsWith('</w:tbl>') ? '<w:p/>' : '') + '</w:tc>';
        }
        result += '</w:tr>';
      }
      return result + '</w:tbl>';
    }

    function blocks(parent, context) {
      pendingBookmarks += bookmark(parent);
      let result = '', pending = [];
      function flush() {
        const body = inline(pending, context.bold);
        if (body) result += paragraph(body, context);
        pending = [];
      }
      for (const node of parent.childNodes) {
        if (node.nodeType === 1 && node.hidden) continue;
        if (!block.test(node.nodeName)) { pending.push(node); continue; }
        flush();
        pendingBookmarks += bookmark(node);
        if (heading.test(node.tagName)) {
          result += paragraph(inline(node.childNodes, context.bold), context, 'Heading' + node.tagName[1]);
        } else if (node.tagName === 'P') {
          result += paragraph(inline(node.childNodes, context.bold), context);
        } else if (node.tagName === 'PRE') {
          // The fence renderer includes its terminating newline. Keep internal blank lines.
          const text = node.textContent.replace(/\r\n?/g, '\n').replace(/\n$/, '');
          result += paragraph(inline([node.ownerDocument.createTextNode(text)], false, true), context, 'CodeBlock');
        } else if (node.tagName === 'UL' || node.tagName === 'OL' || node.tagName === 'TABLE') {
          if (context.item?.pending) result += paragraph('', context);
          result += node.tagName === 'TABLE' ? table(node, context) : list(node, context);
        } else if (node.tagName === 'BLOCKQUOTE') {
          result += blocks(node, { ...context, quote: context.quote + 1 });
        } else {
          result += blocks(node, context);
        }
      }
      flush();
      return result;
    }

    const body = blocks(fragment, { depth: 0, quote: 0 }) + (pendingBookmarks ? paragraph('', {}) : '');
    let relationships = relationship('styles', 'styles', 'styles.xml') + relationship('numbering', 'numbering', 'numbering.xml');
    for (const [url, id] of links) relationships += relationship(id, 'hyperlink', url, true);
    return {
      document: documentXml('document', '<w:body>' + (body || '<w:p/>') + '<w:sectPr/></w:body>'),
      styles: styles(), numbering: numbering(lists),
      relationships: '<Relationships xmlns="' + packageRel + '">' + relationships + '</Relationships>',
    };
  }
  globalThis.ZigMarkdownDocx = Object.freeze({ parts, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
})();
