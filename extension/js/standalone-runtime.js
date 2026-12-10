(() => {
  'use strict';

  const root = document.documentElement;
  const shell = document.querySelector('#zig-md-shell');
  const tocToggle = document.querySelector('[data-action="toc"]');
  const themeToggle = document.querySelector('[data-action="theme"]');
  const mobileToc = matchMedia('(max-width: 680px)');

  const fontButtons = document.querySelectorAll('#zig-md-toolbar [data-font-step]');
  function applyFontSize(size) {
    shell.style.setProperty('--zig-md-font-size', `${size}px`);
    for (const button of fontButtons) button.disabled = size === Number(button.value);
  }
  if (fontButtons.length) {
    let size = parseFloat(shell.style.getPropertyValue('--zig-md-font-size'));
    applyFontSize(size);
    for (const button of fontButtons) {
      button.hidden = false;
      const step = Number(button.dataset.fontStep);
      const limit = Number(button.value);
      button.addEventListener('click', () => {
        size = step < 0 ? Math.max(limit, size + step) : Math.min(limit, size + step);
        applyFontSize(size);
      });
    }
  }

  function updateTocToggle() {
    const visible = shell?.classList.contains('has-toc') || false;
    tocToggle?.setAttribute('aria-pressed', String(visible));
  }

  tocToggle?.addEventListener('click', () => {
    shell?.classList.toggle('has-toc');
    updateTocToggle();
  });

  function closeMobileToc() {
    if (!mobileToc.matches) return;
    shell?.classList.remove('has-toc');
    updateTocToggle();
  }

  function updateThemeToggle() {
    const setting = root.dataset.zigMarkdownTheme;
    const dark = setting === 'dark' ||
      (setting === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    themeToggle?.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
    themeToggle?.setAttribute('title', dark ? 'Switch to light theme' : 'Switch to dark theme');
  }

  themeToggle?.addEventListener('click', () => {
    const setting = root.dataset.zigMarkdownTheme;
    const dark = setting === 'dark' ||
      (setting === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    root.dataset.zigMarkdownTheme = dark ? 'light' : 'dark';
    updateThemeToggle();
  });

  function copyText(text) {
    if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.append(textarea);
    textarea.select();
    document.execCommand('copy');
    textarea.remove();
    return Promise.resolve();
  }

  document.querySelectorAll('.zig-md-copy').forEach(button => {
    const code = button.parentElement?.querySelector('code');
    button.addEventListener('click', async () => {
      await copyText(code?.textContent || '');
      button.textContent = 'Copied';
      setTimeout(() => { button.textContent = 'Copy'; }, 1200);
    });
  });

  const scrollTop = document.querySelector('#zig-md-scroll-top');
  scrollTop?.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

  const entries = [...document.querySelectorAll('#zig-md-toc nav a')]
    .map(link => ({ link, heading: document.getElementById(decodeURIComponent(link.hash.slice(1))) }))
    .filter(entry => entry.heading);
  for (const entry of entries) entry.link.addEventListener('click', closeMobileToc);
  let scrollFrame = null;

  function updateScrollState() {
    scrollTop?.classList.toggle('is-visible', scrollY > 500);
    if (entries.length === 0) return;

    let active = entries[0];
    const atBottom = scrollY > 0 && innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
    if (atBottom) {
      active = entries[entries.length - 1];
    } else {
      for (const entry of entries) {
        if (entry.heading.getBoundingClientRect().top > 96) break;
        active = entry;
      }
    }

    for (const entry of entries) {
      const isActive = entry === active;
      entry.link.classList.toggle('is-active', isActive);
      if (isActive) entry.link.setAttribute('aria-current', 'location');
      else entry.link.removeAttribute('aria-current');
    }
  }

  window.addEventListener('scroll', () => {
    if (scrollFrame !== null) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = null;
      updateScrollState();
    });
  }, { passive: true });
  mobileToc.addEventListener('change', closeMobileToc);
  closeMobileToc();
  updateTocToggle();
  updateThemeToggle();
  updateScrollState();
})();
