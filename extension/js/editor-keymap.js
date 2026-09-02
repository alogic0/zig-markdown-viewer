(function (root, factory) {
  const keymap = factory();
  if (typeof module === 'object' && module.exports) module.exports = keymap;
  root.ZigMarkdownEditorKeymap = keymap;
})(typeof globalThis === 'object' ? globalThis : this, () => {
  'use strict';

  function lineStart(source, offset) {
    return source.lastIndexOf('\n', Math.max(0, offset) - 1) + 1;
  }

  function lineEnd(source, offset) {
    const end = source.indexOf('\n', Math.max(0, offset));
    return end === -1 ? source.length : end;
  }

  function vertical(source, offset, direction) {
    const start = lineStart(source, offset);
    const column = offset - start;
    if (direction < 0) {
      if (start === 0) return 0;
      const previousEnd = start - 1;
      const previousStart = lineStart(source, previousEnd);
      return Math.min(previousStart + column, previousEnd);
    }

    const end = lineEnd(source, offset);
    if (end === source.length) return source.length;
    const nextStart = end + 1;
    return Math.min(nextStart + column, lineEnd(source, nextStart));
  }

  function isWordAt(source, offset) {
    const scalar = source.codePointAt(offset);
    return scalar !== undefined && /[\p{L}\p{N}_]/u.test(String.fromCodePoint(scalar));
  }

  function nextScalar(source, offset) {
    const scalar = source.codePointAt(offset);
    return Math.min(source.length, offset + (scalar !== undefined && scalar > 0xffff ? 2 : 1));
  }

  function previousScalar(source, offset) {
    if (offset <= 0) return 0;
    const last = source.charCodeAt(offset - 1);
    if (last >= 0xdc00 && last <= 0xdfff && offset >= 2) {
      const first = source.charCodeAt(offset - 2);
      if (first >= 0xd800 && first <= 0xdbff) return offset - 2;
    }
    return offset - 1;
  }

  function wordForward(source, offset) {
    let cursor = Math.min(offset, source.length);
    while (cursor < source.length && isWordAt(source, cursor)) cursor = nextScalar(source, cursor);
    while (cursor < source.length && !isWordAt(source, cursor)) cursor = nextScalar(source, cursor);
    return cursor;
  }

  function wordBackward(source, offset) {
    let cursor = previousScalar(source, offset);
    while (cursor > 0 && !isWordAt(source, cursor)) cursor = previousScalar(source, cursor);
    while (cursor > 0) {
      const previous = previousScalar(source, cursor);
      if (!isWordAt(source, previous)) break;
      cursor = previous;
    }
    return cursor;
  }

  function heading(source, offset, direction) {
    const offsets = [];
    const pattern = /^#{1,6}[ \t]+/gm;
    for (const match of source.matchAll(pattern)) offsets.push(match.index);
    if (direction < 0) {
      for (let index = offsets.length - 1; index >= 0; index -= 1) {
        if (offsets[index] < offset) return offsets[index];
      }
      return 0;
    }
    return offsets.find(candidate => candidate > offset) ?? source.length;
  }

  function move(source, offset, command) {
    const cursor = Math.max(0, Math.min(offset, source.length));
    switch (command) {
      case 'left': return previousScalar(source, cursor);
      case 'right': return nextScalar(source, cursor);
      case 'up': return vertical(source, cursor, -1);
      case 'down': return vertical(source, cursor, 1);
      case 'line-start': return lineStart(source, cursor);
      case 'line-end': return lineEnd(source, cursor);
      case 'word-forward': return wordForward(source, cursor);
      case 'word-backward': return wordBackward(source, cursor);
      case 'document-start': return 0;
      case 'document-end': return source.length;
      case 'heading-previous': return heading(source, cursor, -1);
      case 'heading-next': return heading(source, cursor, 1);
      default: return cursor;
    }
  }

  return Object.freeze({ move });
});
