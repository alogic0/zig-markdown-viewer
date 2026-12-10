const std = @import("std");

pub const Context = enum { page, source, search, replacement };
pub const Input = struct {
    key: []const u8 = "",
    primary: bool = false,
    alt: bool = false,
    shift: bool = false,
    composing: bool = false,
    altGraph: bool = false,
    cancelable: bool = true,
    dialogOpen: bool = false,
    searchOpen: bool = false,
    context: Context = .page,
};
pub const Result = struct { command: ?[]const u8 = null, consume: bool = false };
const Binding = struct {
    key: []const u8,
    command: []const u8,
    context: ?Context = null,
    primary: ?bool = false,
    alt: ?bool = false,
    shift: ?bool = false,
    search_open: ?bool = null,
};
pub const bindings = [_]Binding{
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
    .{ .key = "g", .command = "search.next", .primary = true, .search_open = true },
    .{ .key = "g", .command = "line.open", .context = .source, .primary = true, .search_open = false },
    .{ .key = "h", .command = "search.openReplace", .primary = true },
    .{ .key = "F3", .command = "search.previous", .shift = true, .search_open = true },
    .{ .key = "F3", .command = "search.next", .search_open = true },
};

pub fn resolve(input: Input) Result {
    if (input.composing or input.altGraph or !input.cancelable or input.dialogOpen or
        std.mem.eql(u8, input.key, "Process") or std.mem.eql(u8, input.key, "Dead") or
        std.mem.eql(u8, input.key, "Unidentified")) return .{};
    for (bindings) |binding| {
        if (!std.ascii.eqlIgnoreCase(binding.key, input.key)) continue;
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
        return .{ .command = binding.command, .consume = true };
    }
    return .{};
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
