(() => {
  'use strict';
  function storageGet(keys) { return new Promise(resolve => chrome.storage.local.get(keys, resolve)); }
  function storageSet(values) { return new Promise(resolve => chrome.storage.local.set(values, resolve)); }
  function send(message) {
    return new Promise(resolve => chrome.runtime.sendMessage(message,
      result => resolve(chrome.runtime.lastError ? null : result)));
  }
  async function openRecent() {
    const result = await send({ action: 'openRecent' });
    if (!result?.ok) notify('Unable to open recent documents.', true);
  }
  function url(value) {
    try {
      const parsed = new URL(value);
      const segment = parsed.pathname.split('/').filter(Boolean).pop();
      let name = '';
      try { name = segment ? decodeURIComponent(segment) : ''; } catch { /* Preserve malformed-path fallback. */ }
      return { href: parsed.href, protocol: parsed.protocol, name, pathname: parsed.pathname, hostname: parsed.hostname };
    } catch { return { href: '', protocol: '', name: '' }; }
  }
  function notify(message, isError = false) {
    document.querySelector('.zig-md-notification')?.remove();
    const element = document.createElement('div');
    element.className = `zig-md-notification${isError ? ' is-error' : ''}`;
    element.textContent = message;
    document.body.append(element);
    requestAnimationFrame(() => element.classList.add('is-visible'));
    setTimeout(() => element.remove(), 2400);
  }
  function installFontSizeControls(shell, app, transition) {
    const actions = shell.querySelector('.zig-md-actions');
    actions.querySelector('[data-action="theme"]').insertAdjacentHTML('beforebegin', app.ui('fontSizeControls'));
    for (const button of actions.querySelectorAll('[data-font-step]')) {
      button.hidden = false;
      button.addEventListener('click', () => {
        const { settings } = transition(button.dataset.action);
        applyFontSize(shell, settings.fontSize);
        storageSet({ fontSize: settings.fontSize });
      });
    }
  }
  function applyFontSize(shell, size) {
    shell.style.setProperty('--zig-md-font-size', `${size}px`);
    for (const button of shell.querySelectorAll('.zig-md-actions [data-font-step]')) {
      button.disabled = size === Number(button.value);
    }
  }
  function applySettings(shell, settings) {
    document.documentElement.dataset.zigMarkdownTheme = settings.theme;
    shell.style.setProperty('--zig-md-width', `${settings.maxWidth}px`);
    applyFontSize(shell, settings.fontSize);
    shell.style.setProperty('--zig-md-line-height', settings.lineHeight);
    shell.classList.toggle('is-centered', settings.centered);
    shell.classList.toggle('code-wrap', settings.codeWrap);
  }
  function download(bytes, type, name) {
    const objectUrl = URL.createObjectURL(new Blob([bytes], { type }));
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
  globalThis.ZigBrowser = Object.freeze({ storageGet, storageSet, send, openRecent, url, notify, installFontSizeControls, applySettings, download });
})();
