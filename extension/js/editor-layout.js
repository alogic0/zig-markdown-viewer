(() => {
  'use strict';

  // Resolve a textarea UTF-16 offset against the text in its highlight layer.
  // Adjacent cursor movements and ordered occurrence ranges share a traversal.
  function textLocator(root) {
    let walker, node, start;
    return offset => {
      if (!node?.isConnected) {
        walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        node = walker.nextNode();
        start = 0;
      }
      while (node && offset < start) {
        node = walker.previousNode();
        if (node) start -= node.length;
      }
      while (node && offset > start + node.length) {
        start += node.length;
        node = walker.nextNode();
      }
      return node ? [node, offset - start] : [root, root.childNodes.length];
    };
  }

  globalThis.ZigEditorLayout = Object.freeze({ textLocator });
})();
