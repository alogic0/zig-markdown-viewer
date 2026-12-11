const std = @import("std");
const editor = @import("editor.zig");
const Index = @import("editor_index.zig").Index;
const grapheme = @import("editor_grapheme.zig");
const endings = @import("editor_endings.zig");

pub const Range = struct {
    anchor: usize,
    focus: usize,

    fn start(self: Range) usize {
        return @min(self.anchor, self.focus);
    }
    fn end(self: Range) usize {
        return @max(self.anchor, self.focus);
    }
    fn directed(low: usize, high: usize, backward: bool) Range {
        return if (backward) .{ .anchor = high, .focus = low } else .{ .anchor = low, .focus = high };
    }
};
pub const max_selections = 10_000;

fn primary(state: *const editor.State) Range {
    return .{ .anchor = state.anchor, .focus = state.focus };
}

fn wordAt(source: []const u8, caret: usize) Range {
    const pivot = if (grapheme.isBoundary(source, caret)) caret else grapheme.previous(source, caret);
    var low = pivot;
    var high = pivot;
    while (low > 0) {
        const previous = grapheme.previous(source, low);
        if (!editor.isWordAt(source, previous)) break;
        low = previous;
    }
    while (editor.isWordAt(source, high)) high = grapheme.next(source, high);
    return .{ .anchor = low, .focus = high };
}

fn add(list: *std.ArrayList(Range), allocator: std.mem.Allocator, range: Range) !void {
    if (list.items.len >= max_selections) return error.TooManySelections;
    try list.append(allocator, range);
}

fn collect(list: *std.ArrayList(Range), allocator: std.mem.Allocator, source: []const u8, from: usize, until: usize, needle: []const u8, backward: bool) !void {
    var offset = from;
    while (std.mem.indexOfPos(u8, source[0..until], offset, needle)) |found| {
        offset = found + needle.len;
        try add(list, allocator, Range.directed(found, offset, backward));
    }
}

// Search only gaps between existing selections, wrapping after the primary.
fn nextInGap(source: []const u8, ranges: []const Range, from: usize, until: usize, needle: []const u8) ?usize {
    var offset = from;
    for (ranges) |range| {
        if (range.end() <= offset) continue;
        if (range.start() >= until) break;
        if (range.start() > offset) {
            if (std.mem.indexOfPos(u8, source[0..range.start()], offset, needle)) |found| return found;
        }
        offset = @max(offset, range.end());
    }
    return if (offset < until) std.mem.indexOfPos(u8, source[0..until], offset, needle) else null;
}

pub fn select(state: *editor.State, all: bool) !void {
    var seed = primary(state);
    const from_caret = seed.anchor == seed.focus;
    if (from_caret) seed = wordAt(state.source, seed.focus);
    if (seed.start() == seed.end()) return;
    const needle = state.source[seed.start()..seed.end()];
    const backward = seed.anchor > seed.focus;
    var selections: std.ArrayList(Range) = .empty;
    defer selections.deinit(state.allocator);
    var active = seed;
    if (all) {
        try collect(&selections, state.allocator, state.source, 0, seed.start(), needle, backward);
        try add(&selections, state.allocator, seed);
        try collect(&selections, state.allocator, state.source, seed.end(), state.source.len, needle, backward);
    } else if (!from_caret) {
        const previous: []const Range = if (state.selections.len > 0) state.selections else &.{seed};
        const found = nextInGap(state.source, previous, seed.end(), state.source.len, needle) orelse
            nextInGap(state.source, previous, 0, seed.start(), needle) orelse return;
        if (previous.len >= max_selections) return error.TooManySelections;
        active = Range.directed(found, found + needle.len, backward);
        var i: usize = 0;
        while (i < previous.len and previous[i].start() < found) : (i += 1) {}
        try selections.appendSlice(state.allocator, previous[0..i]);
        try selections.append(state.allocator, active);
        try selections.appendSlice(state.allocator, previous[i..]);
    }
    const owned: []Range = if (selections.items.len > 1) try selections.toOwnedSlice(state.allocator) else &.{};
    state.clearSelections();
    state.selections = owned;
    state.anchor = active.anchor;
    state.focus = active.focus;
}

pub fn clipboard(state: *const editor.State, allocator: std.mem.Allocator) ![]u8 {
    var out: std.Io.Writer.Allocating = .init(allocator);
    errdefer out.deinit();
    for (state.selections, 0..) |range, index| {
        if (index > 0) try out.writer.writeByte('\n');
        try out.writer.writeAll(state.source[range.start()..range.end()]);
    }
    return out.toOwnedSlice();
}

pub fn snapshot(state: *const editor.State, allocator: std.mem.Allocator) ![]u8 {
    var out: std.Io.Writer.Allocating = .init(allocator);
    errdefer out.deinit();
    try out.writer.writeByte('[');
    for (state.selections, 0..) |range, i| {
        if (i > 0) try out.writer.writeByte(',');
        try out.writer.print("[{d},{d}]", .{ state.index.utf16ForByte(state.source, range.anchor), state.index.utf16ForByte(state.source, range.focus) });
    }
    try out.writer.writeByte(']');
    return out.toOwnedSlice();
}

pub const EditKind = enum { insert, cut, backward, forward, word_backward, word_forward, line_backward, line_forward };

pub fn edit(state: *editor.State, kind: EditKind, data: []const u8) !void {
    if (state.selections.len < 2) return;
    const inserted = try endings.normalize(state.allocator, if (kind == .insert) data else "");
    defer state.allocator.free(inserted.source);
    defer state.allocator.free(inserted.endings);
    if (kind == .insert) {
        var length: u64 = state.source.len;
        for (state.selections) |range| length = length - (range.end() - range.start()) + inserted.source.len;
        if (length > std.math.maxInt(u32)) return error.DocumentTooLarge;
    }
    var source: std.Io.Writer.Allocating = .init(state.allocator);
    defer source.deinit();
    var styles: std.Io.Writer.Allocating = .init(state.allocator);
    defer styles.deinit();
    var result: std.ArrayList(Range) = .empty;
    defer result.deinit(state.allocator);
    var cursor: usize = 0;
    var line: usize = 0;
    var next_primary: usize = 0;
    // Copy the unchanged spans from the original document. No offset from an
    // early replacement can move a later target or rewrite its line endings.
    for (state.selections) |range| {
        var start = range.start();
        var end = range.end();
        if (start == end) switch (kind) {
            .backward, .forward => {
                const inside = !grapheme.isBoundary(state.source, range.focus);
                if (kind == .backward or inside) start = grapheme.previous(state.source, range.focus);
                if (kind == .forward or inside) end = grapheme.next(state.source, range.focus);
            },
            .word_backward => start = editor.wordBackward(state.source, start),
            .word_forward => end = editor.wordForward(state.source, end),
            .line_backward => start = editor.lineStart(state.source, start),
            .line_forward => end = editor.lineEnd(state.source, end),
            .insert, .cut => {},
        };
        if (start > cursor) {
            const retained = state.source[cursor..start];
            const count = std.mem.count(u8, retained, "\n");
            try source.writer.writeAll(retained);
            try styles.writer.writeAll(state.line_endings[line..][0..count]);
            line += count;
        }
        if (end > cursor) line += std.mem.count(u8, state.source[@max(cursor, start)..end], "\n");
        cursor = @max(cursor, end);
        try source.writer.writeAll(inserted.source);
        try styles.writer.splatByteAll(state.newline_style, inserted.endings.len);
        const caret = source.written().len;
        if (result.items.len == 0 or result.items[result.items.len - 1].focus != caret) {
            try result.append(state.allocator, .{ .anchor = caret, .focus = caret });
        }
        if (std.meta.eql(range, primary(state))) next_primary = caret;
    }
    try source.writer.writeAll(state.source[cursor..]);
    try styles.writer.writeAll(state.line_endings[line..]);
    if (std.mem.eql(u8, state.source, source.written()) and std.mem.eql(u8, styles.written(), state.line_endings) and
        std.mem.eql(u8, std.mem.sliceAsBytes(state.selections), std.mem.sliceAsBytes(result.items))) return;
    const next_source = try source.toOwnedSlice();
    errdefer state.allocator.free(next_source);
    const next_endings = try styles.toOwnedSlice();
    errdefer state.allocator.free(next_endings);
    var index = try Index.init(state.allocator, next_source);
    errdefer index.deinit(state.allocator);
    const next_ranges: []Range = if (result.items.len > 1) try result.toOwnedSlice(state.allocator) else &.{};
    errdefer state.allocator.free(next_ranges);
    try state.history.record(state.allocator, state.source, state.line_endings, state.anchor, state.focus, state.selections);
    state.allocator.free(state.source);
    state.allocator.free(state.line_endings);
    state.index.deinit(state.allocator);
    state.clearSelections();
    state.source = next_source;
    state.line_endings = next_endings;
    state.index = index;
    state.line_count = index.lines.len;
    state.selections = next_ranges;
    state.anchor = next_primary;
    state.focus = next_primary;
    state.clearSearch();
}

test "multiple occurrence edits are atomic and keep untouched mixed endings and directed primary" {
    const a = std.testing.allocator;
    var state = editor.State.init(a);
    defer state.deinit();
    const original = "🐱 go\r\ngo\runtouched\nlast go\r";
    try state.load(original);
    state.setSelectionUtf16(8, 6); // Backward selection of the middle "go".
    try select(&state, true);
    try std.testing.expectEqual(@as(usize, 3), state.selections.len);
    try std.testing.expect(state.anchor > state.focus);
    const copied = try clipboard(&state, a);
    defer a.free(copied);
    try std.testing.expectEqualStrings("go\ngo\ngo", copied);
    try edit(&state, .insert, "λ\r\nQ");
    try std.testing.expectEqual(@as(usize, 1), state.history.undo_items.items.len);
    const changed = try state.fileSourceAlloc(a);
    defer a.free(changed);
    try std.testing.expectEqualStrings("🐱 λ\r\nQ\r\nλ\r\nQ\runtouched\nlast λ\r\nQ\r", changed);
    try std.testing.expectEqual(state.focus, state.selections[1].focus);
    for (state.selections) |range| try std.testing.expectEqual(range.anchor, range.focus);
    try std.testing.expect(try state.restoreHistory(false));
    try std.testing.expect(!state.isDirty());
    try std.testing.expectEqual(@as(usize, 3), state.selections.len);
    try std.testing.expectEqual(@as(usize, 6), state.selectionStartUtf16());
    for (state.selections) |range| try std.testing.expect(range.anchor > range.focus);
    try std.testing.expect(try state.restoreHistory(true));
    try std.testing.expectEqual(@as(usize, 3), state.selections.len);
    try std.testing.expectEqual(state.focus, state.selections[1].focus);
    state.setSelectionUtf16(0, 0);
    try std.testing.expectEqual(@as(usize, 0), state.selections.len);
}

test "next occurrences wrap around a literal Unicode seed and all honors overlaps" {
    var state = editor.State.init(std.testing.allocator);
    defer state.deinit();
    try state.load("猫aa! 猫aa? 猫aa.");
    state.setSelectionUtf16(6, 6);
    try select(&state, false);
    try std.testing.expectEqualStrings("猫aa", state.source[state.anchor..state.focus]);
    try std.testing.expectEqual(@as(usize, 0), state.selections.len);
    try select(&state, false);
    try std.testing.expectEqual(@as(usize, 2), state.selections.len);
    try std.testing.expectEqual(state.focus, state.selections[1].focus);
    try select(&state, false);
    try std.testing.expectEqual(@as(usize, 3), state.selections.len);
    try std.testing.expectEqual(state.focus, state.selections[0].focus);
    try select(&state, false);
    try std.testing.expectEqual(@as(usize, 3), state.selections.len);
    try state.load("aaaaa");
    state.setSelectionUtf16(1, 3);
    try select(&state, true);
    try std.testing.expectEqualSlices(Range, &.{ .{ .anchor = 1, .focus = 3 }, .{ .anchor = 3, .focus = 5 } }, state.selections);
    try edit(&state, .cut, "");
    try std.testing.expectEqualStrings("a", state.source);
    try std.testing.expectEqual(@as(usize, 0), state.selections.len);
    try std.testing.expectEqual(@as(usize, 1), state.focus);
}

test "selecting too many occurrences retains the original selection" {
    const a = std.testing.allocator;
    const document = try a.alloc(u8, max_selections + 1);
    defer a.free(document);
    @memset(document, 'a');
    var state = editor.State.init(a);
    defer state.deinit();
    try state.load(document);
    state.setSelectionUtf16(1, 0);
    try std.testing.expectError(error.TooManySelections, select(&state, true));
    try std.testing.expectEqual(@as(usize, 0), state.selections.len);
    try std.testing.expectEqual(@as(usize, 1), state.anchor);
    try std.testing.expectEqual(@as(usize, 0), state.focus);
}

test "word at the caret includes combining marks, and multi-caret deletion respects grapheme clusters" {
    const a = std.testing.allocator;
    var state = editor.State.init(a);
    defer state.deinit();
    try state.load("café! café!");
    state.setSelectionUtf16(4, 4);
    try select(&state, true);
    try std.testing.expectEqual(@as(usize, 2), state.selections.len);
    try std.testing.expectEqualStrings("café", state.source[state.anchor..state.focus]);
    try edit(&state, .insert, "👩‍🔬");
    try edit(&state, .backward, "");
    try std.testing.expectEqualStrings("! !", state.source);
    try std.testing.expect(try state.restoreHistory(false));
    try std.testing.expectEqualStrings("👩‍🔬! 👩‍🔬!", state.source);
    try edit(&state, .forward, "");
    try std.testing.expectEqualStrings("👩‍🔬 👩‍🔬", state.source);
}
