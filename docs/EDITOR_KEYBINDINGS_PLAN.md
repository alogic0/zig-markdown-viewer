# Editor Keybindings and Command Architecture Plan

## Goal

Make the Markdown editor keyboard-first: while the source editor is focused, it
should recognize and use every practical, interceptable shortcut for navigation,
selection, editing, search, Markdown manipulation, and editor UI commands.

This is not a modal editor. Printable keys continue to insert text, and commands
use familiar platform conventions. The editor must not indiscriminately suppress
unknown key combinations. A key event is cancelled only after the dispatcher has
matched it to a command that takes ownership of the browser's default action.

"Every practical shortcut" has three deliberate limits:

- Chrome and operating-system shortcuts that never reach the page cannot be
  overridden. Examples include some tab, window, address-bar, and application
  commands.
- Text composition must remain usable. IME composition, dead keys, and AltGr
  input take priority over editor shortcuts.
- Accessibility must retain an escape path. `F6` and `Shift+F6` remain available
  for moving focus between the editor and browser chrome, and every editor command
  also has a visible or discoverable UI route where practical.

## Migration ownership

[Zig-first migration](ZIG_FIRST_MIGRATION_PLAN.md) governs implementation ownership.
Zig owns command metadata, binding resolution, context precedence, shortcut
validation and document transactions. JavaScript supplies browser facts and
applies changes to the DOM. Chrome handles native input, clipboard access,
storage and text layout. Version 0.17.13 established document ownership,
selection synchronization and bounded history. The implementation slices
below record subsequent editor milestones.

## Design principles

1. **The editor owns mapped keys while its source has focus.** Browser defaults
   such as Save, Find, and History may be replaced with editor meanings when the
   event is delivered and cancelable.
2. **Commands are independent of bindings.** Code invokes stable command IDs;
   default and user-defined keys are data.
3. **Contexts resolve intentional overlap.** For example, `Primary+G` means Go to
   Line normally and Next Match while search is open.
4. **Zig owns deterministic document operations.** Unicode navigation, selection,
   line transformations, Markdown transformations, search, replacement, and undo
   transactions belong in the editor core.
5. **JavaScript remains the browser adapter.** It normalizes keyboard events,
   resolves focus context, invokes Zig/Wasm or browser commands, updates the
   textarea, reveals selections, and owns file pickers, clipboard integration,
   dialogs, focus, theme, and preview visibility.
6. **Native browser editing remains available until replaced safely.** Typing,
   IME, dead-key composition, and clipboard operations may be recognized by the
   dispatcher while deliberately using the textarea's native behavior.
7. **Bindings are discoverable and customizable.** The editor exposes a searchable
   command list, current bindings, conflicts, reset-to-default behavior, and
   platform-appropriate labels.

`Primary` means Ctrl on Windows/Linux and Command on macOS. `Word` means Ctrl on
Windows/Linux and Option on macOS. Bindings are matched from `KeyboardEvent.key`
for semantic shortcuts. The recorder stores the key and modifiers.

## Default keymap

The registry supplies the defaults below. The toolbar and command palette remain
available when Chrome intercepts a shortcut.

### Files, search, and editor UI

| Command | Default binding | Context |
| --- | --- | --- |
| Open document | `Primary+O` | Editor page |
| Save | `Primary+S` | Editor page |
| Save As | `Primary+Shift+S` | Editor page |
| Find | `Primary+F` | Editor page |
| Find and replace | `Primary+H` | Editor page, best effort |
| Next match from query | `Enter` | Search field focused |
| Previous match from query | `Shift+Enter` | Search field focused |
| Next match | `F3`, `Primary+G` | Search open |
| Previous match | `Shift+F3`, `Primary+Shift+G` | Search open |
| Replace current | `Enter` | Replacement field focused |
| Replace all | `Primary+Enter` | Replacement field focused |
| Close search or topmost transient UI | `Escape` | Transient UI open |
| Go to line | `Primary+G` | Available since 0.29.0 in the Markdown and HTML source editor when search is closed |
| Toggle Preview | `Primary+\` | Editor page |
| Command palette | `Primary+Shift+P` | Editor page, best effort |
| Open recent document | `Alt+Shift+R` | Shipped in the Markdown viewer and editor |
| Go to heading | `Alt+Shift+H` | Shipped in the Markdown viewer and editor |
| Keyboard shortcut reference | `Primary+Shift+/` | Editor page |

Returning to the viewer and changing theme remain available in the command palette
but have no default global binding. Returning can discard work, so it must retain
the existing unsaved-changes confirmation.

### Navigation and selection

| Command | Default binding |
| --- | --- |
| Previous/next grapheme | `Left`, `Right` |
| Previous/next visual line | `Up`, `Down` |
| Start/end of line | `Home`, `End` |
| Start/end of document | `Primary+Home`, `Primary+End` |
| Previous/next word | `Word+Left`, `Word+Right` |
| Page up/down | `PageUp`, `PageDown` |
| Scroll without moving selection | `Primary+Up`, `Primary+Down` |
| Extend any movement | Add `Shift` to its movement binding |
| Previous/next Markdown heading | `Primary+Alt+Up`, `Primary+Alt+Down` where AltGr is not active |
| Add next matching selection | `Primary+D` |
| Select all matching occurrences | `Primary+Shift+L` |

Horizontal and vertical moves must preserve selection direction. Native-backed
vertical movement must retain the browser's preferred visual column. Navigation
must use Unicode extended grapheme boundaries rather than splitting combining
sequences or emoji. Word movement and whole-word selection use the shared Unicode
classification in Zig.

Wrapped visual-line and page movement depend on textarea layout, font metrics, and
scroll position. They are registered editor commands but deliberately use native
textarea behavior, followed by selection synchronization into Zig. Zig owns logical
line, word, heading, and document movement; it must not guess browser wrapping.

### Text and line manipulation

| Command | Default binding |
| --- | --- |
| Undo | `Primary+Z` |
| Redo | `Ctrl+Y` on Windows/Linux, `Command+Shift+Z` on macOS |
| Cut/copy/paste/select all | Platform-native `Primary+X/C/V/A` |
| Delete previous/next grapheme | `Backspace`, `Delete` |
| Delete previous/next word | `Word+Backspace`, `Word+Delete` |
| Delete line | `Primary+Shift+K` |
| Insert line below | `Primary+Enter` |
| Insert line above | `Primary+Shift+Enter` |
| Move line or selected lines | `Alt+Up`, `Alt+Down` |
| Duplicate line or selection | `Alt+Shift+Up`, `Alt+Shift+Down` |
| Indent/outdent | `Tab`, `Shift+Tab` |
| Indent/outdent alternative | `Primary+]`, `Primary+[` |

Tab is captured only while the source textarea is focused. Other controls retain
normal Tab focus navigation. Line operations preserve the document's existing line
ending style and define predictable behavior for the final line without a newline.

### Markdown manipulation

| Command | Default binding |
| --- | --- |
| Toggle strong emphasis | `Primary+B` |
| Toggle emphasis | `Primary+I` |
| Insert or edit link | `Primary+K` |
| Toggle inline code | `` Primary+` `` |
| Toggle unordered list | `Primary+Shift+8` |
| Toggle ordered list | `Primary+Shift+7` |
| Toggle block quote | Unbound initially |
| Toggle fenced code block | Unbound initially |
| Set heading level 1-6 | Unbound initially |

Unbound commands are still available from the command palette and can be assigned
by the user. This avoids consuming browser tab-selection keys and leaves room for
testing international keyboard layouts before choosing more defaults.

## Command model

Each command has a stable ID and metadata. The IDs are API-like and must not be
derived from display labels. Example groups are:

```text
file.open
file.save
search.open
search.next
editor.cursor.wordNext
editor.selection.wordNext
editor.line.moveDown
editor.markdown.toggleStrong
view.preview.toggle
workbench.shortcuts.open
```

A command definition contains:

- stable ID and localized label;
- owning layer: Zig editor core, JavaScript browser adapter, or native textarea;
- applicable contexts;
- whether it mutates the document;
- whether it consumes the matched event;
- zero or more default bindings per platform;
- optional arguments, such as movement direction or heading level.

A binding identifies a key, modifiers, context and optional platform. Each
default has a stable slot ID, so changing one shortcut leaves the same
command’s other bindings available. Unbound commands use their command ID.

The editor stores overrides under `editorKeybindings` in `chrome.storage.local`.
For example, this entry assigns the previously unbound theme command to F8.

```json
{
  "version": 1,
  "overrides": [
    { "slot": "view.theme.cycle", "chord": { "key": "F8" } }
  ]
}
```

A null chord disables its slot. The editor validates individual records and
resolves conflicts before activating the map. A newer schema stays in storage
until the user explicitly restores defaults.

## Dispatch and context resolution

Install one capture-phase `keydown` dispatcher for the editor page and remove the
current scattered global, search, replacement, and source shortcut conditionals.
The dispatcher performs these steps:

1. Ignore composing events, `Process`, unidentified keys, and bindings affected by
   active AltGraph.
2. Normalize platform modifiers and the semantic key without losing Shift where it
   changes the command.
3. Build context flags such as `editorPage`, `sourceFocus`, `searchOpen`,
   `searchFocus`, `replaceFocus`, `dialogOpen`, `hasSelection`, and `previewVisible`.
4. Resolve the most specific enabled binding. A modal dialog wins over search;
   search wins over source; source wins over page-wide commands.
5. Invoke the command through the command registry.
6. Call `preventDefault()` and stop propagation only if the resolved command owns
   the event. A native-backed command is allowed to continue to the textarea.
7. Report command failure accessibly without leaving the document half-mutated.

Unknown shortcuts pass through to Chrome. This is essential: blanket cancellation
would silently break browser, assistive-technology, keyboard-layout, and future
extension commands.

`chrome.commands` is not the primary in-editor dispatcher. It is suitable only for
a small number of extension-wide actions, because Chrome limits suggested bindings
and retains priority for protected browser/OS shortcuts.

## Zig editor-core boundary

Extend `src/editor.zig` from navigation/search state into a command-oriented editing
core. Zig should own operations whose result depends on document bytes, Unicode,
selection, or transaction history:

- grapheme, word, logical-line, document, and heading navigation;
- directed and multiple selections;
- deletion, indentation, line insertion, movement, and duplication;
- Markdown wrapping/toggling transformations;
- search, replacement, and occurrence selection;
- bounded undo and redo transactions.

JavaScript sends the current source and selection to Zig when native input changes.
For a Zig-owned command, the Wasm API returns a single coherent result containing
the new source/selection, whether content changed, and which range must be revealed.
JavaScript applies that result through one code path, then updates line numbers,
highlighting, dirty state, search results, preview, and scroll position.

Do not add one Wasm export per keyboard shortcut. Prefer stable command enums and a
small execution ABI, with separate structured arguments only where necessary.
Validate enum values, buffer lengths, selection offsets, and document-size limits at
the Wasm boundary. Browser-only commands never enter Zig.

Visual-line and page navigation remain native-backed because they depend on browser
layout. Their resulting selection is synchronized into Zig. This is command
ownership rather than blanket event cancellation: the registry recognizes the
command and intentionally delegates its mechanics to the textarea.

The current scalar-based cursor movement is an intermediate implementation. It must
not be presented as complete Unicode cursor behavior until grapheme-cluster tests
pass.

## Undo and edit transactions

Programmatic line and Markdown transformations cannot depend reliably on the
textarea's native undo history. Introduce editor-owned transactions before taking
over Undo/Redo:

- one command produces at most one undo step;
- typing and deletion may coalesce by time and adjacency;
- paste, replacement, line commands, and Markdown commands are separate steps;
- a transaction stores enough data to restore source and directed selections;
- history has explicit byte and entry limits;
- loading another document clears history;
- saving marks a revision but does not clear history;
- undoing back to the saved revision clears the dirty indicator.

The editor owns bounded undo and redo. Since 0.35.0, consecutive ordinary insertions or same-direction deletions at the caret share one step when no more than 750 ms elapses between edits. Replacement, paste, line breaks, composition, saving and commands end the group.

## Multiple-selection model

An HTML textarea exposes only one native selection. Multiple selections therefore
require an explicit hybrid model rather than repeated calls to `setSelectionRange`:

- Zig stores an ordered selection list and identifies one primary selection.
- The textarea mirrors only the primary selection.
- The highlight layer renders secondary selections without making them interactive.
- With multiple selections active, mutating `beforeinput` operations are applied as
  one Zig transaction that copies unchanged spans from the original document.
- Copy and cut define a stable newline-joined clipboard representation.
- Starting IME composition collapses to the primary selection so composition remains
  native and predictable.
- Search, Escape, mouse selection, document loading, and command behavior explicitly
  define whether secondary selections are retained or cleared.
- Assistive status announces the number of selections without moving focus from the
  textarea.

Version 0.38.0 adds occurrence selection to both editors. Chromium tests cover
typing, deletion, clipboard operations, undo, highlighting and native IME fallback.

## Discoverability and customization UI

Version 0.32.0 adds the command palette and read-only shortcut reference in the
Markdown and HTML editors. Both search the command registry by name, category
and shortcut. They display platform bindings, their contexts and unavailable
commands. The toolbar and footer use the same registry for their shortcut text.

Version 0.39.0 makes the shortcut reference editable. Select a command and
choose **Edit** to change its binding.

- Capture a new binding without executing it.
- Check the proposed binding for exact and contextual conflicts.
- Remove an override or restore all defaults.
- Identify requested keys normally reserved by Chrome or the operating system.

## Implementation slices

Each slice should be independently tested and committed.

### Slice 1: Command registry and dispatcher

Implemented in 0.17.13.

- Define stable command IDs, contexts, platform normalization, and default bindings.
- Route the existing Open, Save, Save As, Find, Replace, search movement, and Escape
  behavior through the registry without changing their visible behavior.
- Add AltGraph, IME, cancelability, conflict-resolution, and pass-through tests.
- Replace hard-coded tooltip/footer shortcut text with registry-derived labels.

### Slice 2: Shortcut reference and command palette

Implemented in 0.32.0. Version 0.39.0 adds rebinding in the same dialog.

- Add the searchable command/shortcut reference.
- Add the command palette and expose all registered commands.
- Provide conflict reporting and accessible focus restoration.
- Keep customization read-only in this slice if editing bindings would make it too
  large.

### Slice 3: Unicode navigation and selection in Zig

- Add grapheme-aware horizontal movement and logical-line movement in Zig.
- Add directed selection variants for every movement command.
- Implement document, word, heading, and Go to Line navigation.
- Register native-backed visual-line and page movement and synchronize their final
  textarea selection into Zig.
- Return reveal targets so vertical and horizontal scrolling always exposes the
  active selection, including the last line and long lines.

### Slice 4: Text and line operations

Implemented in 0.36.0.

- Add deletion, insertion, indentation, line movement, and duplication transactions.
- Preserve selection direction and line endings.
- Keep native clipboard commands, composition, and ordinary typing intact.
- Verify highlight, line-number, preview, search, and dirty-state refreshes use the
  common result application path.

### Slice 5: Editor-owned undo and redo

Version 0.17.13 established transaction history. Version 0.35.0 added adjacent input grouping.

- Add bounded Zig transaction history and native-input coalescing.
- Route Undo/Redo through the registry only after all editor mutations participate.
- Track the saved revision for accurate dirty state across undo and redo.

### Slice 6: Markdown commands and multiple selections

Markdown formatting shipped in 0.37.0 and occurrence editing in 0.38.0.

- Add strong, emphasis, link, inline-code, list, quote, fence, and heading commands.
- Add next-occurrence and all-occurrence selections.
- Define transformations for empty, partial, multiline, nested, and reversed
  selections before binding them by default.

### Slice 7: User customization

Implemented in 0.39.0.

- Add binding capture/edit/remove/reset UI.
- Persist versioned overrides in `chrome.storage.local`.
- Validate migrations, malformed settings, conflicts, international layouts, and
  commands unavailable on the current platform.

## Verification

### Zig tests

- ASCII, non-BMP UTF-8/UTF-16 conversion, combining marks, emoji sequences, and
  bidirectional selection endpoints.
- Word, line, heading, document, and preferred-column navigation.
- Every text/line/Markdown transformation at start, middle, and end of a document.
- LF and CRLF preservation, empty documents, empty final lines, and long lines.
- Undo/redo coalescing, saved-revision tracking, and history limits.
- Invalid command values, invalid UTF-8, invalid offsets, and oversized documents.

### JavaScript tests

- Key normalization on Windows/Linux and macOS.
- Context precedence and duplicate/conflicting bindings.
- Matched commands cancel exactly the events they own; unknown commands pass through.
- IME, dead keys, AltGraph, native clipboard operations, and native typing survive.
- Dialog, search, replacement, command-palette, and shortcut-recorder focus behavior.

### Chromium end-to-end tests

- Exercise real `keydown`, `beforeinput`, `input`, and selection behavior using the
  build produced by `./build.sh dev --release=small`.
- Verify file, search, navigation, line, Markdown, Preview, and help commands.
- Verify vertically and horizontally revealing matches and command results at the
  document boundaries.
- Verify Undo/Redo restores both text and selection and updates dirty state.
- Verify the browser retains protected shortcuts, F6 focus escape, IME composition,
  AltGr text entry, and clipboard behavior.
- Verify each toolbar tooltip and shortcut listing matches the active keymap.

## Completion criteria

The architecture is complete when adding a command no longer requires a new ad hoc
`keydown` branch; every command can be invoked from the registry and command palette;
all editable bindings are stored and conflict-checked; Zig-owned mutations are
atomic and undoable; ordinary text input and assistive navigation remain intact; and
the same selection reveal path works for search, navigation, and transformations at
all document boundaries.

## Platform references

- [Chrome Commands API](https://developer.chrome.com/docs/extensions/reference/api/commands)
  documents extension shortcut limits, platform-specific suggested bindings,
  protected browser/OS shortcuts, and AltGr-related restrictions.
- [KeyboardEvent](https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent)
  defines the browser event used by the in-page dispatcher.
- [`preventDefault()`](https://developer.mozilla.org/en-US/docs/Web/API/Event/preventDefault)
  documents cancelable events and browser-default suppression.
