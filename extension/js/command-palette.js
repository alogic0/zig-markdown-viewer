(() => {
  'use strict';

  function shortcut(binding, mac) {
    const keys = [];
    if (binding.primary) keys.push(mac ? 'Command' : 'Ctrl');
    if (binding.alt) keys.push(mac ? 'Option' : 'Alt');
    if (binding.shift) keys.push('Shift');
    keys.push(binding.key === ' ' ? 'Space' : binding.key.length === 1 ? binding.key.toUpperCase() : binding.key);
    return keys.join('+');
  }

  function context(binding) {
    const labels = { source: 'Source focused', search: 'Find field focused', replacement: 'Replacement field focused' };
    const conditions = [];
    if (binding.context) conditions.push(labels[binding.context]);
    if (binding.search_open !== null) conditions.push(binding.search_open ? 'Find open' : 'Find closed');
    return conditions.join(', ') || 'Editor';
  }

  function searchKey(text) {
    const normalized = text.toLowerCase().replaceAll('⌘', 'command+').replaceAll('⌥', 'option+')
      .replaceAll('⇧', 'shift+').replaceAll('⌃', 'ctrl+').replace(/\bcmd\b/g, 'command')
      .replace(/\bcontrol\b/g, 'ctrl').replace(/\s*\++\s*/g, '+').trim();
    // Accept the modifier order printed by macOS menus as well as typed labels.
    return normalized.replace(/(?:(?:command|ctrl|option|alt|shift)\+){2,}/g, prefix =>
      prefix.slice(0, -1).split('+').sort().join('+') + '+');
  }

  function create({ getCatalog, execute, getSettings, mac }) {
    const dialog = document.querySelector('#command-dialog');
    const input = dialog.querySelector('input');
    const list = dialog.querySelector('#command-results');
    const title = dialog.querySelector('h2');
    const output = dialog.querySelector('[role=status]');
    let origin, catalog, reference, active;
    let matches = [];
    const settingsPanel = globalThis.ZigShortcutSettings.panel({ getSettings, shortcut, context, mac });

    function select(index) {
      if (!matches.length) return;
      list.children[active]?.setAttribute('aria-selected', 'false');
      active = Math.max(0, Math.min(index, matches.length - 1));
      const option = list.children[active];
      option.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', option.id);
      if (dialog.open) option.scrollIntoView({ block: 'nearest' });
      settingsPanel.show(matches[active], catalog, reference);
    }

    function filter(keep) {
      const query = searchKey(input.value);
      matches = catalog.commands.filter(command => command.search.includes(query));
      input.removeAttribute('aria-activedescendant');
      active = -1;
      list.replaceChildren();
      for (const [i, command] of matches.entries()) {
        const option = document.createElement('div');
        option.id = 'editor-command-' + i;
        option.dataset.command = command.id;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        if (!reference && command.unavailable) option.setAttribute('aria-disabled', 'true');
        const label = document.createElement('strong');
        label.textContent = command.label;
        const detail = document.createElement('span');
        detail.textContent = command.category + ' · ' + (reference ? command.reference : command.keys);
        option.append(label, detail);
        if (!reference && command.unavailable) {
          const reason = document.createElement('small');
          reason.textContent = command.unavailable;
          option.append(reason);
        }
        if (reference && command.conflicts.length) {
          const warning = document.createElement('small');
          warning.textContent = 'Shortcut conflict: ' + command.conflicts.join(', ');
          option.append(warning);
        }
        list.append(option);
      }
      if (matches.length) select(Math.max(0, matches.findIndex(command => command.id === keep)));
      else settingsPanel.show(null, catalog, reference);
      output.textContent = matches.length ? matches.length + (matches.length === 1 ? ' command' : ' commands') : 'No matching commands.';
    }

    function close() {
      const selection = origin?.tagName === 'TEXTAREA' ? [origin.selectionStart, origin.selectionEnd, origin.selectionDirection] : null;
      settingsPanel.leave();
      dialog.close();
      if (origin?.isConnected) {
        origin.focus({ preventScroll: true });
        if (selection) origin.setSelectionRange(...selection);
      }
    }

    function choose(index) {
      const command = matches[index];
      if (!command) return;
      if (reference) { settingsPanel.focus(); return; }
      if (command.unavailable) return;
      close();
      execute(command.id);
    }

    function prepare() {
      catalog = getCatalog();
      for (const command of catalog.commands) {
        const bindings = catalog.bindings.filter(binding => binding.command === command.id);
        command.keys = [...new Set(bindings.map(binding => shortcut(binding, mac)))].join(', ') || 'Unbound';
        command.reference = bindings.map(binding => shortcut(binding, mac) + ' (' + context(binding) + ')').join(' · ') || 'Unbound';
        command.conflicts = catalog.conflicts.filter(c => c.first === command.id || c.second === command.id).map(c => {
          const other = catalog.commands.find(other => other.id === (c.first === command.id ? c.second : c.first));
          return shortcut(c.binding, mac) + ' also runs ' + other.label;
        });
        command.search = searchKey([command.label, command.category, command.reference].join(' '));
      }
    }

    function refresh() {
      if (!dialog.open) return;
      const keep = matches[active]?.id;
      prepare();
      filter(keep);
    }

    function open(showReference = false) {
      if (dialog.open) return;
      origin = document.activeElement;
      reference = showReference;
      prepare();
      title.textContent = reference ? 'Keyboard shortcuts' : 'Command palette';
      list.setAttribute('aria-readonly', String(reference));
      input.value = '';
      filter();
      dialog.showModal();
      input.focus();
    }

    input.addEventListener('input', filter);
    input.addEventListener('keydown', event => {
      if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key === 'ArrowDown') select(active + 1);
      else if (event.key === 'ArrowUp') select(active - 1);
      else if (event.key === 'Enter') choose(active);
      else return;
      event.preventDefault();
    });
    list.addEventListener('click', event => {
      const option = event.target.closest('[role=option]');
      if (!option) return;
      select(matches.findIndex(command => command.id === option.dataset.command));
      if (!reference) choose(active);
    });
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    dialog.querySelector('[aria-label="Close command dialog"]').addEventListener('click', close);
    return { open, refresh };
  }

  globalThis.ZigEditorPalette = { create, shortcut, searchKey };
  if (typeof module === 'object' && module.exports) module.exports = globalThis.ZigEditorPalette;
})();
