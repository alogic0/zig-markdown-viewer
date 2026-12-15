const std = @import("std");

pub const Context = enum { page, source, search, replacement };
pub const Input = struct {
    key: []const u8 = "",
    primary: bool = false,
    alt: bool = false,
    shift: bool = false,
    mac: bool = false,
    markdown: bool = true,
    foreignPrimary: bool = false,
    composing: bool = false,
    altGraph: bool = false,
    cancelable: bool = true,
    dialogOpen: bool = false,
    searchOpen: bool = false,
    context: Context = .page,
};
pub const Result = struct { command: ?[]const u8 = null, consume: bool = false };
pub const Binding = struct {
    key: []const u8,
    command: []const u8,
    context: ?Context = null,
    primary: ?bool = false,
    alt: ?bool = false,
    shift: ?bool = false,
    search_open: ?bool = null,
    custom: bool = false,
    mac: ?bool = null,
};
pub const bindings = [_]Binding{
    .{ .key = "ArrowUp", .command = "editor.scroll.up", .context = .source, .primary = true },
    .{ .key = "ArrowDown", .command = "editor.scroll.down", .context = .source, .primary = true },
    .{ .key = "b", .command = "editor.markdown.toggleStrong", .context = .source, .primary = true },
    .{ .key = "i", .command = "editor.markdown.toggleEmphasis", .context = .source, .primary = true },
    .{ .key = "`", .command = "editor.markdown.inlineCode", .context = .source, .primary = true },
    .{ .key = "k", .command = "editor.markdown.link", .context = .source, .primary = true },
    .{ .key = "8", .command = "editor.markdown.bulletList", .context = .source, .primary = true, .shift = true },
    .{ .key = "7", .command = "editor.markdown.orderedList", .context = .source, .primary = true, .shift = true },
    .{ .key = "Enter", .command = "editor.line.insertAbove", .context = .source, .primary = true, .shift = true },
    .{ .key = "Enter", .command = "editor.line.insertBelow", .context = .source, .primary = true },
    .{ .key = "k", .command = "editor.line.delete", .context = .source, .primary = true, .shift = true },
    .{ .key = "ArrowUp", .command = "editor.line.moveUp", .context = .source, .alt = true },
    .{ .key = "ArrowDown", .command = "editor.line.moveDown", .context = .source, .alt = true },
    .{ .key = "ArrowUp", .command = "editor.line.duplicateUp", .context = .source, .alt = true, .shift = true },
    .{ .key = "ArrowDown", .command = "editor.line.duplicateDown", .context = .source, .alt = true, .shift = true },
    .{ .key = "Tab", .command = "editor.line.indent", .context = .source },
    .{ .key = "Tab", .command = "editor.line.outdent", .context = .source, .shift = true },
    .{ .key = "]", .command = "editor.line.indent", .context = .source, .primary = true },
    .{ .key = "[", .command = "editor.line.outdent", .context = .source, .primary = true },
    .{ .key = "d", .command = "selection.addNext", .context = .source, .primary = true, .search_open = false },
    .{ .key = "l", .command = "selection.allOccurrences", .context = .source, .primary = true, .shift = true, .search_open = false },
    .{ .key = "Escape", .command = "selection.collapse", .context = .source, .search_open = false },
    .{ .key = "p", .command = "workbench.palette.open", .primary = true, .shift = true },
    .{ .key = "/", .command = "workbench.shortcuts.open", .primary = true, .shift = true },
    .{ .key = "\\", .command = "view.preview.toggle", .primary = true },
    .{ .key = "r", .command = "recent.open", .alt = true, .shift = true },
    .{ .key = "h", .command = "heading.open", .alt = true, .shift = true },
    .{ .key = "z", .command = "editor.undo", .context = .source, .primary = true },
    .{ .key = "z", .command = "editor.redo", .context = .source, .primary = true, .shift = true },
    .{ .key = "y", .command = "editor.redo", .context = .source, .primary = true },
    .{ .key = "Escape", .command = "search.close", .context = .search, .primary = null, .alt = null, .shift = null },
    .{ .key = "Escape", .command = "search.close", .context = .replacement, .primary = null, .alt = null, .shift = null },
    .{ .key = "Enter", .command = "search.previous", .context = .search, .primary = null, .alt = null, .shift = true },
    .{ .key = "Enter", .command = "search.next", .context = .search, .primary = null, .alt = null },
    .{ .key = "Enter", .command = "search.replaceAll", .context = .replacement, .primary = true },
    .{ .key = "Enter", .command = "search.replace", .context = .replacement },
    .{ .key = "s", .command = "file.saveAs", .context = .source, .primary = true, .shift = true },
    .{ .key = "s", .command = "file.save", .context = .source, .primary = true },
    .{ .key = "o", .command = "file.open", .context = .source, .primary = true },
    .{ .key = "f", .command = "search.open", .primary = true },
    .{ .key = "g", .command = "search.previous", .primary = true, .shift = true, .search_open = true },
    .{ .key = "g", .command = "search.next", .primary = true, .search_open = true },
    .{ .key = "g", .command = "line.open", .context = .source, .primary = true, .search_open = false },
    .{ .key = "h", .command = "search.openReplace", .primary = true },
    .{ .key = "F3", .command = "search.previous", .shift = true, .search_open = true },
    .{ .key = "F3", .command = "search.next", .search_open = true },
} ++ movementBindings();

pub fn normalizedKey(key: []const u8, shift: bool) []const u8 {
    if (shift and key.len == 1) return switch (key[0]) {
        '?' => "/",
        '&' => "7",
        '*' => "8",
        else => key,
    };
    return key;
}

pub fn markdownOnly(command: []const u8) bool {
    for (definitions) |def| if (std.mem.eql(u8, def.id, command)) return def.requirement == .markdown;
    return false;
}

pub fn resolve(input: Input) Result {
    return resolveWith(input, &bindings);
}

pub fn resolveWith(input: Input, current: []const Binding) Result {
    if (input.composing or input.altGraph or !input.cancelable or input.dialogOpen or
        std.mem.eql(u8, input.key, "Process") or std.mem.eql(u8, input.key, "Dead") or
        std.mem.eql(u8, input.key, "Unidentified")) return .{};
    const key = normalizedKey(input.key, input.shift);
    for (current) |binding| {
        if (!std.ascii.eqlIgnoreCase(binding.key, key)) continue;
        if (binding.mac != null and binding.mac.? != input.mac) continue;
        if (input.foreignPrimary) {
            // Earlier file, search and history commands accept either modifier.
            // Preserve macOS Control text editing and the Windows/Linux Super key
            // for the newer source commands and all user-defined shortcuts.
            const history = std.mem.eql(u8, binding.command, "editor.undo") or std.mem.eql(u8, binding.command, "editor.redo");
            if (binding.custom or std.mem.startsWith(u8, binding.command, "selection.") or
                (std.mem.startsWith(u8, binding.command, "editor.") and !history)) continue;
        }
        if (binding.context) |context| {
            if (context != input.context) continue;
        }
        if (binding.primary) |primary| {
            if (primary != input.primary) continue;
        }
        if (binding.alt) |alt| {
            if (alt != input.alt) continue;
        }
        if (binding.shift) |shift| {
            if (shift != input.shift) continue;
        }
        if (binding.search_open) |open| {
            if (open != input.searchOpen) continue;
        }
        if (!input.markdown and markdownOnly(binding.command)) continue;
        return .{ .command = binding.command, .consume = true };
    }
    return .{};
}

const Requirement = enum { always, document, undo, redo, markdown, search, matches, replacement, replace_all, occurrences, multiple };
const Definition = struct {
    id: []const u8,
    label: []const u8,
    category: []const u8,
    requirement: Requirement = .always,
};

pub const definitions = [_]Definition{
    .{ .id = "editor.scroll.up", .label = "Scroll source up", .category = "Navigation", .requirement = .document },
    .{ .id = "editor.scroll.down", .label = "Scroll source down", .category = "Navigation", .requirement = .document },
    .{ .id = "editor.markdown.toggleStrong", .label = "Toggle bold", .category = "Markdown", .requirement = .markdown },
    .{ .id = "editor.markdown.toggleEmphasis", .label = "Toggle italic", .category = "Markdown", .requirement = .markdown },
    .{ .id = "editor.markdown.inlineCode", .label = "Toggle inline code", .category = "Markdown", .requirement = .markdown },
    .{ .id = "editor.markdown.link", .label = "Insert or edit link", .category = "Markdown", .requirement = .markdown },
    .{ .id = "editor.markdown.bulletList", .label = "Toggle bulleted list", .category = "Markdown", .requirement = .markdown },
    .{ .id = "editor.markdown.orderedList", .label = "Toggle numbered list", .category = "Markdown", .requirement = .markdown },
    .{ .id = "editor.markdown.quote", .label = "Toggle block quote", .category = "Markdown", .requirement = .markdown },
    .{ .id = "editor.markdown.fence", .label = "Toggle fenced code block", .category = "Markdown", .requirement = .markdown },
    .{ .id = "editor.markdown.heading1", .label = "Set heading level 1", .category = "Markdown", .requirement = .markdown },
    .{ .id = "editor.markdown.heading2", .label = "Set heading level 2", .category = "Markdown", .requirement = .markdown },
    .{ .id = "editor.markdown.heading3", .label = "Set heading level 3", .category = "Markdown", .requirement = .markdown },
    .{ .id = "editor.markdown.heading4", .label = "Set heading level 4", .category = "Markdown", .requirement = .markdown },
    .{ .id = "editor.markdown.heading5", .label = "Set heading level 5", .category = "Markdown", .requirement = .markdown },
    .{ .id = "editor.markdown.heading6", .label = "Set heading level 6", .category = "Markdown", .requirement = .markdown },
    .{ .id = "editor.line.insertAbove", .label = "Insert line above", .category = "Edit", .requirement = .document },
    .{ .id = "editor.line.insertBelow", .label = "Insert line below", .category = "Edit", .requirement = .document },
    .{ .id = "editor.line.delete", .label = "Delete line", .category = "Edit", .requirement = .document },
    .{ .id = "editor.line.moveUp", .label = "Move lines up", .category = "Edit", .requirement = .document },
    .{ .id = "editor.line.moveDown", .label = "Move lines down", .category = "Edit", .requirement = .document },
    .{ .id = "editor.line.duplicateUp", .label = "Duplicate line or selection above", .category = "Edit", .requirement = .document },
    .{ .id = "editor.line.duplicateDown", .label = "Duplicate line or selection below", .category = "Edit", .requirement = .document },
    .{ .id = "editor.line.indent", .label = "Indent lines", .category = "Edit", .requirement = .document },
    .{ .id = "editor.line.outdent", .label = "Outdent lines", .category = "Edit", .requirement = .document },
    .{ .id = "selection.addNext", .label = "Add next matching selection", .category = "Selection", .requirement = .occurrences },
    .{ .id = "selection.allOccurrences", .label = "Select all matching occurrences", .category = "Selection", .requirement = .occurrences },
    .{ .id = "selection.collapse", .label = "Keep primary selection", .category = "Selection", .requirement = .multiple },
    .{ .id = "file.open", .label = "Open document", .category = "File" },
    .{ .id = "recent.open", .label = "Open recent document", .category = "File" },
    .{ .id = "file.save", .label = "Save", .category = "File", .requirement = .document },
    .{ .id = "file.saveAs", .label = "Save as", .category = "File", .requirement = .document },
    .{ .id = "view.return", .label = "Back to viewer", .category = "File" },
    .{ .id = "editor.undo", .label = "Undo", .category = "Edit", .requirement = .undo },
    .{ .id = "editor.redo", .label = "Redo", .category = "Edit", .requirement = .redo },
    .{ .id = "search.open", .label = "Find", .category = "Search", .requirement = .document },
    .{ .id = "search.openReplace", .label = "Find and replace", .category = "Search", .requirement = .document },
    .{ .id = "search.next", .label = "Next match", .category = "Search", .requirement = .matches },
    .{ .id = "search.previous", .label = "Previous match", .category = "Search", .requirement = .matches },
    .{ .id = "search.replace", .label = "Replace current match", .category = "Search", .requirement = .replacement },
    .{ .id = "search.replaceAll", .label = "Replace all matches", .category = "Search", .requirement = .replace_all },
    .{ .id = "search.close", .label = "Close search", .category = "Search", .requirement = .search },
    .{ .id = "line.open", .label = "Go to line", .category = "Navigation", .requirement = .document },
    .{ .id = "heading.open", .label = "Go to heading", .category = "Navigation", .requirement = .markdown },
    .{ .id = "view.preview.toggle", .label = "Toggle preview", .category = "View" },
    .{ .id = "view.theme.cycle", .label = "Change color theme", .category = "View" },
    .{ .id = "workbench.palette.open", .label = "Command palette", .category = "Commands" },
    .{ .id = "workbench.shortcuts.open", .label = "Keyboard shortcuts", .category = "Commands" },
} ++ movementDefinitions();

const Motion = struct {
    suffix: []const u8,
    label: []const u8,
    key: []const u8,
    modifier: enum { none, primary, word, primary_alt } = .none,
};
const motions = [_]Motion{
    .{ .suffix = "graphemePrevious", .label = "previous grapheme", .key = "ArrowLeft" },
    .{ .suffix = "graphemeNext", .label = "next grapheme", .key = "ArrowRight" },
    .{ .suffix = "visualUp", .label = "previous visual line", .key = "ArrowUp" },
    .{ .suffix = "visualDown", .label = "next visual line", .key = "ArrowDown" },
    .{ .suffix = "lineStart", .label = "logical line start", .key = "Home" },
    .{ .suffix = "lineEnd", .label = "logical line end", .key = "End" },
    .{ .suffix = "documentStart", .label = "document start", .key = "Home", .modifier = .primary },
    .{ .suffix = "documentEnd", .label = "document end", .key = "End", .modifier = .primary },
    .{ .suffix = "wordPrevious", .label = "previous word", .key = "ArrowLeft", .modifier = .word },
    .{ .suffix = "wordNext", .label = "next word", .key = "ArrowRight", .modifier = .word },
    .{ .suffix = "pageUp", .label = "previous page", .key = "PageUp" },
    .{ .suffix = "pageDown", .label = "next page", .key = "PageDown" },
    .{ .suffix = "headingPrevious", .label = "previous Markdown heading", .key = "ArrowUp", .modifier = .primary_alt },
    .{ .suffix = "headingNext", .label = "next Markdown heading", .key = "ArrowDown", .modifier = .primary_alt },
};

fn movementDefinitions() [motions.len * 2]Definition {
    var result: [motions.len * 2]Definition = undefined;
    for (motions, 0..) |motion, i| {
        for ([_]bool{ false, true }, 0..) |extend, j| {
            result[2 * i + j] = .{
                .id = (if (extend) "editor.selection." else "editor.cursor.") ++ motion.suffix,
                .label = (if (extend) "Select to " else "Move to ") ++ motion.label,
                .category = "Navigation",
                .requirement = if (motion.modifier == .primary_alt) .markdown else .document,
            };
        }
    }
    return result;
}

// The two word movements each add a macOS binding with and without Shift.
fn movementBindings() [motions.len * 2 + 4]Binding {
    var result: [motions.len * 2 + 4]Binding = undefined;
    var i = 0;
    for (motions) |motion| {
        for ([_]bool{ false, true }) |extend| {
            const word = motion.modifier == .word;
            result[i] = .{
                .command = (if (extend) "editor.selection." else "editor.cursor.") ++ motion.suffix,
                .key = motion.key,
                .context = .source,
                .shift = extend,
                .primary = motion.modifier != .none,
                .alt = motion.modifier == .primary_alt,
                .mac = if (word) false else null,
            };
            i += 1;
            if (word) {
                result[i] = result[i - 1];
                result[i].mac = true;
                result[i].primary = false;
                result[i].alt = true;
                i += 1;
            }
        }
    }
    return result;
}

pub const Facts = struct {
    // The editor needs the presentation only. Diagnostics can also inspect the
    // bindings used to dispatch keyboard events.
    compact: bool = false,
    multiple: bool = false,
    mac: bool = false,
    ready: bool = false,
    markdown: bool = true,
    canUndo: bool = false,
    canRedo: bool = false,
    searchOpen: bool = false,
    hasMatches: bool = false,
    replaceOpen: bool = false,
    truncated: bool = false,
};

fn unavailable(requirement: Requirement, facts: Facts) ?[]const u8 {
    if (requirement != .always and !facts.ready) return "Editor is loading";
    return switch (requirement) {
        .always, .document => null,
        .occurrences => if (facts.searchOpen) "Close Find first" else null,
        .multiple => if (facts.multiple) null else "One selection",
        .undo => if (!facts.canUndo) "Nothing to undo" else null,
        .redo => if (!facts.canRedo) "Nothing to redo" else null,
        .markdown => if (!facts.markdown) "Markdown documents only" else null,
        .search => if (!facts.searchOpen) "Open Find first" else null,
        .matches, .replacement, .replace_all => reason: {
            if (!facts.searchOpen) break :reason "Open Find first";
            if (!facts.hasMatches) break :reason "No search matches";
            if (requirement != .matches and !facts.replaceOpen) break :reason "Open replacement controls first";
            if (requirement == .replace_all and facts.truncated) break :reason "Too many search matches";
            break :reason null;
        },
    };
}

pub fn overlaps(a: Binding, b: Binding) bool {
    if (!std.ascii.eqlIgnoreCase(a.key, b.key)) return false;
    inline for (.{ "context", "primary", "shift", "alt", "search_open", "mac" }) |field| {
        const left = @field(a, field);
        const right = @field(b, field);
        if (left != null and right != null and left != right) return false;
    }
    return true;
}

pub fn catalog(allocator: std.mem.Allocator, facts: Facts) ![]u8 {
    return catalogWith(allocator, facts, &bindings);
}

// These strings live in the caller's temporary presentation arena. Chromium
// supplies Unicode casing for custom non-ASCII keycaps at display time.
pub fn shortcut(arena: std.mem.Allocator, binding: Binding, mac: bool, aria: bool) ![]const u8 {
    const primary = if (aria) (if (mac) "Meta+" else "Control+") else if (mac) "Command+" else "Ctrl+";
    const alt = if (mac and !aria) "Option+" else "Alt+";
    const key = binding.key;
    const name = if (std.mem.eql(u8, key, " ")) "Space" else if (key.len == 1) &[_]u8{std.ascii.toUpper(key[0])} else key;
    return std.mem.concat(arena, u8, &.{
        if (binding.primary == true) primary else "",
        if (binding.alt == true) alt else "",
        if (binding.shift == true) "Shift+" else "",
        name,
    });
}

pub fn contextLabel(arena: std.mem.Allocator, binding: Binding) ![]const u8 {
    const focus = switch (binding.context orelse .page) {
        .source => "Source focused",
        .search => "Find field focused",
        .replacement => "Replacement field focused",
        .page => "",
    };
    if (binding.search_open) |open| {
        const find = if (open) "Find open" else "Find closed";
        if (focus.len == 0) return find;
        return std.mem.concat(arena, u8, &.{ focus, ", ", find });
    }
    return if (focus.len == 0) "Editor" else focus;
}

pub fn labelFor(id: []const u8) []const u8 {
    for (definitions) |def| if (std.mem.eql(u8, def.id, id)) return def.label;
    return id;
}

fn appendLabel(arena: std.mem.Allocator, dst: *[]const u8, separator: []const u8, value: []const u8) !void {
    dst.* = if (dst.len == 0) value else try std.mem.concat(arena, u8, &.{ dst.*, separator, value });
}

pub fn catalogWith(allocator: std.mem.Allocator, facts: Facts, current: []const Binding) ![]u8 {
    var scratch = std.heap.ArenaAllocator.init(allocator);
    defer scratch.deinit();
    const arena = scratch.allocator();
    const Entry = struct {
        id: []const u8,
        label: []const u8,
        category: []const u8,
        unavailable: ?[]const u8,
        keys: []const u8 = "",
        aria: []const u8 = "",
        reference: []const u8 = "",
        warning: []const u8 = "",
    };
    var entries: [definitions.len]Entry = undefined;
    const hint_ids = [_][]const u8{ "search.open", "search.openReplace", "file.open", "file.save" };
    var hints: [hint_ids.len][]const u8 = @splat("");
    for (definitions, &entries) |def, *entry| {
        entry.* = .{ .id = def.id, .label = def.label, .category = def.category, .unavailable = unavailable(def.requirement, facts) };
        var unique: std.ArrayList([]const u8) = .empty;
        for (current) |binding| {
            if (!std.mem.eql(u8, binding.command, def.id)) continue;
            const keys = try shortcut(arena, binding, facts.mac, false);
            const context = try contextLabel(arena, binding);
            try appendLabel(arena, &entry.reference, " · ", try std.mem.concat(arena, u8, &.{ keys, " (", context, ")" }));
            // The same chord can be active in several distinct contexts.
            for (unique.items) |seen| {
                if (std.mem.eql(u8, keys, seen)) break;
            } else {
                if (unique.items.len == 0) for (hint_ids, &hints) |id, *hint| {
                    if (std.mem.eql(u8, def.id, id)) hint.* = try std.mem.concat(arena, u8, &.{ keys, " ", def.label });
                };
                try unique.append(arena, keys);
                try appendLabel(arena, &entry.keys, ", ", keys);
                try appendLabel(arena, &entry.aria, " ", try shortcut(arena, binding, facts.mac, true));
            }
        }
        if (entry.reference.len == 0) entry.reference = "Unbound";
    }
    var footer: []const u8 = "";
    for (hints) |hint| if (hint.len > 0) try appendLabel(arena, &footer, " · ", hint);
    const Conflict = struct { first: []const u8, second: []const u8, binding: Binding };
    var conflicts: std.ArrayList(Conflict) = .empty;
    defer conflicts.deinit(allocator);
    for (current, 0..) |a, i| {
        for (current[i + 1 ..]) |b| {
            if (std.mem.eql(u8, a.command, b.command) or !overlaps(a, b)) continue;
            try conflicts.append(allocator, .{ .first = a.command, .second = b.command, .binding = a });
            const keys = try shortcut(arena, a, facts.mac, false);
            for (&entries) |*entry| {
                const other = if (std.mem.eql(u8, entry.id, a.command)) b.command else if (std.mem.eql(u8, entry.id, b.command)) a.command else continue;
                try appendLabel(arena, &entry.warning, ", ", try std.mem.concat(arena, u8, &.{ keys, " also runs ", labelFor(other) }));
            }
        }
    }
    return std.json.Stringify.valueAlloc(allocator, .{ .commands = &entries, .bindings = if (facts.compact) &.{} else current, .conflicts = conflicts.items, .hints = footer }, .{});
}

test "shortcut presentation resolves both conflict labels and distinguishes ARIA modifiers" {
    const allocator = std.testing.allocator;
    const conflicting = [_]Binding{
        .{ .command = "file.open", .key = "a", .primary = true, .alt = true },
        .{ .command = "file.save", .key = "A", .primary = true, .alt = true, .context = .source },
    };
    const output = try catalogWith(allocator, .{ .mac = true }, &conflicting);
    defer allocator.free(output);
    const parsed = try std.json.parseFromSlice(std.json.Value, allocator, output, .{});
    defer parsed.deinit();
    const registry = parsed.value.object;
    try std.testing.expectEqual(1, registry.get("conflicts").?.array.items.len);
    var matches: usize = 0;
    for (registry.get("commands").?.array.items) |entry| {
        const label = entry.object.get("id").?.string;
        const open = std.mem.eql(u8, label, "file.open");
        if (!open and !std.mem.eql(u8, label, "file.save")) continue;
        matches += 1;
        try std.testing.expectEqualStrings("Meta+Alt+A", entry.object.get("aria").?.string);
        try std.testing.expectEqualStrings(if (open) "Command+Option+A also runs Save" else "Command+Option+A also runs Open document", entry.object.get("warning").?.string);
    }
    try std.testing.expectEqual(2, matches);
}

test "catalog covers every shortcut and distinguishes conflicting and contextual bindings" {
    for (bindings) |binding| {
        for (definitions) |def| {
            if (std.mem.eql(u8, def.id, binding.command)) break;
        } else return error.UnknownCommand;
    }
    const a = Binding{ .command = "a", .key = "g", .primary = true, .search_open = true };
    try std.testing.expect(overlaps(a, .{ .command = "b", .key = "G", .primary = true, .context = .source }));
    try std.testing.expect(!overlaps(a, .{ .command = "b", .key = "g", .primary = true, .search_open = false }));
    try std.testing.expectEqualStrings("workbench.shortcuts.open", resolve(.{ .key = "?", .primary = true, .shift = true }).command.?);
}

test "commands preserve native input and resolve focused contexts" {
    try std.testing.expectEqualStrings("recent.open", resolve(.{ .key = "R", .alt = true, .shift = true }).command.?);
    try std.testing.expect(resolve(.{ .key = "r", .primary = true }).command == null);
    try std.testing.expectEqualStrings("line.open", resolve(.{ .key = "g", .primary = true, .context = .source }).command.?);
    try std.testing.expectEqualStrings("search.next", resolve(.{ .key = "g", .primary = true, .context = .source, .searchOpen = true }).command.?);
    try std.testing.expect(resolve(.{ .key = "g", .primary = true, .context = .page }).command == null);
    try std.testing.expectEqualStrings("heading.open", resolve(.{ .key = "H", .alt = true, .shift = true }).command.?);
    try std.testing.expect(resolve(.{ .key = "H", .alt = true, .shift = true, .altGraph = true }).command == null);
    try std.testing.expectEqualStrings("file.save", resolve(.{ .key = "s", .primary = true, .context = .source }).command.?);
    try std.testing.expect(resolve(.{ .key = "s", .primary = true }).command == null);
    try std.testing.expect(resolve(.{ .key = "f", .primary = true, .altGraph = true }).command == null);
    try std.testing.expect(resolve(.{ .key = "f", .primary = true, .composing = true }).command == null);
    try std.testing.expect(resolve(.{ .key = "f", .primary = true, .dialogOpen = true }).command == null);
    try std.testing.expect(resolve(.{ .key = "F6" }).command == null);
    try std.testing.expectEqualStrings("search.replaceAll", resolve(.{ .key = "Enter", .context = .replacement, .primary = true }).command.?);
}

test "platform word navigation and directional selections stay in the source" {
    for ([_]bool{ false, true }) |mac| {
        for ([_][]const u8{ "b", "d", "k", "]", "ArrowRight" }) |key| {
            try std.testing.expect(!resolve(.{ .key = key, .context = .source, .mac = mac, .primary = true, .foreignPrimary = true }).consume);
        }
        const keys: Input = .{ .key = "ArrowLeft", .context = .source, .mac = mac, .primary = !mac, .alt = mac, .shift = true };
        try std.testing.expectEqualStrings("editor.selection.wordPrevious", resolve(keys).command.?);
        var elsewhere = keys;
        elsewhere.context = .search;
        try std.testing.expect(!resolve(elsewhere).consume);
        var foreign = keys;
        foreign.primary = mac;
        foreign.alt = !mac;
        try std.testing.expect(!resolve(foreign).consume);
    }
}
