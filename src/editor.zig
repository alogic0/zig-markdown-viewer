const std = @import("std");
const unicode_slug = @import("unicode_slug.zig");

pub const Command = enum(u32) {
    left = 1,
    right = 2,
    up = 3,
    down = 4,
    line_start = 5,
    line_end = 6,
    word_forward = 7,
    word_backward = 8,
    document_start = 9,
    document_end = 10,
    heading_previous = 11,
    heading_next = 12,
};

pub const State = struct {
    allocator: std.mem.Allocator,
    source: []u8 = &.{},
    anchor: usize = 0,
    focus: usize = 0,

    pub fn init(allocator: std.mem.Allocator) State {
        return .{ .allocator = allocator };
    }

    pub fn deinit(self: *State) void {
        if (self.source.len != 0) self.allocator.free(self.source);
        self.* = .{ .allocator = self.allocator };
    }

    pub fn setSourceUtf16(
        self: *State,
        source: []const u8,
        anchor_utf16: usize,
        focus_utf16: usize,
    ) error{ InvalidUtf8, OutOfMemory }!void {
        if (!std.unicode.utf8ValidateSlice(source)) return error.InvalidUtf8;

        const owned = if (source.len == 0)
            @as([]u8, &.{})
        else
            try self.allocator.dupe(u8, source);
        if (self.source.len != 0) self.allocator.free(self.source);
        self.source = owned;
        self.setSelectionUtf16(anchor_utf16, focus_utf16);
    }

    pub fn setSelectionUtf16(
        self: *State,
        anchor_utf16: usize,
        focus_utf16: usize,
    ) void {
        self.anchor = byteOffsetForUtf16(self.source, anchor_utf16);
        self.focus = byteOffsetForUtf16(self.source, focus_utf16);
    }

    pub fn move(self: *State, command: Command) void {
        const cursor = self.focus;
        const destination = switch (command) {
            .left => previousScalar(self.source, cursor),
            .right => nextScalar(self.source, cursor),
            .up => vertical(self.source, cursor, -1),
            .down => vertical(self.source, cursor, 1),
            .line_start => lineStart(self.source, cursor),
            .line_end => lineEnd(self.source, cursor),
            .word_forward => wordForward(self.source, cursor),
            .word_backward => wordBackward(self.source, cursor),
            .document_start => 0,
            .document_end => self.source.len,
            .heading_previous => heading(self.source, cursor, -1),
            .heading_next => heading(self.source, cursor, 1),
        };
        self.anchor = destination;
        self.focus = destination;
    }

    pub fn selectionStartUtf16(self: *const State) usize {
        return utf16OffsetForByte(self.source, @min(self.anchor, self.focus));
    }

    pub fn selectionEndUtf16(self: *const State) usize {
        return utf16OffsetForByte(self.source, @max(self.anchor, self.focus));
    }
};

fn byteOffsetForUtf16(source: []const u8, requested: usize) usize {
    var byte_offset: usize = 0;
    var utf16_offset: usize = 0;
    while (byte_offset < source.len) {
        const scalar_len = scalarLength(source, byte_offset);
        const codepoint = decodeScalar(source, byte_offset, scalar_len);
        const utf16_len: usize = if (codepoint > 0xFFFF) 2 else 1;
        if (requested < utf16_offset + utf16_len) return byte_offset;
        byte_offset += scalar_len;
        utf16_offset += utf16_len;
        if (requested == utf16_offset) return byte_offset;
    }
    return source.len;
}

fn utf16OffsetForByte(source: []const u8, requested: usize) usize {
    const target = @min(requested, source.len);
    var byte_offset: usize = 0;
    var utf16_offset: usize = 0;
    while (byte_offset < target) {
        const scalar_len = scalarLength(source, byte_offset);
        if (byte_offset + scalar_len > target) break;
        const codepoint = decodeScalar(source, byte_offset, scalar_len);
        utf16_offset += if (codepoint > 0xFFFF) 2 else 1;
        byte_offset += scalar_len;
    }
    return utf16_offset;
}

fn scalarLength(source: []const u8, offset: usize) usize {
    if (offset >= source.len) return 0;
    return std.unicode.utf8ByteSequenceLength(source[offset]) catch unreachable;
}

fn decodeScalar(source: []const u8, offset: usize, length: usize) u21 {
    return std.unicode.utf8Decode(source[offset..][0..length]) catch unreachable;
}

fn nextScalar(source: []const u8, offset: usize) usize {
    const cursor = @min(offset, source.len);
    if (cursor == source.len) return cursor;
    return cursor + scalarLength(source, cursor);
}

fn previousScalar(source: []const u8, offset: usize) usize {
    var cursor = @min(offset, source.len);
    if (cursor == 0) return 0;
    cursor -= 1;
    while (cursor > 0 and source[cursor] & 0xC0 == 0x80) cursor -= 1;
    return cursor;
}

fn lineStart(source: []const u8, offset: usize) usize {
    var cursor = @min(offset, source.len);
    while (cursor > 0 and source[cursor - 1] != '\n') cursor -= 1;
    return cursor;
}

fn lineEnd(source: []const u8, offset: usize) usize {
    var cursor = @min(offset, source.len);
    while (cursor < source.len and source[cursor] != '\n') cursor += 1;
    return cursor;
}

fn vertical(source: []const u8, offset: usize, direction: i2) usize {
    const start = lineStart(source, offset);
    const column = utf16OffsetForByte(source[start..offset], offset - start);
    if (direction < 0) {
        if (start == 0) return 0;
        const previous_end = start - 1;
        const previous_start = lineStart(source, previous_end);
        return previous_start + byteOffsetForUtf16(
            source[previous_start..previous_end],
            column,
        );
    }

    const end = lineEnd(source, offset);
    if (end == source.len) return source.len;
    const next_start = end + 1;
    const next_end = lineEnd(source, next_start);
    return next_start + byteOffsetForUtf16(source[next_start..next_end], column);
}

fn isWordAt(source: []const u8, offset: usize) bool {
    if (offset >= source.len) return false;
    const length = scalarLength(source, offset);
    const codepoint = decodeScalar(source, offset, length);
    return codepoint == '_' or unicode_slug.isLetter(codepoint) or unicode_slug.isNumber(codepoint);
}

fn wordForward(source: []const u8, offset: usize) usize {
    var cursor = @min(offset, source.len);
    while (cursor < source.len and isWordAt(source, cursor)) cursor = nextScalar(source, cursor);
    while (cursor < source.len and !isWordAt(source, cursor)) cursor = nextScalar(source, cursor);
    return cursor;
}

fn wordBackward(source: []const u8, offset: usize) usize {
    var cursor = previousScalar(source, offset);
    while (cursor > 0 and !isWordAt(source, cursor)) cursor = previousScalar(source, cursor);
    while (cursor > 0) {
        const previous = previousScalar(source, cursor);
        if (!isWordAt(source, previous)) break;
        cursor = previous;
    }
    return cursor;
}

fn isHeadingAt(source: []const u8, offset: usize) bool {
    var cursor = offset;
    var hashes: usize = 0;
    while (cursor < source.len and source[cursor] == '#' and hashes < 6) {
        cursor += 1;
        hashes += 1;
    }
    return hashes != 0 and cursor < source.len and (source[cursor] == ' ' or source[cursor] == '\t');
}

fn heading(source: []const u8, offset: usize, direction: i2) usize {
    const cursor = @min(offset, source.len);
    if (direction < 0) {
        var candidate: usize = 0;
        var found = false;
        var line: usize = 0;
        while (line < cursor) {
            if (isHeadingAt(source, line)) {
                candidate = line;
                found = true;
            }
            const end = lineEnd(source, line);
            if (end == source.len) break;
            line = end + 1;
        }
        return if (found) candidate else 0;
    }

    var line = lineEnd(source, cursor);
    if (line < source.len) line += 1;
    while (line < source.len) {
        if (line > cursor and isHeadingAt(source, line)) return line;
        const end = lineEnd(source, line);
        if (end == source.len) break;
        line = end + 1;
    }
    return source.len;
}

test "moves through Markdown without splitting Unicode scalar values" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();

    const source = "# One\nabc\nde\n## Two\n😀word next";
    try state.setSourceUtf16(source, 22, 22);
    state.move(.left);
    try std.testing.expectEqual(@as(usize, 20), state.selectionStartUtf16());
    state.move(.right);
    try std.testing.expectEqual(@as(usize, 22), state.selectionStartUtf16());

    state.setSelectionUtf16(20, 20);
    state.move(.word_forward);
    try std.testing.expectEqual(@as(usize, 22), state.selectionStartUtf16());
    state.move(.word_backward);
    try std.testing.expectEqual(@as(usize, 16), state.selectionStartUtf16());
}

test "moves vertically and between Markdown headings" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();

    const source = "# One\nabc\nde\n## Two\n😀word next";
    try state.setSourceUtf16(source, 8, 8);
    state.move(.down);
    try std.testing.expectEqual(@as(usize, 12), state.selectionStartUtf16());
    state.move(.up);
    try std.testing.expectEqual(@as(usize, 8), state.selectionStartUtf16());

    state.setSelectionUtf16(0, 0);
    state.move(.heading_next);
    try std.testing.expectEqual(@as(usize, 13), state.selectionStartUtf16());
    state.setSelectionUtf16(31, 31);
    state.move(.heading_previous);
    try std.testing.expectEqual(@as(usize, 13), state.selectionStartUtf16());
}

test "uses the selection focus and Unicode word classes" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();

    try state.setSourceUtf16("one Ελληνικά ٣_four", 0, 11);
    state.move(.word_forward);
    try std.testing.expectEqual(@as(usize, 13), state.selectionStartUtf16());
    state.move(.document_end);
    state.move(.word_backward);
    try std.testing.expectEqual(@as(usize, 13), state.selectionStartUtf16());
}

test "rejects invalid UTF-8 without replacing the editor snapshot" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();

    try state.setSourceUtf16("valid", 5, 5);
    try std.testing.expectError(error.InvalidUtf8, state.setSourceUtf16("\xff", 0, 0));
    try std.testing.expectEqualStrings("valid", state.source);
}
