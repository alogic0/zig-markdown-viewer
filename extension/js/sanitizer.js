(() => {
  'use strict';

  function sanitize(html, baseUrl) {
    const template = document.createElement('template');
    template.innerHTML = html;
    for (const composite of [...template.content.querySelectorAll('.zig-math-composite')]) {
      const semantic = composite.children[1];
      if (!globalThis.ZigMarkdownHtmlMathPolicy.allowsTree(composite) ||
          !semantic || !globalThis.ZigMarkdownMathMlPolicy.allowsTree(semantic)) composite.remove();
    }
    for (const root of [...template.content.querySelectorAll('math')]) {
      if (!globalThis.ZigMarkdownMathMlPolicy.allowsTree(root)) root.remove();
    }
    template.content
      .querySelectorAll('script,style,iframe,frame,frameset,object,embed,applet,base,meta,link,form,svg,audio,video,source,track')
      .forEach(element => element.remove());

    const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_ELEMENT);
    const elements = [];
    while (walker.nextNode()) elements.push(walker.currentNode);

    for (const element of elements) {
      for (const attribute of [...element.attributes]) {
        const name = attribute.name.toLowerCase();
        if (
          name.startsWith('on') ||
          ['srcdoc', 'formaction', 'xlink:href', 'srcset', 'ping', 'autofocus', 'contenteditable'].includes(name)
        ) {
          element.removeAttribute(attribute.name);
          continue;
        }
        if (name === 'style' &&
            !globalThis.ZigMarkdownHtmlMathPolicy.allowsStyle(element) &&
            !/^\s*text-align\s*:\s*(left|center|right)\s*;?\s*$/i.test(attribute.value)) {
          element.removeAttribute(attribute.name);
        }
      }

      if (element.tagName === 'INPUT') {
        const safeTask = element.type === 'checkbox' && element.disabled;
        if (!safeTask) element.remove();
      }
      if (element.tagName === 'A') secureUrl(element, 'href', true, baseUrl);
      if (element.tagName === 'IMG') secureUrl(element, 'src', false, baseUrl);
    }
    return template.content;
  }

  function secureUrl(element, attribute, isLink, baseUrl) {
    const raw = element.getAttribute(attribute);
    if (!raw) return;
    if (isLink && raw.startsWith('#')) return;
    try {
      const resolved = new URL(raw, baseUrl);
      const safeProtocol = ['http:', 'https:', 'file:'].includes(resolved.protocol) ||
        (isLink && ['mailto:', 'tel:'].includes(resolved.protocol)) ||
        (!isLink && /^data:image\/(png|gif|jpe?g|webp);/i.test(raw));
      if (!safeProtocol) {
        element.removeAttribute(attribute);
        return;
      }
      if (!raw.startsWith('data:')) element.setAttribute(attribute, resolved.href);
      if (isLink && resolved.origin !== new URL(baseUrl).origin) {
        element.target = '_blank';
        element.rel = 'noopener noreferrer';
      }
    } catch {
      element.removeAttribute(attribute);
    }
  }

  globalThis.ZigMarkdownSanitizer = Object.freeze({ sanitize });
})();
