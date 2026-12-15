import { assert, test, newApp } from './suite.js';
import '../extension/js/command-palette.js';

test('shortcut labels, recording warnings and toolbar hints follow active overrides', async () => {
  const app = await newApp();
  const initial = app.keybindings({ action: 'load', storage: null });
  const theme = initial.slots.find(row => row.command === 'view.theme.cycle');
  const search = initial.slots.find(row => row.command === 'search.open');
  assert.equal(theme.label, 'Unbound · Editor');
  const edit = chord => app.keybindings({ action: 'set', slot: theme.slot, chord, mac: true });
  assert.match(edit({ key: 'T', primary: true }).recorded, /^Command\+T .*may be intercepted/);
  assert.match(edit({ key: 'F4', alt: true }).recorded, /^Option\+F4 .*may be intercepted/);
  assert.equal(edit({ key: ' ', primary: true }).recorded, 'Command+Space recorded. Save to apply.');
  assert.equal(ZigEditorPalette.keycaps(edit({ key: 'é', primary: true }).recorded), 'Command+É recorded. Save to apply.');
  const storage = { version: 1, overrides: [{ slot: search.slot, chord: null }] };
  const model = app.keybindings({ action: 'load', storage, mac: true });
  assert.equal(model.slots.find(r => r.slot === search.slot).label, 'Unbound (default Command+F) · Editor');
  const catalog = app.commandCatalog({ mac: true, compact: true });
  assert.equal(catalog.hints, 'Command+H Find and replace · Command+O Open document · Command+S Save');
  assert.equal(catalog.commands.find(c => c.id === search.command).aria, '');
});

test('shortcut storage compatibility, individual validation and independent default slots', async () => {
  const app = await newApp();
  const initial = app.keybindings({ action: 'load', storage: null });
  const theme = initial.slots.find(row => row.command === 'view.theme.cycle');
  const redo = initial.slots.find(row => row.command === 'editor.redo' && row.original.key === 'y');
  const chord = { key: 'é', primary: true };
  const themeEdit = { slot: theme.slot, chord };
  const remove = { slot: redo.slot, chord: null };
  const config = { version: 1, overrides: [themeEdit, remove, null, { slot: 'unknown.command', chord },
    { slot: 'file.open', chord: { context: 'page', key: 'x' } }] };
  const load = storage => app.keybindings({ action: 'load', storage });
  const result = load(config);
  assert.equal(result.storage.overrides.length, 2);
  assert.equal(app.command({ key: 'é', primary: true }).command, theme.command);
  assert.equal(app.command({ key: 'é', primary: true, foreignPrimary: true }).command, null);
  for (const guard of [{ composing: true }, { altGraph: true }, { dialogOpen: true }, { cancelable: false }])
    assert.equal(app.command({ key: 'é', primary: true, ...guard }).command, null);
  assert.equal(app.command({ key: 'y', primary: true, context: 'source' }).command, null);
  assert.equal(app.command({ key: 'z', primary: true, shift: true, context: 'source' }).command, 'editor.redo');
  const conflict = app.keybindings({ action: 'set', storage: config, slot: theme.slot, chord: { key: 'G', primary: true } });
  assert.ok(conflict.errorMessage);
  assert.ok(['search.next', 'line.open'].includes(conflict.conflictCommand));
  const removed = app.keybindings({ action: 'restore', storage: config, slot: redo.slot });
  assert.equal(removed.errorMessage, null);
  load(removed.storage);
  assert.equal(app.command({ key: 'y', primary: true, context: 'source' }).command, 'editor.redo');
  for (const obsolete of [[], { version: 0, overrides: [remove] }, { overrides: [remove] }, { version: 1, overrides: {} }]) {
    assert.equal(load(obsolete).storage.overrides.length, 0);
    assert.equal(app.command({ key: 'y', primary: true, context: 'source' }).command, 'editor.redo');
  }
  for (const invalid of [{ key: 'z' }, { key: 'F6' }, { key: 'x', primary: 'yes' }, { key: 'Unidentified', alt: true }]) {
    assert.equal(load({ version: 1, overrides: [{ slot: redo.slot, chord: invalid }, themeEdit] }).storage.overrides.length, 1);
  }
  const oldBareId = load({ version: 1, overrides: [{ slot: 'file.open', chord }] });
  const migrated = oldBareId.storage.overrides[0];
  assert.equal(migrated.slot, initial.slots.find(row => row.command === 'file.open').slot);
  assert.equal(app.command({ key: 'é', primary: true, context: 'source' }).command, 'file.open');
  const heading = initial.slots.find(row => row.command === 'heading.open');
  for (const [symbol, digit] of [['&', '7'], ['*', '8']]) {
    const free = initial.slots.filter(row => row.original?.key === digit && row.original.primary && row.original.shift);
    const storage = { version: 1, overrides: free.map(row => ({ slot: row.slot, chord: null })) };
    const semantic = app.keybindings({ action: 'set', storage, slot: heading.slot, chord: { key: symbol, shift: true, primary: true } });
    assert.equal(semantic.storage.overrides.find(row => row.slot === heading.slot).chord.key, digit);
    load(semantic.storage);
    assert.equal(app.command({ key: symbol, primary: true, shift: true, context: 'source' }).command, 'heading.open');
    assert.equal(app.command({ key: digit, primary: true, shift: true, context: 'source', markdown: false }).command, null);
  }
  const quote = initial.slots.find(row => row.command === 'editor.markdown.quote');
  const quoteEdit = app.keybindings({ action: 'set', storage: null, slot: quote.slot, chord: { key: 'F8' } });
  assert.equal(quoteEdit.errorMessage, null);
  load(quoteEdit.storage);
  assert.equal(app.command({ key: 'F8', context: 'source', markdown: true }).command, quote.command);
  assert.equal(app.command({ key: 'F8', context: 'source', markdown: false }).command, null);
  assert.equal(app.command({ key: 'F8', context: 'search', markdown: true }).command, null);
  const future = { version: 2, overrides: [remove] };
  assert.ok(load(future).future);
  assert.ok(app.keybindings({ action: 'set', storage: future, ...themeEdit }).errorMessage);
  assert.equal(app.keybindings({ action: 'resetAll', storage: future }).errorMessage, null);
});
