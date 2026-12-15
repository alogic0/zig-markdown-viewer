(() => {
  'use strict';
  let app, styles, css, font;
  function initialize(core, base) {
    app = core;
    styles = base;
    css = font = undefined;
  }
  function buildHtml(options) { return app.call(9, options); }
  async function asset(path) {
    const response = await fetch(new URL(path, styles));
    if (!response.ok) throw Error('Missing export asset ' + path);
    if (path === 'content.css') return response.text();
    const blob = await response.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }
  async function exportHtml(content, options) {
    const documentHtml = content.innerHTML;
    const math = content.querySelector('.zig-math-composite');
    try {
      css ??= asset('content.css');
      if (math) font ??= asset('fonts/ZigMathSTIX.woff2');
      const [style, mathFont] = await Promise.all([css, math ? font : undefined]);
      return buildHtml({ ...options, documentHtml, css: style, mathFont });
    } catch (error) {
      css = font = undefined;
      throw error;
    }
  }
  function downloadName(sourceUrl, format = 'html') {
    let name = '';
    try {
      const segment = new URL(sourceUrl).pathname.split('/').filter(Boolean).pop();
      if (segment) name = decodeURIComponent(segment);
    } catch { /* The core supplies the fallback for malformed URLs. */ }
    return app.call(10, { name, format });
  }
  const api = Object.freeze({ initialize, buildHtml, exportHtml, downloadName });
  globalThis.ZigMarkdownStandalone = api;
})();
