(() => {
  'use strict';

  function searchKey(label) {
    return label.normalize('NFKD').replace(/\p{M}/gu, '').toUpperCase();
  }

  function create({ getHeadings, onChoose }) {
    let dismiss;

    function open() {
      if (dismiss) return;
      const origin = document.activeElement;
      const ancestry = [];
      const counts = new Map();
      let roots = 0;
      const entries = getHeadings().map(heading => {
        while (ancestry.length && ancestry.at(-1).level >= heading.level) ancestry.pop();
        const parent = ancestry.at(-1);
        const section = parent ? `${parent.section}.${++parent.children}` : String(++roots);
        ancestry.push({ level: heading.level, section, children: 0 });
        const label = heading.label.trim() || 'Untitled heading';
        const key = searchKey(label);
        counts.set(key, (counts.get(key) || 0) + 1);
        return { heading, label, key, section };
      });

      const dialog = document.createElement('dialog');
      dialog.className = 'zig-md-heading-picker';
      // Heading IDs come from the open document. Keep the dialog's ARIA references independent.
      const prefix = 'zig-md-picker-' + crypto.getRandomValues(new Uint32Array(1))[0].toString(36);
      dialog.setAttribute('aria-labelledby', prefix + '-title');
      dialog.innerHTML = `
        <header>
          <label id="${prefix}-title" for="${prefix}-query">Go to heading</label>
          <button type="button" aria-label="Close heading search">×</button>
        </header>
        <input id="${prefix}-query" type="text" role="combobox" aria-autocomplete="list"
          aria-controls="${prefix}-list" aria-expanded="true" autocomplete="off"
          placeholder="Search headings" spellcheck="false" autofocus>
        <div id="${prefix}-list" role="listbox" aria-label="Headings"></div>
        <p role="status"></p>`;

      const input = dialog.querySelector('input');
      const list = dialog.querySelector('[role=listbox]');
      const status = dialog.querySelector('[role=status]');
      let matches = [];
      let active = -1;

      // Populate long outlines as the user scrolls. Filtering always searches the full outline.
      function appendOptions() {
        const fragment = document.createDocumentFragment();
        const end = Math.min(list.children.length + 100, matches.length);
        for (let i = list.children.length; i < end; i++) {
          const entry = matches[i];
          const option = document.createElement('div');
          option.id = prefix + '-option-' + i;
          option.dataset.index = i;
          option.setAttribute('role', 'option');
          option.setAttribute('aria-selected', 'false');
          option.setAttribute('aria-posinset', i + 1);
          option.setAttribute('aria-setsize', matches.length);
          option.textContent = entry.label;
          if (counts.get(entry.key) > 1) {
            const context = document.createElement('small');
            context.textContent = 'Section ' + entry.section;
            option.append(' ', context);
          }
          fragment.append(option);
        }
        list.append(fragment);
      }

      function select(index) {
        if (!matches.length) return;
        list.children[active]?.setAttribute('aria-selected', 'false');
        active = Math.max(0, Math.min(index, matches.length - 1));
        if (active >= list.children.length) appendOptions();
        const option = list.children[active];
        option.setAttribute('aria-selected', 'true');
        input.setAttribute('aria-activedescendant', option.id);
        if (dialog.open) option.scrollIntoView({ block: 'nearest' });
      }

      function filter() {
        const query = searchKey(input.value.trim());
        matches = query ? entries.filter(entry => entry.key.includes(query)) : entries;
        list.replaceChildren();
        list.scrollTop = 0;
        input.removeAttribute('aria-activedescendant');
        active = -1;
        appendOptions();
        select(0);
        if (!entries.length) status.textContent = 'This document has no headings.';
        else if (!matches.length) status.textContent = 'No matching headings.';
        else status.textContent = `${matches.length} ${matches.length === 1 ? 'heading' : 'headings'}`;
      }

      function close(entry) {
        dialog.close();
        dialog.remove();
        dismiss = null;
        if (entry) onChoose(entry.heading);
        else if (origin?.isConnected) origin.focus({ preventScroll: true });
      }

      input.addEventListener('input', filter);
      input.addEventListener('keydown', event => {
        if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        switch (event.key) {
          case 'ArrowDown': select(active + 1); break;
          case 'ArrowUp': select(active - 1); break;
          case 'Enter': if (matches[active]) close(matches[active]); break;
          default: return;
        }
        event.preventDefault();
        event.stopPropagation();
      });
      list.addEventListener('scroll', () => {
        if (list.children.length < matches.length && list.scrollHeight - list.scrollTop - list.clientHeight < 80) appendOptions();
      });
      list.addEventListener('click', event => {
        const option = event.target.closest('[role=option]');
        if (option) close(matches[Number(option.dataset.index)]);
      });
      dismiss = () => close();
      dialog.querySelector('button').addEventListener('click', dismiss);
      dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
      document.body.append(dialog);
      filter();
      dialog.showModal();
      input.focus();
    }

    return { open, close() { dismiss?.(); } };
  }

  globalThis.ZigHeadingPicker = Object.freeze({ create });
})();
