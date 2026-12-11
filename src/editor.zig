const std = @import("std");
const grapheme = @import("editor_grapheme.zig");
const unicode_slug = @import("unicode_slug.zig");
const regex = @import("regex");
const Index = @import("editor_index.zig").Index;
const endings = @import("editor_endings.zig");
pub const occurrences = @import("editor_occurrences.zig");
const History = @import("editor_history.zig").History;

const max_search_query_bytes = 4096;
const max_search_matches = 10_000;
const max_search_program_instructions = 4096;

pub const SearchOptions = struct {
    case_sensitive: bool = false,
    whole_word: bool = false,
    regex: bool = false,
};

pub const SearchMatch = struct {
    start_byte: usize,
    end_byte: usize,
    start_utf16: usize,
    end_utf16: usize,
    groups: []regex.vm.Capture,
};

pub const SearchError = error{ OutOfMemory, InvalidPattern, PatternTooLong, PatternTooComplex };
pub const SubstituteError = error{ OutOfMemory, InvalidUtf8, TooManyMatches, DocumentTooLarge };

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
    saved_source: []u8 = &.{},
    history: History = .{},
    input_group: ?struct { kind: u32, caret: usize, time_ms: f64 } = null,
    line_count: usize = 1,
    newline_style: u8 = 1,
    line_endings: []u8 = &.{},
    saved_endings: []u8 = &.{},
    index: Index = .{},
    anchor: usize = 0,
    focus: usize = 0,
    selections: []occurrences.Range = &.{},
    search_matches: []SearchMatch = &.{},
    search_active: ?usize = null,
    search_truncated: bool = false,
    search_regex: bool = false,

    pub fn init(allocator: std.mem.Allocator) State {
        return .{ .allocator = allocator };
    }

    pub fn deinit(self: *State) void {
        if (self.source.len != 0) self.allocator.free(self.source);
        self.allocator.free(self.saved_source);
        self.allocator.free(self.line_endings);
        self.allocator.free(self.saved_endings);
        self.index.deinit(self.allocator);
        self.history.deinit(self.allocator);
        self.clearSelections();
        self.clearSearch();
        self.* = .{ .allocator = self.allocator };
    }

    pub fn setSourceUtf16(
        self: *State,
        source: []const u8,
        anchor_utf16: usize,
        focus_utf16: usize,
    ) error{ InvalidUtf8, OutOfMemory }!void {
        self.endInputGroup();
        return self.replaceSourceUtf16(source, anchor_utf16, focus_utf16, true);
    }

    fn replaceSourceUtf16(self: *State, source: []const u8, anchor_utf16: usize, focus_utf16: usize, record: bool) error{ InvalidUtf8, OutOfMemory }!void {
        if (!std.unicode.utf8ValidateSlice(source)) return error.InvalidUtf8;

        if (std.mem.eql(u8, self.source, source)) {
            self.setSelectionUtf16(anchor_utf16, focus_utf16);
            return;
        }

        const owned = if (source.len == 0)
            @as([]u8, &.{})
        else
            try self.allocator.dupe(u8, source);
        errdefer self.allocator.free(owned);
        const next_endings = if (std.mem.eql(u8, source, self.saved_source))
            try self.allocator.dupe(u8, self.saved_endings)
        else
            try endings.changed(self.allocator, self.source, self.line_endings, source, self.newline_style);
        errdefer self.allocator.free(next_endings);
        var next_index = try Index.init(self.allocator, source);
        errdefer next_index.deinit(self.allocator);
        if (record) try self.history.record(self.allocator, self.source, self.line_endings, self.anchor, self.focus, self.selections);
        if (self.source.len != 0) self.allocator.free(self.source);
        self.clearSelections();
        self.source = owned;
        self.allocator.free(self.line_endings);
        self.line_endings = next_endings;
        self.index.deinit(self.allocator);
        self.index = next_index;
        self.line_count = next_index.lines.len;
        self.setSelectionUtf16(anchor_utf16, focus_utf16);
        self.clearSearch();
    }

    pub fn markSaved(self: *State, source: []const u8) !void {
        self.endInputGroup();
        const copy = try self.allocator.dupe(u8, source);
        errdefer self.allocator.free(copy);
        const copy_endings = try endings.changed(self.allocator, self.source, self.line_endings, source, self.newline_style);
        self.allocator.free(self.saved_source);
        self.allocator.free(self.saved_endings);
        self.saved_source = copy;
        self.saved_endings = copy_endings;
    }

    pub fn markSavedBytes(self: *State, raw: []const u8) !void {
        self.endInputGroup();
        const saved = try endings.normalize(self.allocator, raw);
        self.allocator.free(self.saved_source);
        self.allocator.free(self.saved_endings);
        self.saved_source = saved.source;
        self.saved_endings = saved.endings;
    }

    pub fn isDirty(self: *const State) bool {
        return !std.mem.eql(u8, self.source, self.saved_source) or !std.mem.eql(u8, self.line_endings, self.saved_endings);
    }

    pub fn load(self: *State, source: []const u8) !void {
        const normalized = try endings.normalize(self.allocator, source);
        var next = State.init(self.allocator);
        next.source = normalized.source;
        next.line_endings = normalized.endings;
        errdefer next.deinit();
        next.newline_style = if (next.line_endings.len > 0) next.line_endings[0] else 1;
        next.index = try Index.init(self.allocator, next.source);
        next.line_count = next.index.lines.len;
        try next.markSaved(next.source);
        self.deinit();
        self.* = next;
    }

    pub fn fileSourceAlloc(self: *const State, gpa: std.mem.Allocator) ![]u8 {
        return endings.serialize(gpa, self.source, self.line_endings);
    }

    pub fn restoreHistory(self: *State, redo: bool) !bool {
        self.endInputGroup();
        const items = if (redo) self.history.redo_items.items else self.history.undo_items.items;
        if (items.len == 0) return false;
        var next_index = try Index.init(self.allocator, items[items.len - 1].source);
        errdefer next_index.deinit(self.allocator);
        const snapshot = try self.history.restore(self.allocator, redo, self.source, self.line_endings, self.anchor, self.focus, self.selections) orelse {
            next_index.deinit(self.allocator);
            return false;
        };
        self.allocator.free(self.source);
        self.allocator.free(self.line_endings);
        self.index.deinit(self.allocator);
        self.source = snapshot.source;
        self.line_endings = snapshot.endings;
        self.index = next_index;
        self.clearSelections();
        self.selections = snapshot.selections;
        self.anchor = snapshot.anchor;
        self.focus = snapshot.focus;
        self.line_count = next_index.lines.len;
        self.clearSearch();
        return true;
    }

    pub fn clearSelections(self: *State) void {
        self.allocator.free(self.selections);
        self.selections = &.{};
    }

    pub fn setSelectionUtf16(
        self: *State,
        anchor_utf16: usize,
        focus_utf16: usize,
    ) void {
        const anchor = self.index.byteForUtf16(self.source, anchor_utf16);
        const focus = self.index.byteForUtf16(self.source, focus_utf16);
        if (anchor != self.anchor or focus != self.focus) {
            self.endInputGroup();
            self.clearSelections();
        }
        self.anchor = anchor;
        self.focus = focus;
    }

    pub fn applyNativeInput(self: *State, kind: u32, start_utf16: usize, end_utf16: usize, anchor: usize, focus: usize, total_utf16: usize, insertion: []const u8) !bool {
        return self.applyTimedInput(kind, start_utf16, end_utf16, anchor, focus, total_utf16, insertion, null);
    }

    pub fn endInputGroup(self: *State) void {
        self.input_group = null;
    }

    pub fn applyTimedInput(self: *State, kind: u32, start_utf16: usize, end_utf16: usize, anchor: usize, focus: usize, total_utf16: usize, insertion: []const u8, time_ms: ?f64) !bool {
        if (!std.unicode.utf8ValidateSlice(insertion)) return error.InvalidUtf8;
        const old_total = self.index.utf16ForByte(self.source, self.source.len);
        if (start_utf16 > end_utf16 or end_utf16 > old_total or anchor > total_utf16 or focus > total_utf16) return false;
        var start = start_utf16;
        var end = end_utf16;
        if (kind == 2 or kind == 3) {
            if (total_utf16 > old_total or insertion.len != 0) return false;
            const removed = old_total - total_utf16;
            if (start == end) {
                if (kind == 2) {
                    if (removed > start) return false;
                    start -= removed;
                } else {
                    if (removed > old_total - end) return false;
                    end += removed;
                }
            }
        } else if (kind != 1) return false;
        const inserted_units = utf16OffsetForByte(insertion, insertion.len);
        if (old_total - (end - start) + inserted_units != total_utf16) return false;
        const start_byte = self.index.byteForUtf16(self.source, start);
        const end_byte = self.index.byteForUtf16(self.source, end);
        if (self.index.utf16ForByte(self.source, start_byte) != start or self.index.utf16ForByte(self.source, end_byte) != end) return false;
        const length = std.math.add(usize, self.source.len - (end_byte - start_byte), insertion.len) catch return error.OutOfMemory;
        const updated = try self.allocator.alloc(u8, length);
        defer self.allocator.free(updated);
        @memcpy(updated[0..start_byte], self.source[0..start_byte]);
        @memcpy(updated[start_byte..][0..insertion.len], insertion);
        @memcpy(updated[start_byte + insertion.len ..], self.source[end_byte..]);
        // Replacement, newlines and unclassified input each get their own undo step.
        const ordinary = time_ms != null and std.math.isFinite(time_ms.?) and start_utf16 == end_utf16 and
            anchor == focus and focus == start + inserted_units and
            std.mem.indexOfScalar(u8, insertion, '\n') == null and
            std.mem.indexOfScalar(u8, self.source[start_byte..end_byte], '\n') == null and
            (start_byte != end_byte or insertion.len != 0);
        const merge = if (self.input_group) |group|
            ordinary and group.kind == kind and group.caret == start_utf16 and
                time_ms.? >= group.time_ms and time_ms.? - group.time_ms <= 750
        else
            false;
        try self.replaceSourceUtf16(updated, anchor, focus, !merge);
        self.input_group = if (ordinary) .{ .kind = kind, .caret = focus, .time_ms = time_ms.? } else null;
        return true;
    }

    pub fn textCommand(self: *State, id: []const u8) !bool {
        self.endInputGroup();
        self.clearSelections();
        if (std.mem.startsWith(u8, id, "editor.markdown.")) return @import("editor_markdown.zig").execute(self, id);
        return @import("editor_text.zig").execute(self, id);
    }

    pub fn move(self: *State, command: Command) void {
        self.moveDirected(command, false);
    }

    pub fn moveDirected(self: *State, command: Command, extend: bool) void {
        self.endInputGroup();
        self.clearSelections();
        if (!extend and self.anchor != self.focus and (command == .left or command == .right)) {
            const edge = if (command == .left) @min(self.anchor, self.focus) else @max(self.anchor, self.focus);
            self.focus = if (grapheme.isBoundary(self.source, edge)) edge else if (command == .left) grapheme.previous(self.source, edge) else grapheme.next(self.source, edge);
            self.anchor = self.focus;
            return;
        }
        const cursor = self.focus;
        const destination = switch (command) {
            .left => grapheme.previous(self.source, cursor),
            .right => grapheme.next(self.source, cursor),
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
        if (!extend) self.anchor = destination;
        self.focus = destination;
    }

    pub fn selectionStartUtf16(self: *const State) usize {
        return self.index.utf16ForByte(self.source, @min(self.anchor, self.focus));
    }

    pub fn selectionEndUtf16(self: *const State) usize {
        return self.index.utf16ForByte(self.source, @max(self.anchor, self.focus));
    }

    pub fn search(
        self: *State,
        query: []const u8,
        options: SearchOptions,
    ) SearchError!void {
        self.clearSelections();
        self.clearSearch();
        if (query.len == 0) return;
        if (query.len > max_search_query_bytes) return error.PatternTooLong;
        if (!std.unicode.utf8ValidateSlice(query)) return error.InvalidPattern;

        var pattern: std.ArrayList(u8) = .empty;
        defer pattern.deinit(self.allocator);
        if (options.regex) {
            try pattern.appendSlice(self.allocator, query);
        } else {
            try appendEscapedLiteral(self.allocator, &pattern, query);
        }

        var compiled = regex.compileRe(self.allocator, pattern.items, .{
            .multiline = true,
            .case_insensitive = !options.case_sensitive,
            .max_instructions = max_search_program_instructions,
        }) catch |err| switch (err) {
            error.OutOfMemory => return error.OutOfMemory,
            error.ProgramTooLarge => return error.PatternTooComplex,
            else => return error.InvalidPattern,
        };
        defer compiled.deinit();
        self.search_regex = options.regex;

        var matches: std.ArrayList(SearchMatch) = .empty;
        defer matches.deinit(self.allocator);
        errdefer for (matches.items) |match| self.allocator.free(match.groups);

        var offset: usize = 0;
        while (offset <= self.source.len) {
            const maybe_match = compiled.engine.firstMatchFrom(
                compiled.program,
                self.source,
                offset,
            ) catch |err| switch (err) {
                error.OutOfMemory => return error.OutOfMemory,
                else => return error.InvalidPattern,
            };
            const found = maybe_match orelse break;
            const start = found.span.start orelse {
                found.deinit(self.allocator);
                return error.InvalidPattern;
            };
            const end = found.span.end orelse {
                found.deinit(self.allocator);
                return error.InvalidPattern;
            };
            if (!options.whole_word or
                (isWordBoundary(self.source, start) and isWordBoundary(self.source, end)))
            {
                if (matches.items.len == max_search_matches) {
                    found.deinit(self.allocator);
                    self.search_truncated = true;
                    break;
                }
                matches.append(self.allocator, .{
                    .start_byte = start,
                    .end_byte = end,
                    .start_utf16 = self.index.utf16ForByte(self.source, start),
                    .end_utf16 = self.index.utf16ForByte(self.source, end),
                    .groups = found.groups,
                }) catch |err| {
                    found.deinit(self.allocator);
                    return err;
                };
            } else {
                found.deinit(self.allocator);
            }

            if (end > start) {
                offset = end;
            } else if (end < self.source.len) {
                offset = nextScalar(self.source, end);
            } else {
                break;
            }
        }

        self.search_matches = try matches.toOwnedSlice(self.allocator);
        if (self.search_matches.len == 0) return;

        self.search_active = 0;
        for (self.search_matches, 0..) |match, index| {
            if (match.start_byte >= self.focus) {
                self.search_active = index;
                break;
            }
        }
        self.selectSearchMatch(self.search_active.?);
    }

    pub fn clearSearch(self: *State) void {
        for (self.search_matches) |match| self.allocator.free(match.groups);
        if (self.search_matches.len != 0) self.allocator.free(self.search_matches);
        self.search_matches = &.{};
        self.search_active = null;
        self.search_truncated = false;
        self.search_regex = false;
    }

    pub fn moveSearch(self: *State, backward: bool) bool {
        if (self.search_matches.len == 0) return false;
        const active = self.search_active orelse 0;
        const next = if (backward)
            (if (active == 0) self.search_matches.len - 1 else active - 1)
        else
            (active + 1) % self.search_matches.len;
        self.search_active = next;
        self.selectSearchMatch(next);
        return true;
    }

    /// Replaces either the active match or every complete stored match. Regex
    /// searches expand numbered capture references in the replacement text.
    pub fn substitute(self: *State, replacement: []const u8, replace_all: bool) SubstituteError!usize {
        if (!std.unicode.utf8ValidateSlice(replacement)) return error.InvalidUtf8;
        if (self.search_matches.len == 0) return 0;
        if (replace_all and self.search_truncated) return error.TooManyMatches;

        const active = self.search_active orelse 0;
        if (active >= self.search_matches.len) return 0;
        const targets = if (replace_all)
            self.search_matches
        else
            self.search_matches[active .. active + 1];
        const replaced_count = targets.len;

        var new_length: u64 = self.source.len;
        for (targets) |target| {
            new_length -= target.end_byte - target.start_byte;
            var parts = ReplacementIterator.init(
                self.source,
                target,
                replacement,
                self.search_regex,
            );
            while (parts.next()) |part| new_length += part.len;
        }
        if (new_length > std.math.maxInt(u32)) return error.DocumentTooLarge;
        const output_length: usize = @intCast(new_length);

        const updated = if (output_length == 0)
            @as([]u8, &.{})
        else
            try self.allocator.alloc(u8, output_length);
        defer if (updated.len != 0) self.allocator.free(updated);

        var read_offset: usize = 0;
        var write_offset: usize = 0;
        var replacement_end: usize = 0;
        for (targets) |target| {
            const prefix = self.source[read_offset..target.start_byte];
            @memcpy(updated[write_offset..][0..prefix.len], prefix);
            write_offset += prefix.len;
            var parts = ReplacementIterator.init(
                self.source,
                target,
                replacement,
                self.search_regex,
            );
            while (parts.next()) |part| {
                @memcpy(updated[write_offset..][0..part.len], part);
                write_offset += part.len;
            }
            replacement_end = write_offset;
            read_offset = target.end_byte;
        }
        const suffix = self.source[read_offset..];
        @memcpy(updated[write_offset..][0..suffix.len], suffix);

        const cursor = utf16OffsetForByte(updated, replacement_end);
        try self.setSourceUtf16(updated, cursor, cursor);
        return replaced_count;
    }

    fn selectSearchMatch(self: *State, index: usize) void {
        const match = self.search_matches[index];
        self.anchor = match.start_byte;
        self.focus = match.end_byte;
    }
};

const CaptureReference = struct {
    index: usize,
    end: usize,
};

test "ordinary native edits group by caret, direction, time and saved revision" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();
    try state.load("a\r\n");
    state.setSelectionUtf16(1, 1);
    try std.testing.expect(try state.applyTimedInput(1, 1, 1, 3, 3, 4, "🌱", 100));
    try std.testing.expect(try state.applyTimedInput(1, 3, 3, 4, 4, 5, "b", 140));
    try std.testing.expect(try state.applyTimedInput(1, 4, 4, 5, 5, 6, "c", 1000));
    try std.testing.expect(try state.restoreHistory(false));
    try std.testing.expectEqualStrings("a🌱b\n", state.source);
    try std.testing.expect(try state.restoreHistory(false));
    try std.testing.expectEqualStrings("a\n", state.source);
    try std.testing.expectEqual(@as(usize, 1), state.focus);
    try std.testing.expect(try state.restoreHistory(true));
    try state.markSaved(state.source);
    try std.testing.expect(try state.applyTimedInput(2, 4, 4, 3, 3, 4, "", 1400));
    try std.testing.expect(try state.applyTimedInput(2, 3, 3, 1, 1, 2, "", 1500));
    try std.testing.expect(try state.applyTimedInput(3, 1, 1, 1, 1, 1, "", 1550));
    try std.testing.expect(try state.restoreHistory(false));
    try std.testing.expectEqualStrings("a\n", state.source);
    try std.testing.expect(try state.restoreHistory(false));
    try std.testing.expect(!state.isDirty());
    const file = try state.fileSourceAlloc(std.testing.allocator);
    defer std.testing.allocator.free(file);
    try std.testing.expectEqualStrings("a🌱b\r\n", file);
}

test "document history restores directed Unicode selections and saved contents" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();
    try state.load("hello 世界\r\nnext\r\n");
    try std.testing.expect(!state.isDirty());
    try std.testing.expectEqual(@as(usize, 3), state.line_count);
    state.setSelectionUtf16(8, 6);
    try state.setSourceUtf16("hello Zig\nnext\n", 9, 9);
    try std.testing.expect(state.isDirty());
    try std.testing.expect(try state.restoreHistory(false));
    try std.testing.expect(!state.isDirty());
    try std.testing.expect(state.anchor > state.focus);
    const file = try state.fileSourceAlloc(std.testing.allocator);
    defer std.testing.allocator.free(file);
    try std.testing.expectEqualStrings("hello 世界\r\nnext\r\n", file);
    try std.testing.expect(try state.restoreHistory(true));
    try state.markSaved(state.source);
    try std.testing.expect(!state.isDirty());
    try std.testing.expect(try state.restoreHistory(false));
    try std.testing.expect(state.isDirty());
    try state.load("new");
    try std.testing.expect(!try state.restoreHistory(false));
}

test {
    _ = @import("editor_text.zig");
}

test "substitution is one undo transaction and history eviction preserves dirty state" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();
    try state.load("one one");
    try state.search("one", .{});
    try std.testing.expectEqual(@as(usize, 2), try state.substitute("two", true));
    try std.testing.expect(try state.restoreHistory(false));
    try std.testing.expectEqualStrings("one one", state.source);
    var text: [32]u8 = undefined;
    for (0..History.max_entries + 10) |i| {
        try state.setSourceUtf16(try std.fmt.bufPrint(&text, "revision {d}", .{i}), 0, 0);
    }
    try std.testing.expectEqual(History.max_entries, state.history.undo_items.items.len);
    try state.setSourceUtf16("one one", 0, 0);
    try std.testing.expect(!state.isDirty());
}

test "mixed line endings survive edits, undo and saved-content restoration" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();
    const raw = "one\r\ntwo\nthree\rfour";
    try state.load(raw);
    try state.setSourceUtf16("ONE\ntwo\nthree\nfour", 3, 3);
    const modified = try state.fileSourceAlloc(std.testing.allocator);
    defer std.testing.allocator.free(modified);
    try std.testing.expectEqualStrings("ONE\r\ntwo\nthree\rfour", modified);
    try std.testing.expect(try state.restoreHistory(false));
    const restored = try state.fileSourceAlloc(std.testing.allocator);
    defer std.testing.allocator.free(restored);
    try std.testing.expectEqualStrings(raw, restored);
    try std.testing.expect(!state.isDirty());
    try state.setSourceUtf16("changed", 0, 0);
    try state.setSourceUtf16("one\ntwo\nthree\nfour", 0, 0);
    try std.testing.expect(!state.isDirty());
}

test "indexed Unicode offsets agree with scalar conversion across every line" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();
    const source = "Привет\n👩‍💻 café\n世界\n";
    try state.load(source);
    for (0..source.len + 2) |offset| {
        try std.testing.expectEqual(utf16OffsetForByte(source, offset), state.index.utf16ForByte(source, offset));
        try std.testing.expectEqual(byteOffsetForUtf16(source, offset), state.index.byteForUtf16(source, offset));
    }
    try std.testing.expectEqual(@as(usize, 1), state.index.lineForUtf16(7));
}

test "native input applies bounded Unicode deltas and rejects inconsistent offsets" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();
    try state.load("a👩‍💻z");
    try std.testing.expect(try state.applyNativeInput(2, 6, 6, 1, 1, 2, ""));
    try std.testing.expectEqualStrings("az", state.source);
    try std.testing.expect(try state.applyNativeInput(1, 1, 1, 3, 3, 4, "世界"));
    try std.testing.expectEqualStrings("a世界z", state.source);
    try std.testing.expect(!try state.applyNativeInput(1, 99, 99, 0, 0, 0, "bad"));
    try std.testing.expectEqualStrings("a世界z", state.source);
    try std.testing.expect(try state.restoreHistory(false));
    try std.testing.expectEqualStrings("az", state.source);
}

const ReplacementIterator = struct {
    source: []const u8,
    target: SearchMatch,
    replacement: []const u8,
    expand_groups: bool,
    offset: usize = 0,

    fn init(
        source: []const u8,
        target: SearchMatch,
        replacement: []const u8,
        expand_groups: bool,
    ) ReplacementIterator {
        return .{
            .source = source,
            .target = target,
            .replacement = replacement,
            .expand_groups = expand_groups,
        };
    }

    fn next(self: *ReplacementIterator) ?[]const u8 {
        if (self.offset >= self.replacement.len) return null;
        if (!self.expand_groups) {
            self.offset = self.replacement.len;
            return self.replacement;
        }

        const start = self.offset;
        if (self.replacement[start] != '$') {
            self.offset += 1;
            while (self.offset < self.replacement.len and self.replacement[self.offset] != '$') {
                self.offset += 1;
            }
            return self.replacement[start..self.offset];
        }

        if (start + 1 < self.replacement.len and self.replacement[start + 1] == '$') {
            self.offset += 2;
            return self.replacement[start .. start + 1];
        }

        const reference = captureReference(self.replacement, start) orelse {
            self.offset += 1;
            return self.replacement[start..self.offset];
        };
        self.offset = reference.end;
        return captureSlice(self.source, self.target, reference.index) orelse
            self.replacement[start..reference.end];
    }
};

fn captureReference(replacement: []const u8, dollar: usize) ?CaptureReference {
    var end = dollar + 1;
    if (end >= replacement.len or !std.ascii.isDigit(replacement[end])) return null;
    while (end < replacement.len and std.ascii.isDigit(replacement[end])) end += 1;
    const index = std.fmt.parseInt(usize, replacement[dollar + 1 .. end], 10) catch return null;
    return .{ .index = index, .end = end };
}

fn captureSlice(source: []const u8, target: SearchMatch, index: usize) ?[]const u8 {
    if (index == 0) return source[target.start_byte..target.end_byte];
    if (index > target.groups.len) return null;
    const capture = target.groups[index - 1];
    const start = capture.start orelse return source[0..0];
    const end = capture.end orelse return source[0..0];
    if (start > end or end > source.len) return null;
    return source[start..end];
}

fn appendEscapedLiteral(
    allocator: std.mem.Allocator,
    pattern: *std.ArrayList(u8),
    query: []const u8,
) error{OutOfMemory}!void {
    for (query) |byte| {
        if (std.mem.indexOfScalar(u8, "\\.^$|?*+()[]{}", byte) != null) {
            try pattern.append(allocator, '\\');
        }
        try pattern.append(allocator, byte);
    }
}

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

pub fn lineStart(source: []const u8, offset: usize) usize {
    var cursor = @min(offset, source.len);
    while (cursor > 0 and source[cursor - 1] != '\n') cursor -= 1;
    return cursor;
}

pub fn lineEnd(source: []const u8, offset: usize) usize {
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

pub fn isWordAt(source: []const u8, offset: usize) bool {
    if (offset >= source.len) return false;
    const length = scalarLength(source, offset);
    const codepoint = decodeScalar(source, offset, length);
    return codepoint == '_' or unicode_slug.isLetter(codepoint) or unicode_slug.isNumber(codepoint);
}

fn isWordBoundary(source: []const u8, offset: usize) bool {
    if (!grapheme.isBoundary(source, offset)) return false;
    const before = offset > 0 and isWordAt(source, grapheme.previous(source, offset));
    const after = offset < source.len and isWordAt(source, offset);
    return before != after;
}

pub fn wordForward(source: []const u8, offset: usize) usize {
    var cursor = @min(offset, source.len);
    if (!grapheme.isBoundary(source, cursor)) cursor = grapheme.previous(source, cursor);
    while (cursor < source.len and isWordAt(source, cursor)) cursor = grapheme.next(source, cursor);
    while (cursor < source.len and !isWordAt(source, cursor)) cursor = grapheme.next(source, cursor);
    return cursor;
}

pub fn wordBackward(source: []const u8, offset: usize) usize {
    var cursor = grapheme.previous(source, offset);
    while (cursor > 0 and !isWordAt(source, cursor)) cursor = grapheme.previous(source, cursor);
    while (cursor > 0) {
        const previous = grapheme.previous(source, cursor);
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

test "searches literals with Unicode case folding and whole-word filtering" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();

    try state.setSourceUtf16("Cat cat scatter\nCAT\n😀 cat", 0, 0);
    try state.search("cat", .{ .whole_word = true });
    try std.testing.expectEqual(@as(usize, 4), state.search_matches.len);
    try std.testing.expectEqual(@as(usize, 0), state.search_matches[0].start_utf16);
    try std.testing.expectEqual(@as(usize, 23), state.search_matches[3].start_utf16);
    try std.testing.expectEqual(@as(usize, 3), state.selectionEndUtf16());
}

test "searches regular expressions and wraps in both directions" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();

    try state.setSourceUtf16("# One\ntext\n# Two", 0, 0);
    try state.search("(?m)^#.+$", .{ .case_sensitive = true, .regex = true });
    try std.testing.expectEqual(@as(usize, 2), state.search_matches.len);
    try std.testing.expectEqual(@as(usize, 0), state.search_active.?);
    try std.testing.expect(state.moveSearch(true));
    try std.testing.expectEqual(@as(usize, 1), state.search_active.?);
    try std.testing.expectEqual(@as(usize, 11), state.selectionStartUtf16());
    try std.testing.expect(state.moveSearch(false));
    try std.testing.expectEqual(@as(usize, 0), state.search_active.?);
}

test "reports invalid and oversized search patterns" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();

    try state.setSourceUtf16("text", 0, 0);
    try std.testing.expectError(
        error.InvalidPattern,
        state.search("[", .{ .case_sensitive = true, .regex = true }),
    );
    const oversized: [max_search_query_bytes + 1]u8 = @splat('a');
    try std.testing.expectError(error.PatternTooLong, state.search(&oversized, .{}));
    try std.testing.expectError(
        error.PatternTooComplex,
        state.search("a{5000}", .{ .case_sensitive = true, .regex = true }),
    );
}

test "regex inline case modes override the editor default" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();

    try state.setSourceUtf16("CATDog CATDOG catDog", 0, 0);
    try state.search("(?i)cat(?-i:Dog)", .{ .case_sensitive = true, .regex = true });
    try std.testing.expectEqual(@as(usize, 2), state.search_matches.len);
    try std.testing.expectEqual(@as(usize, 0), state.search_matches[0].start_byte);
    try std.testing.expectEqual(@as(usize, 14), state.search_matches[1].start_byte);
}

test "editor search replaces literal punctuation in regex character classes" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();
    try state.setSourceUtf16("a.b+c", 0, 0);
    try state.search("[.+]", .{ .regex = true });
    try std.testing.expectEqual(@as(usize, 2), try state.substitute("-", true));
    try std.testing.expectEqualStrings("a-b-c", state.source);
}

test "substitutes the active match and then all remaining matches" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();

    try state.setSourceUtf16("Cat cat scatter CAT 😀 cat", 0, 0);
    try state.search("cat", .{ .whole_word = true });
    try std.testing.expectEqual(@as(usize, 1), try state.substitute("dog", false));
    try std.testing.expectEqualStrings("dog cat scatter CAT 😀 cat", state.source);
    try std.testing.expectEqual(@as(usize, 3), state.selectionEndUtf16());
    try std.testing.expectEqual(@as(usize, 0), state.search_matches.len);

    try state.search("cat", .{ .whole_word = true });
    try std.testing.expectEqual(@as(usize, 3), try state.substitute("🐶", true));
    try std.testing.expectEqualStrings("dog 🐶 scatter 🐶 😀 🐶", state.source);
    try std.testing.expectEqual(@as(usize, 0), state.search_matches.len);
    try std.testing.expectEqual(@as(usize, 23), state.selectionEndUtf16());
}

test "expands numbered regex capture groups in substitutions" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();

    try state.setSourceUtf16("Ada-42 and Zig-7", 0, 0);
    try state.search("([A-Za-z]+)-([0-9]+)", .{ .case_sensitive = true, .regex = true });
    try std.testing.expectEqual(@as(usize, 2), try state.substitute("$2:$1 [$0] $$ $3", true));
    try std.testing.expectEqualStrings("42:Ada [Ada-42] $ $3 and 7:Zig [Zig-7] $ $3", state.source);

    try state.setSourceUtf16("b ab", 0, 0);
    try state.search("(a)?b", .{ .case_sensitive = true, .regex = true });
    try std.testing.expectEqual(@as(usize, 2), try state.substitute("<$1>", true));
    try std.testing.expectEqualStrings("<> <a>", state.source);

    try state.setSourceUtf16("literal", 0, 0);
    try state.search("literal", .{});
    try std.testing.expectEqual(@as(usize, 1), try state.substitute("$0 $$ $1", false));
    try std.testing.expectEqualStrings("$0 $$ $1", state.source);
}

test "guards substitution input and truncated replace-all operations" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();

    try state.setSourceUtf16("one one", 0, 0);
    try state.search("one", .{});
    try std.testing.expectError(error.InvalidUtf8, state.substitute("\xff", false));
    try std.testing.expectEqualStrings("one one", state.source);

    state.search_truncated = true;
    try std.testing.expectError(error.TooManyMatches, state.substitute("two", true));
    try std.testing.expectEqualStrings("one one", state.source);

    state.search_truncated = false;
    try state.setSourceUtf16("a1 b22", 0, 0);
    try state.search("[0-9]", .{ .case_sensitive = true, .regex = true });
    try std.testing.expectEqual(@as(usize, 3), try state.substitute("$1", true));
    try std.testing.expectEqualStrings("a$1 b$1$1", state.source);

    try state.setSourceUtf16("x", 0, 0);
    try state.search("x", .{});
    try std.testing.expectEqual(@as(usize, 1), try state.substitute("", true));
    try std.testing.expectEqualStrings("", state.source);
}

test "sparse checkpoints preserve UTF-16 boundaries across long multibyte lines" {
    var text: std.Io.Writer.Allocating = .init(std.testing.allocator);
    defer text.deinit();
    for (0..30) |_| {
        try text.writer.splatByteAll('a', 127);
        try text.writer.writeAll("😀世b");
    }
    const source = text.written();
    var state = State.init(std.testing.allocator);
    defer state.deinit();
    try state.load(source);
    try std.testing.expect(state.index.points.len > 20);
    for (0..source.len + 2) |offset| {
        try std.testing.expectEqual(utf16OffsetForByte(source, offset), state.index.utf16ForByte(source, offset));
        try std.testing.expectEqual(byteOffsetForUtf16(source, offset), state.index.byteForUtf16(source, offset));
    }
}

test "directed movement crosses a fixed anchor without splitting graphemes" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();
    const text = "e\u{301}👩🏽‍🔧字";
    try state.load(text);
    state.setSelectionUtf16(2, 2);
    state.moveDirected(.right, true);
    try std.testing.expectEqual("e\u{301}".len, state.anchor);
    try std.testing.expectEqual("e\u{301}👩🏽‍🔧".len, state.focus);
    state.moveDirected(.left, true);
    state.moveDirected(.left, true);
    try std.testing.expectEqual("e\u{301}".len, state.anchor);
    try std.testing.expectEqual(@as(usize, 0), state.focus);
    state.move(.right);
    try std.testing.expectEqual("e\u{301}".len, state.focus);
    try std.testing.expectEqual(state.focus, state.anchor);
    state.moveDirected(.document_end, true);
    try std.testing.expectEqual(text.len, state.focus);
    try std.testing.expectEqual("e\u{301}".len, state.anchor);
}

test "words and whole-word searches keep combining marks with the base" {
    const source = "cafe\u{301} 56字 next";
    var state = State.init(std.testing.allocator);
    defer state.deinit();
    try state.load(source);
    state.setSelectionUtf16(4, 4); // Between the base letter and its combining mark.
    state.move(.word_forward);
    try std.testing.expectEqual("cafe\u{301} ".len, state.focus);
    const interior = "cafe\u{301}s end";
    try std.testing.expectEqual("cafe\u{301}s ".len, wordForward(interior, 4));
    state.move(.word_backward);
    try std.testing.expectEqual(@as(usize, 0), state.focus);
    try state.search("cafe", .{ .whole_word = true });
    try std.testing.expectEqual(@as(usize, 0), state.search_matches.len);
    try state.search("cafe\u{301}", .{ .whole_word = true });
    try std.testing.expectEqual(@as(usize, 1), state.search_matches.len);
}
