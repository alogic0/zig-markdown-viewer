// Only the privileged editor page reads or writes these local shortcut overrides.
(() => {
  'use strict';
  const name = 'editorKeybindings';

  // Limit data crossing the Wasm ABI even if an old or malformed installation
  // stored unrelated settings here. Zig validates keys, slots, and conflicts.
  function bounded(raw) {
    if (!raw || !Number.isSafeInteger(raw.version)) return null;
    if (raw.version !== 1 || !Array.isArray(raw.overrides) || raw.overrides.length > 1024) return { version: raw.version };
    const overrides = [];
    for (const entry of raw.overrides) {
      if (typeof entry?.slot !== 'string' || entry.slot.length > 256) continue;
      if (entry.chord === null) { overrides.push({ slot: entry.slot, chord: null }); continue; }
      const c = entry.chord;
      if (typeof c?.key !== 'string' || c.key.length > 32 ||
          ['primary', 'alt', 'shift'].some(k => c[k] !== undefined && typeof c[k] !== 'boolean')) continue;
      overrides.push({ slot: entry.slot, chord: { key: c.key, primary: !!c.primary, alt: !!c.alt, shift: !!c.shift } });
    }
    return { version: 1, overrides };
  }

  function create(app, onChange) {
    let revision = 0;
    let model;
    let storage;
    const read = async () => bounded((await chrome.storage.local.get(name))[name]);
    function apply(value) {
      storage = value;
      model = app.keybindings({ action: 'load', storage });
      onChange();
    }
    async function refresh() {
      const token = ++revision;
      const value = await read();
      if (token === revision) apply(value);
    }
    async function start() {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes[name]) {
          revision++;
          apply(bounded(changes[name].newValue));
        }
      });
      await refresh();
    }
    async function save(edit) {
      // Every editor uses the same extension-origin lock. Validate against the
      // latest storage inside it so independent edits merge and conflicts surface.
      return navigator.locks.request(name, async () => {
        const latest = await read();
        const result = app.keybindings({ ...edit, storage: latest });
        if (result.errorMessage) return result;
        // A user can open an older build between upgrades. Keep v1 slots that
        // belong to a command or default chord this build does not recognize.
        if (edit.action !== 'resetAll' && latest?.version === 1 && latest.overrides) {
          const known = new Set(result.slots.flatMap(row => [row.slot, row.command]));
          result.storage.overrides.push(...latest.overrides.filter(entry => !known.has(entry.slot)));
        }
        if (result.storage.overrides.length) await chrome.storage.local.set({ [name]: result.storage });
        else await chrome.storage.local.remove(name);
        await refresh();
        return result;
      });
    }
    return { start, save, check: edit => app.keybindings({ ...edit, storage }), get model() { return model; } };
  }

  function panel({ getSettings, shortcut, context, mac }) {
    const section = document.querySelector('#shortcut-settings');
    const toggle = document.querySelector('#shortcut-edit');
    const dialog = section.closest('dialog');
    const select = section.querySelector('select');
    const label = section.querySelector('label');
    const record = section.querySelector('#shortcut-record');
    const save = section.querySelector('#shortcut-save');
    const cancel = section.querySelector('#shortcut-cancel');
    const remove = section.querySelector('#shortcut-remove');
    const restore = section.querySelector('#shortcut-restore');
    const reset = section.querySelector('#shortcut-reset');
    const status = section.querySelector('[role=status]');
    let command, catalog, rows = [], editing = false, recording = false, writing = false, candidate;

    function buttons() {
      const row = rows[select.selectedIndex];
      select.disabled = !row || recording || writing;
      record.disabled = !row || writing || getSettings()?.model?.future;
      record.textContent = recording ? 'Press shortcut…' : 'Record shortcut';
      save.hidden = !candidate;
      save.disabled = writing;
      cancel.hidden = !recording;
      remove.disabled = !row?.current || recording || writing || getSettings()?.model?.future;
      restore.disabled = !row?.changed || recording || writing;
      reset.disabled = recording || writing || !(getSettings()?.model?.future || getSettings()?.model?.storage.overrides.length);
    }
    function stop() {
      candidate = null;
      recording = false;
      status.textContent = '';
      buttons();
    }
    function show(selected, currentCatalog, reference) {
      toggle.hidden = !reference;
      toggle.disabled = !selected;
      if (!reference) { leave(); command = null; return; }
      if (!selected) leave();
      const oldSlot = command?.id === selected?.id ? select.value : '';
      catalog = currentCatalog;
      command = selected;
      rows = getSettings().model.slots.filter(row => row.command === selected?.id && (row.original?.mac == null || row.original.mac === mac));
      select.replaceChildren(...rows.map(row => {
        const name = row.current ? shortcut(row.current, mac) : 'Unbound';
        const scope = row.current || row.original;
        const original = row.changed && row.original ? ' (default ' + shortcut(row.original, mac) + ')' : '';
        return new Option(name + original + ' · ' + (scope ? context(scope) : 'Editor'), row.slot);
      }));
      if (rows.some(row => row.slot === oldSlot)) select.value = oldSlot;
      if (select.value !== oldSlot || !rows.length) stop();
      label.textContent = selected ? 'Shortcut for ' + selected.label : 'Shortcut';
      if (getSettings().model.future) status.textContent = 'Shortcuts were saved by a newer version. Restore all defaults to replace them.';
      buttons();
    }
    function feedback(result) {
      const other = catalog.commands.find(c => c.id === result.conflictCommand);
      return result.errorMessage + (other ? ': ' + other.label + '.' : '');
    }
    async function commit(edit, message) {
      if (writing) return;
      writing = true;
      buttons();
      try {
        const result = await getSettings().save(edit);
        if (result.errorMessage) status.textContent = feedback(result);
        else { stop(); status.textContent = message; }
      } catch (error) { status.textContent = 'Unable to save shortcuts: ' + error.message; }
      finally {
        writing = false;
        buttons();
        if (!section.hidden && section.closest('dialog').open && (document.activeElement === document.body || document.activeElement?.hidden)) {
          (record.disabled ? section.closest('dialog').querySelector('input') : record).focus();
        }
      }
    }

    record.addEventListener('click', () => {
      recording = true;
      candidate = null;
      status.textContent = 'Press a key combination. Escape cancels. Tab and F6 move focus. Chrome or the operating system may intercept reserved shortcuts before recording.';
      buttons();
      record.focus();
    });
    record.addEventListener('keydown', event => {
      if (!recording || event.isComposing || !event.cancelable || event.getModifierState('AltGraph') ||
          ['Process', 'Dead', 'Unidentified', 'AltGraph', 'Control', 'Meta', 'Shift', 'Alt', 'Tab', 'F6', 'Escape'].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      candidate = null;
      if (mac ? event.ctrlKey : event.metaKey) {
        status.textContent = mac ? 'Use Command as the primary modifier.' : 'Use Ctrl as the primary modifier.';
      } else {
        const chord = { key: event.key, primary: mac ? event.metaKey : event.ctrlKey, shift: event.shiftKey, alt: event.altKey };
        const edit = { action: 'set', slot: select.value, chord };
        const result = getSettings().check(edit);
        if (result.errorMessage) status.textContent = feedback(result);
        else {
          candidate = edit;
          const likelyReserved = (chord.primary && /^[lnpqrtw1-9]$/i.test(chord.key)) ||
            (chord.alt && ['F4', 'ArrowLeft', 'ArrowRight'].includes(chord.key)) || ['F1', 'F5', 'F11', 'F12'].includes(chord.key);
          status.textContent = shortcut(result.slots.find(row => row.slot === edit.slot).current, mac) + (likelyReserved
            ? ' is also used by the browser or operating system and may be intercepted.'
            : ' recorded. Save to apply.');
        }
      }
      buttons();
    });
    function cancelRecording() {
      if (!recording || writing) return false;
      stop();
      record.focus();
      return true;
    }
    function leave() {
      stop();
      editing = false;
      section.hidden = true;
      dialog.classList.remove('editing-shortcut');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.textContent = 'Edit';
      toggle.setAttribute('aria-label', 'Edit selected shortcut');
    }
    toggle.addEventListener('click', () => {
      if (editing) { leave(); dialog.querySelector('input').focus(); return; }
      editing = true;
      section.hidden = false;
      dialog.classList.add('editing-shortcut');
      toggle.setAttribute('aria-expanded', 'true');
      toggle.textContent = 'Back';
      toggle.setAttribute('aria-label', 'Back to keyboard shortcuts');
      (select.disabled ? reset : select).focus();
    });
    dialog.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.isComposing || !editing) return;
      event.preventDefault();
      if (!cancelRecording()) { leave(); dialog.querySelector('input').focus(); }
    });
    select.addEventListener('change', () => { stop(); buttons(); });
    save.addEventListener('click', () => { if (candidate) commit(candidate, 'Shortcut saved.'); });
    cancel.addEventListener('click', cancelRecording);
    remove.addEventListener('click', () => commit({ action: 'set', slot: select.value, chord: null }, 'Shortcut removed.'));
    restore.addEventListener('click', () => commit({ action: 'restore', slot: select.value }, 'Default restored.'));
    reset.addEventListener('click', () => commit({ action: 'resetAll' }, 'All default shortcuts restored.'));
    return { show, leave, focus: () => toggle.focus() };
  }

  globalThis.ZigShortcutSettings = { create, panel };
})();
