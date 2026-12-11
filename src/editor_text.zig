//! Transactions assembled from original byte spans and generated UTF-8 text.
//! The normalized source and its per-newline file encodings travel together.
const std = @import("std");
const State = @import("editor.zig").State;
const Index = @import("editor_index.zig").Index;

pub const Builder = struct {
    state: *const State,
    bytes: std.ArrayList(u8) = .empty,
    endings: std.ArrayList(u8) = .empty,

    pub fn init(state: *const State) Builder {
        return .{ .state = state };
    }
    pub fn deinit(self: *Builder) void {
        self.bytes.deinit(self.state.allocator);
        self.endings.deinit(self.state.allocator);
    }
    pub fn original(self: *Builder, start: usize, end: usize) !void {
        if (start == end) return;
        const state = self.state;
        try self.bytes.appendSlice(state.allocator, state.source[start..end]);
        try self.endings.appendSlice(state.allocator, state.line_endings[state.index.lineForByte(start)..state.index.lineForByte(end)]);
    }
    pub fn literal(self: *Builder, text: []const u8) !void {
        try self.bytes.appendSlice(self.state.allocator, text);
        try self.endings.appendNTimes(self.state.allocator, self.state.newline_style, std.mem.count(u8, text, "\n"));
    }
    fn newline(self: *Builder, style: u8) !void {
        try self.bytes.append(self.state.allocator, '\n');
        try self.endings.append(self.state.allocator, style);
    }
    pub fn apply(self: *Builder, state: *State, anchor: usize, focus: usize) !bool {
        std.debug.assert(state == self.state);
        std.debug.assert(anchor <= self.bytes.items.len and focus <= self.bytes.items.len);
        if (std.mem.eql(u8, self.bytes.items, state.source) and std.mem.eql(u8, self.endings.items, state.line_endings)) {
            const changed = state.anchor != anchor or state.focus != focus;
            state.anchor = anchor;
            state.focus = focus;
            return changed;
        }
        const a = state.allocator;
        const bytes = try self.bytes.toOwnedSlice(a);
        errdefer a.free(bytes);
        const endings = try self.endings.toOwnedSlice(a);
        errdefer a.free(endings);
        var index = try Index.init(a, bytes);
        errdefer index.deinit(a);
        try state.history.record(a, state.source, state.line_endings, state.anchor, state.focus, state.selections);
        a.free(state.source);
        a.free(state.line_endings);
        state.index.deinit(a);
        state.source = bytes;
        state.line_endings = endings;
        state.index = index;
        state.line_count = index.lines.len;
        state.anchor = anchor;
        state.focus = focus;
        state.clearSearch();
        return true;
    }
};

const Command = enum {
    @"editor.line.insertAbove",
    @"editor.line.insertBelow",
    @"editor.line.delete",
    @"editor.line.moveUp",
    @"editor.line.moveDown",
    @"editor.line.duplicateUp",
    @"editor.line.duplicateDown",
    @"editor.line.indent",
    @"editor.line.outdent",
};

pub const Lines = struct {
    first: usize,
    last: usize,

    /// A selection ending at the start of the following line excludes that line.
    pub fn selected(state: *const State) Lines {
        const lo = @min(state.anchor, state.focus);
        const hi = @max(state.anchor, state.focus);
        return .{ .first = state.index.lineForByte(lo), .last = state.index.lineForByte(if (hi > lo) hi - 1 else hi) };
    }
    pub fn start(state: *const State, row: usize) usize {
        return if (row < state.index.lines.len) state.index.lines[row].byte else state.source.len;
    }
    pub fn end(state: *const State, row: usize) usize {
        return if (row < state.line_endings.len) state.index.lines[row + 1].byte - 1 else state.source.len;
    }
    fn style(state: *const State, row: usize) u8 {
        return if (state.line_endings.len == 0) state.newline_style else state.line_endings[@min(row, state.line_endings.len - 1)];
    }
};

pub fn execute(state: *State, id: []const u8) !bool {
    const cmd = std.meta.stringToEnum(Command, id) orelse return false;
    const lines = Lines.selected(state);
    var builder = Builder.init(state);
    defer builder.deinit();
    switch (cmd) {
        .@"editor.line.insertAbove", .@"editor.line.insertBelow" => {
            const above = cmd == .@"editor.line.insertAbove";
            const row = if (above) lines.first else lines.last;
            const pos = Lines.start(state, if (above) row else row + 1);
            try builder.original(0, pos);
            try builder.newline(Lines.style(state, row));
            try builder.original(pos, state.source.len);
            const cursor = pos + @intFromBool(!above and row == state.line_endings.len);
            return builder.apply(state, cursor, cursor);
        },
        .@"editor.line.delete" => {
            var start = Lines.start(state, lines.first);
            if (lines.last == state.line_endings.len) start -|= 1;
            try builder.original(0, start);
            try builder.original(Lines.start(state, lines.last + 1), state.source.len);
            return builder.apply(state, start, start);
        },
        .@"editor.line.moveUp", .@"editor.line.moveDown" => return move(state, &builder, lines, cmd == .@"editor.line.moveUp"),
        .@"editor.line.duplicateUp", .@"editor.line.duplicateDown" => return duplicate(state, &builder, lines, cmd == .@"editor.line.duplicateUp"),
        .@"editor.line.indent", .@"editor.line.outdent" => return indent(state, &builder, lines, cmd == .@"editor.line.outdent"),
    }
}

fn move(state: *State, b: *Builder, lines: Lines, up: bool) !bool {
    const trailing_newline = std.mem.endsWith(u8, state.source, "\n");
    const row_count = state.index.lines.len - @intFromBool(trailing_newline);
    if (lines.last >= row_count or (if (up) lines.first == 0 else lines.last + 1 >= row_count)) return false;
    const first = if (up) lines.first - 1 else lines.first;
    const last = if (up) lines.last else lines.last + 1;
    const split = if (up) lines.first else lines.last + 1;
    // Rotate two adjacent groups. If the unterminated last line moves into
    // the middle, give it the separator displaced from the new last line.
    const old_start = Lines.start(state, lines.first);
    var new_start: usize = undefined;
    try b.original(0, Lines.start(state, first));
    for (first..last + 1) |dest| {
        const row = if (dest - first <= last - split) split + (dest - first) else dest - (last - split + 1);
        if (row == lines.first) new_start = b.bytes.items.len;
        try b.original(Lines.start(state, row), Lines.end(state, row));
        if (dest < state.line_endings.len) {
            const donor = if (row < state.line_endings.len) row else split - 1;
            try b.newline(state.line_endings[donor]);
        }
    }
    try b.original(Lines.start(state, last + 1), state.source.len);
    return b.apply(state, @min(new_start + (state.anchor - old_start), b.bytes.items.len), @min(new_start + (state.focus - old_start), b.bytes.items.len));
}

fn duplicate(state: *State, b: *Builder, lines: Lines, up: bool) !bool {
    const lo = @min(state.anchor, state.focus);
    const hi = @max(state.anchor, state.focus);
    if (lo != hi) {
        const insert = if (up) lo else hi;
        try b.original(0, insert);
        try b.original(lo, hi);
        try b.original(insert, state.source.len);
        const shift = if (up) 0 else hi - lo;
        return b.apply(state, state.anchor + shift, state.focus + shift);
    }
    const row = lines.first;
    const start = Lines.start(state, row);
    const end = Lines.end(state, row);
    try b.original(0, end);
    try b.newline(Lines.style(state, row));
    try b.original(start, state.source.len);
    const cursor = if (up) lo else lo + (end - start) + 1;
    return b.apply(state, cursor, cursor);
}

fn indent(state: *State, b: *Builder, lines: Lines, outdent: bool) !bool {
    var anchor = state.anchor;
    var focus = state.focus;
    try b.original(0, Lines.start(state, lines.first));
    for (lines.first..lines.last + 1) |row| {
        const start = Lines.start(state, row);
        var removed: usize = 0;
        if (outdent) {
            const text = state.source[start..Lines.end(state, row)];
            removed = if (std.mem.startsWith(u8, text, "\t")) 1 else @min(2, std.mem.indexOfNonePos(u8, text, 0, " ") orelse text.len);
            anchor -= @min(state.anchor -| start, removed);
            focus -= @min(state.focus -| start, removed);
        } else {
            try b.literal("  ");
            if (state.anchor >= start) anchor += 2;
            if (state.focus >= start) focus += 2;
        }
        try b.original(start + removed, Lines.start(state, row + 1));
    }
    try b.original(Lines.start(state, lines.last + 1), state.source.len);
    return b.apply(state, anchor, focus);
}

fn checkEdit(raw: []const u8, anchor: usize, focus: usize, id: []const u8, expected: []const u8, next_anchor: usize, next_focus: usize) !void {
    const a = std.testing.allocator;
    var state = State.init(a);
    defer state.deinit();
    try state.load(raw);
    state.setSelectionUtf16(anchor, focus);
    try std.testing.expect(try state.textCommand(id));
    const updated = try state.fileSourceAlloc(a);
    defer a.free(updated);
    try std.testing.expectEqualStrings(expected, updated);
    try std.testing.expectEqual(next_anchor, state.index.utf16ForByte(state.source, state.anchor));
    try std.testing.expectEqual(next_focus, state.index.utf16ForByte(state.source, state.focus));
    try std.testing.expect(try state.restoreHistory(false));
    try std.testing.expect(!state.isDirty());
    try std.testing.expectEqual(anchor, state.index.utf16ForByte(state.source, state.anchor));
    try std.testing.expectEqual(focus, state.index.utf16ForByte(state.source, state.focus));
    try std.testing.expect(!(try state.restoreHistory(false)));
    try std.testing.expect(try state.restoreHistory(true));
    const redone = try state.fileSourceAlloc(a);
    defer a.free(redone);
    try std.testing.expectEqualStrings(expected, redone);
}

test "line moves keep source endings, final newline and directed selection" {
    try checkEdit("A\r\nB\rC\nD", 4, 2, "editor.line.moveDown", "A\r\nC\nB\rD", 6, 4);
    try checkEdit("A\r\nB\rC\nD", 7, 6, "editor.line.moveUp", "A\r\nB\rD\nC", 5, 4);
    try checkEdit("A\r\nB\rC\nD", 4, 6, "editor.line.moveDown", "A\r\nB\rD\nC", 6, 7);
    try checkEdit("A\r\n字\r😀\n", 2, 6, "editor.line.moveUp", "字\r😀\nA\r\n", 0, 4);
    try checkEdit("x\r\n\rB", 2, 2, "editor.line.moveUp", "\rx\r\nB", 0, 0);
}

test "line duplication copies exact selected spans and local line separators" {
    try checkEdit("A\r\nB\rC", 0, 0, "editor.line.duplicateDown", "A\r\nA\r\nB\rC", 2, 2);
    try checkEdit("A\r\nB\rC", 5, 5, "editor.line.duplicateUp", "A\r\nB\rC\rC", 5, 5);
    try checkEdit("A\r\nB\r", 4, 4, "editor.line.duplicateDown", "A\r\nB\r\r", 5, 5);
    try checkEdit("😀a\r\n字b!", 5, 2, "editor.line.duplicateDown", "😀a\r\n字a\r\n字b!", 8, 5);
    try checkEdit("😀a\r\n字b!", 5, 2, "editor.line.duplicateUp", "😀a\r\n字a\r\n字b!", 5, 2);
}

test "line insertion deletion and indent honor EOF and excluded next-line starts" {
    try checkEdit("A\r\nB\rC", 4, 2, "editor.line.insertBelow", "A\r\nB\r\rC", 4, 4);
    try checkEdit("A\r\nB\rC", 5, 5, "editor.line.insertBelow", "A\r\nB\rC\r", 6, 6);
    try checkEdit("a\nc", 2, 2, "editor.line.insertAbove", "a\n\nc", 2, 2);
    try checkEdit("", 0, 0, "editor.line.insertBelow", "\n", 1, 1);
    try checkEdit("a\r\nb\rc", 4, 4, "editor.line.delete", "a\r\nb", 3, 3);
    try checkEdit("a\r\nb\rc\n", 4, 4, "editor.line.delete", "a\r\nb\r", 4, 4);
    try checkEdit("a\r\nb\rc\n", 4, 2, "editor.line.delete", "a\r\nc\n", 2, 2);
    try checkEdit("a\r\nb\rc", 4, 0, "editor.line.indent", "  a\r\n  b\rc", 8, 2);
    try checkEdit(" a\r\n\tb\r  c", 9, 0, "editor.line.outdent", "a\r\nb\rc", 5, 0);
}

test "line edit no-ops preserve history and redo" {
    const a = std.testing.allocator;
    var state = State.init(a);
    defer state.deinit();
    try state.load("x\r\ny\n");
    try std.testing.expect(!(try state.textCommand("editor.line.moveUp")));
    try std.testing.expect(!(try state.textCommand("editor.line.outdent")));
    try std.testing.expect(try state.textCommand("editor.line.indent"));
    try std.testing.expect(try state.restoreHistory(false));
    state.setSelectionUtf16(4, 4);
    try std.testing.expect(!(try state.textCommand("editor.line.moveDown")));
    try std.testing.expect(!(try state.textCommand("editor.line.moveUp")));
    try std.testing.expect(try state.restoreHistory(true));
}

test "line command allocation failures preserve document and history" {
    try std.testing.checkAllAllocationFailures(std.testing.allocator, struct {
        fn check(a: std.mem.Allocator) !void {
            var state = State.init(a);
            defer state.deinit();
            state.load("甲\r\nB\rC") catch |err| return if (err == error.WriteFailed) error.OutOfMemory else err;
            state.setSelectionUtf16(4, 2);
            _ = state.textCommand("editor.line.moveDown") catch |err| {
                try std.testing.expect(!state.isDirty());
                try std.testing.expectEqual(@as(usize, 0), state.history.undo_items.items.len);
                return err;
            };
        }
    }.check, .{});
}
