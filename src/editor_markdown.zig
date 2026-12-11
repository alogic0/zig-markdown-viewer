//! Markdown source transformations. Original spans carry their file newline encodings.
const std = @import("std");
const State = @import("editor.zig").State;
const text = @import("editor_text.zig");
const Builder = text.Builder;
const Lines = text.Lines;

const Range = struct {
    lo: usize,
    hi: usize,

    fn selected(state: *const State) Range {
        return .{ .lo = @min(state.anchor, state.focus), .hi = @max(state.anchor, state.focus) };
    }
};

fn finish(state: *State, edit: *Builder, range: Range) !bool {
    if (state.anchor > state.focus) return edit.apply(state, range.hi, range.lo);
    return edit.apply(state, range.lo, range.hi);
}

fn runLeft(s: []const u8, at: usize, ch: u8) usize {
    var pos = at;
    while (pos > 0 and s[pos - 1] == ch) pos -= 1;
    return at - pos;
}

fn runRight(s: []const u8, at: usize, ch: u8) usize {
    var pos = at;
    while (pos < s.len and s[pos] == ch) pos += 1;
    return pos - at;
}

fn longest(s: []const u8, ch: u8) usize {
    var max_run: usize = 0;
    var run: usize = 0;
    for (s) |byte| {
        run = if (byte == ch) run + 1 else 0;
        max_run = @max(run, max_run);
    }
    return max_run;
}

fn hasEmphasis(run: usize, count: usize) bool {
    return if (count == 1) run % 2 == 1 else run >= 2;
}

const tick: u8 = 0x60;
const Inline = struct {
    outer: Range,
    body: Range,
    mark: u8,
    count: usize,
    pad: bool = false,

    fn marked(self: Inline) bool {
        return self.outer.lo != self.body.lo or self.outer.hi != self.body.hi;
    }
};

fn emphasisSpan(s: []const u8, r: Range, count: usize) Inline {
    var span = Inline{ .outer = r, .body = r, .mark = '*', .count = count };
    for ("*_") |ch| {
        const lhs = runLeft(s, r.lo, ch);
        const rhs = runRight(s, r.hi, ch);
        if (hasEmphasis(lhs, count) and hasEmphasis(rhs, count) and
            runLeft(s, r.lo - lhs, '\\') % 2 == 0 and
            !(ch == '_' and r.lo > lhs and r.hi + rhs < s.len and std.ascii.isAlphanumeric(s[r.lo - lhs - 1]) and std.ascii.isAlphanumeric(s[r.hi + rhs])))
        {
            span.outer = .{ .lo = r.lo - count, .hi = r.hi + count };
            return span;
        }
        if (r.hi - r.lo >= count * 2 and hasEmphasis(runRight(s, r.lo, ch), count) and hasEmphasis(runLeft(s, r.hi, ch), count)) {
            const inner = Range{ .lo = r.lo + count, .hi = r.hi - count };
            // Delimiters belonging to different spans must stay with their own text.
            if (longest(std.mem.trim(u8, s[inner.lo..inner.hi], &.{ch}), ch) >= count) continue;
            span.body = inner;
            return span;
        }
    }
    return span;
}

// A code span closes at the next complete backtick run of exactly its width.
fn containsTickRun(s: []const u8, width: usize) bool {
    var pos: usize = 0;
    while (std.mem.indexOfScalarPos(u8, s, pos, tick)) |start| {
        const len = runRight(s, start, tick);
        if (len == width) return true;
        pos = start + len;
    }
    return false;
}

fn codeSpan(s: []const u8, r: Range) Inline {
    const n = longest(s[r.lo..r.hi], tick) + 1;
    var span = Inline{ .outer = r, .body = r, .mark = tick, .count = n };
    var lo = r.lo;
    var hi = r.hi;
    if (lo > 1 and hi + 1 < s.len and s[lo - 1] == ' ' and s[hi] == ' ' and s[lo - 2] == tick and s[hi + 1] == tick) {
        lo -= 1;
        hi += 1;
    }
    const left = runLeft(s, lo, tick);
    if (left > 0 and left == runRight(s, hi, tick) and
        (hi == lo or (s[lo] != tick and s[hi - 1] != tick)) and
        !containsTickRun(s[lo..hi], left))
    {
        span.outer = .{ .lo = lo - left, .hi = hi + left };
        return span;
    }
    const width = runRight(s, r.lo, tick);
    if (width > 0 and r.hi - r.lo >= 2 * width and runLeft(s, r.hi, tick) == width and !containsTickRun(s[r.lo + width .. r.hi - width], width)) {
        span.body = .{ .lo = r.lo + width, .hi = r.hi - width };
        if (span.body.hi - span.body.lo >= 2 and s[span.body.lo] == ' ' and s[span.body.hi - 1] == ' ' and std.mem.trim(u8, s[span.body.lo..span.body.hi], " ").len != 0) {
            span.body.lo += 1;
            span.body.hi -= 1;
        }
        return span;
    }
    span.pad = r.lo < r.hi and (s[r.lo] == tick or s[r.hi - 1] == tick or
        (s[r.lo] == ' ' and s[r.hi - 1] == ' ' and std.mem.trim(u8, s[r.lo..r.hi], " ").len != 0));
    return span;
}

// Apply inline markup per nonempty line so a selection may cross paragraph
// breaks. Keep existing matching spans when formatting a mixed selection.
fn inlineFormat(state: *State, count: usize) !bool {
    const selection = Range.selected(state);
    const lines = Lines.selected(state);
    var spans: std.ArrayList(Inline) = .empty;
    defer spans.deinit(state.allocator);
    var remove = true;
    for (lines.first..lines.last + 1) |row| {
        var r = Range{ .lo = @max(selection.lo, Lines.start(state, row)), .hi = @min(selection.hi, Lines.end(state, row)) };
        if (count != 0) {
            while (r.lo < r.hi and std.ascii.isWhitespace(state.source[r.lo])) r.lo += 1;
            while (r.hi > r.lo and std.ascii.isWhitespace(state.source[r.hi - 1])) r.hi -= 1;
        }
        if (r.lo == r.hi and selection.lo != selection.hi) continue;
        const span = if (count == 0) codeSpan(state.source, r) else emphasisSpan(state.source, r, count);
        try spans.append(state.allocator, span);
        remove = remove and span.marked();
    }
    if (spans.items.len == 0) return false;
    var edit = Builder.init(state);
    defer edit.deinit();
    var cursor: usize = 0;
    var range = Range{ .lo = 0, .hi = 0 };
    for (spans.items, 0..) |span, index| {
        try edit.original(cursor, span.outer.lo);
        const span_start = edit.bytes.items.len;
        if (!remove) {
            if (span.marked()) {
                try edit.original(span.outer.lo, span.body.lo);
            } else {
                try edit.bytes.appendNTimes(state.allocator, span.mark, span.count);
                if (span.pad) try edit.literal(" ");
            }
        }
        if (index == 0) range.lo = if (spans.items.len == 1) edit.bytes.items.len else span_start;
        try edit.original(span.body.lo, span.body.hi);
        range.hi = edit.bytes.items.len;
        if (!remove) {
            if (span.marked()) {
                try edit.original(span.body.hi, span.outer.hi);
            } else {
                if (span.pad) try edit.literal(" ");
                try edit.bytes.appendNTimes(state.allocator, span.mark, span.count);
            }
        }
        if (spans.items.len > 1) range.hi = edit.bytes.items.len;
        cursor = span.outer.hi;
    }
    try edit.original(cursor, state.source.len);
    return finish(state, &edit, range);
}

// A balanced delimiter scan handles nested labels and URL parentheses and skips
// escaped punctuation. Bracket-like text outside the selected link stays intact.
fn findClosing(s: []const u8, start: usize, open: u8, close: u8) ?usize {
    var depth: usize = 1;
    var pos = start + 1;
    while (pos < s.len) : (pos += 1) {
        if (s[pos] == '\\') {
            if (pos + 1 < s.len) pos += 1;
        } else if (s[pos] == open) {
            depth += 1;
        } else if (s[pos] == close) {
            depth -= 1;
            if (depth == 0) return pos;
        }
    }
    return null;
}

fn link(state: *State) !bool {
    const r = Range.selected(state);
    const s = state.source;
    // Links can be edited by selecting their existing destination in the source.
    const row = state.index.lineForByte(r.lo);
    const start = Lines.start(state, row);
    const line = s[start..Lines.end(state, row)];
    // Keep unmatched brackets earlier on the line from hiding a later valid link.
    var labels: std.ArrayList(usize) = .empty;
    defer labels.deinit(state.allocator);
    var pos: usize = 0;
    while (pos < line.len) : (pos += 1) {
        const byte = line[pos];
        if (byte == '\\') {
            if (pos + 1 < line.len) pos += 1;
            continue;
        }
        if (byte == '[') {
            if (pos + start > r.lo and labels.items.len == 0) break;
            try labels.append(state.allocator, pos);
            continue;
        }
        if (byte != ']') continue;
        const open = labels.pop() orelse continue;
        const end_label = pos;
        if (end_label + 1 >= line.len or line[end_label + 1] != '(') continue;
        const end = findClosing(line, end_label + 1, '(', ')') orelse continue;
        pos = end;
        if (open > 0 and line[open - 1] == '!' and runLeft(line, open - 1, '\\') % 2 == 0) continue;
        if (start + open > r.lo or r.lo > start + end or r.hi > start + end + 1) continue;
        var lo = end_label + 2;
        while (lo < end and std.ascii.isWhitespace(line[lo])) lo += 1;
        var hi = lo;
        if (lo < end and line[lo] == '<') {
            lo += 1;
            hi = std.mem.indexOfScalarPos(u8, line, lo, '>') orelse end;
        } else {
            while (hi < end and !std.ascii.isWhitespace(line[hi])) : (hi += 1) {
                if (line[hi] == '\\' and hi + 1 < end) hi += 1;
            }
        }
        state.anchor = start + lo;
        state.focus = start + hi;
        return true;
    }
    var edit = Builder.init(state);
    defer edit.deinit();
    try edit.original(0, r.lo);
    try edit.literal("[");
    if (r.lo == r.hi) try edit.literal("link") else try edit.original(r.lo, r.hi);
    try edit.literal("](");
    const dest = edit.bytes.items.len;
    try edit.literal("url)");
    try edit.original(r.hi, s.len);
    return edit.apply(state, dest, dest + 3);
}

const Prefix = enum { ordered, bullet, quote, heading };
const Marker = struct { kind: Prefix, length: usize, level: usize = 0 };
fn marker(line: []const u8) ?Marker {
    if (line.len == 0) return null;
    var len: usize = 0;
    var kind: Prefix = undefined;
    switch (line[0]) {
        '#' => {
            len = runRight(line, 0, '#');
            if (len > 6) return null;
            kind = .heading;
        },
        '>' => {
            return .{ .kind = .quote, .length = if (line.len > 1 and line[1] == ' ') 2 else 1 };
        },
        '0'...'9' => {
            while (len < line.len and std.ascii.isDigit(line[len])) len += 1;
            if (len > 9 or len >= line.len or (line[len] != '.' and line[len] != ')')) return null;
            len += 1;
            kind = .ordered;
        },
        '-', '*', '+' => {
            len = 1;
            kind = .bullet;
        },
        else => return null,
    }
    if (len < line.len and line[len] != ' ' and line[len] != '\t') return null;
    return .{ .kind = kind, .level = if (kind == .heading) len else 0, .length = len + @intFromBool(len < line.len) };
}

fn prefixLines(state: *State, kind: Prefix, level: usize) !bool {
    const lines = Lines.selected(state);
    var remove = true;
    for (lines.first..lines.last + 1) |row| {
        const line = std.mem.trimStart(u8, state.source[Lines.start(state, row)..Lines.end(state, row)], " \t");
        const found = marker(line) orelse {
            remove = false;
            break;
        };
        if (found.kind != kind or (kind == .heading and found.level != level)) {
            remove = false;
            break;
        }
    }
    var edit = Builder.init(state);
    defer edit.deinit();
    var mapped = [_]usize{ state.anchor, state.focus };
    const old = mapped;
    var cursor: usize = 0;
    for (lines.first..lines.last + 1) |row| {
        const start = Lines.start(state, row);
        const line = state.source[start..Lines.end(state, row)];
        const trimmed = std.mem.trimStart(u8, line, " \t");
        const pos = start + line.len - trimmed.len;
        const found = marker(trimmed);
        const strip = if (found) |m| if (m.kind == kind or ((kind == .bullet or kind == .ordered) and (m.kind == .bullet or m.kind == .ordered))) m.length else 0 else 0;
        try edit.original(cursor, pos);
        const left = edit.bytes.items.len;
        if (!remove) {
            var buf: [32]u8 = undefined;
            const prefix = switch (kind) {
                .ordered => try std.fmt.bufPrint(&buf, "{d}. ", .{row - lines.first + 1}),
                .bullet => "- ",
                .quote => "> ",
                .heading => blk: {
                    @memset(buf[0..level], '#');
                    buf[level] = ' ';
                    break :blk buf[0 .. level + 1];
                },
            };
            try edit.literal(prefix);
        }
        const right = edit.bytes.items.len;
        for (old, 0..) |point, i| {
            if (point >= pos) {
                mapped[i] = if (point < pos + strip) left else right + (point - pos - strip);
            }
        }
        cursor = pos + strip;
    }
    try edit.original(cursor, state.source.len);
    return edit.apply(state, mapped[0], mapped[1]);
}

fn fenceMark(line: []const u8) usize {
    if (line.len < 3 or (line[0] != tick and line[0] != '~')) return 0;
    const n = runRight(line, 0, line[0]);
    return if (n >= 3) n else 0;
}

fn fenced(state: *State) !bool {
    const lines = Lines.selected(state);
    const s = state.source;
    // Locate a complete enclosing block, including when the caret is inside it.
    var open: ?usize = null;
    var width: usize = 0;
    var ch: u8 = 0;
    for (0..state.line_count) |row| {
        const line = std.mem.trim(u8, s[Lines.start(state, row)..Lines.end(state, row)], " \t");
        const n = fenceMark(line);
        if (n == 0) continue;
        if (open) |first| {
            if (line[0] != ch or n < width or line[n..].len != 0) continue;
            if (first <= lines.first and row >= lines.last) {
                const content_start = Lines.start(state, first + 1);
                const content_end = @max(content_start, Lines.start(state, row) - 1);
                var edit = Builder.init(state);
                defer edit.deinit();
                const output_start = Lines.start(state, first);
                try edit.original(0, output_start);
                try edit.original(content_start, content_end);
                try edit.original(Lines.end(state, row), s.len);
                const a = output_start + std.math.clamp(state.anchor, content_start, content_end) - content_start;
                const f = output_start + std.math.clamp(state.focus, content_start, content_end) - content_start;
                return edit.apply(state, a, f);
            }
            open = null;
        } else {
            if (row > lines.first) break;
            if (line[0] == tick and std.mem.indexOfScalar(u8, line[n..], tick) != null) continue;
            open = row;
            width = n;
            ch = line[0];
        }
    }
    const first = Lines.start(state, lines.first);
    const last = Lines.end(state, lines.last);
    const n = @max(3, longest(s[first..last], tick) + 1);
    const delimiter = try state.allocator.alloc(u8, n);
    defer state.allocator.free(delimiter);
    @memset(delimiter, tick);
    var edit = Builder.init(state);
    defer edit.deinit();
    try edit.original(0, first);
    try edit.literal(delimiter);
    try edit.literal("\n");
    try edit.original(first, last);
    try edit.literal("\n");
    try edit.literal(delimiter);
    try edit.original(last, s.len);
    const anchor = if (state.anchor <= last) state.anchor + n + 1 else state.anchor + 2 * (n + 1);
    const focus = if (state.focus <= last) state.focus + n + 1 else state.focus + 2 * (n + 1);
    return edit.apply(state, anchor, focus);
}

pub fn execute(state: *State, id: []const u8) !bool {
    const command = id["editor.markdown.".len..];
    if (std.mem.eql(u8, command, "toggleStrong")) return inlineFormat(state, 2);
    if (std.mem.eql(u8, command, "toggleEmphasis")) return inlineFormat(state, 1);
    if (std.mem.eql(u8, command, "inlineCode")) return inlineFormat(state, 0);
    if (std.mem.eql(u8, command, "link")) return link(state);
    if (std.mem.eql(u8, command, "bulletList")) return prefixLines(state, .bullet, 0);
    if (std.mem.eql(u8, command, "orderedList")) return prefixLines(state, .ordered, 0);
    if (std.mem.eql(u8, command, "quote")) return prefixLines(state, .quote, 0);
    if (std.mem.eql(u8, command, "fence")) return fenced(state);
    if (command.len == 8 and std.mem.startsWith(u8, command, "heading") and command[7] >= '1' and command[7] <= '6')
        return prefixLines(state, .heading, command[7] - '0');
    return false;
}

test "Markdown wraps backward Unicode selections and toggles inline delimiters" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();
    try state.load("前🌱後");
    state.setSelectionUtf16(3, 1);
    try std.testing.expect(try execute(&state, "editor.markdown.toggleStrong"));
    try std.testing.expectEqualStrings("前**🌱**後", state.source);
    try std.testing.expect(state.anchor > state.focus);
    try std.testing.expect(try execute(&state, "editor.markdown.toggleEmphasis"));
    try std.testing.expectEqualStrings("前***🌱***後", state.source);
    try std.testing.expect(try execute(&state, "editor.markdown.toggleStrong"));
    try std.testing.expectEqualStrings("前*🌱*後", state.source);
    try state.load("\x60a\x60");
    state.setSelectionUtf16(3, 0);
    try std.testing.expect(try execute(&state, "editor.markdown.inlineCode"));
    try std.testing.expectEqualStrings("a", state.source);
    try state.load("a\x60b");
    state.setSelectionUtf16(0, 3);
    try std.testing.expect(try execute(&state, "editor.markdown.inlineCode"));
    try std.testing.expectEqualStrings("\x60\x60a\x60b\x60\x60", state.source);
    try std.testing.expect(try execute(&state, "editor.markdown.inlineCode"));
    try std.testing.expectEqualStrings("a\x60b", state.source);
    try state.load("");
    try std.testing.expect(try execute(&state, "editor.markdown.toggleStrong"));
    try std.testing.expectEqualStrings("****", state.source);
    try std.testing.expectEqual(@as(usize, 2), state.focus);
    try std.testing.expect(try execute(&state, "editor.markdown.toggleStrong"));
    try std.testing.expectEqualStrings("", state.source);
}

test "Markdown block operations retain unchanged line endings and undo atomically" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();
    try state.load("  One\r\n  Two\rThree");
    state.setSelectionUtf16(11, 0);
    try std.testing.expect(try execute(&state, "editor.markdown.orderedList"));
    const file = try state.fileSourceAlloc(std.testing.allocator);
    defer std.testing.allocator.free(file);
    try std.testing.expectEqualStrings("  1. One\r\n  2. Two\rThree", file);
    try std.testing.expect(try execute(&state, "editor.markdown.bulletList"));
    try std.testing.expectEqualStrings("  - One\n  - Two\nThree", state.source);
    try std.testing.expect(try execute(&state, "editor.markdown.bulletList"));
    try std.testing.expectEqualStrings("  One\n  Two\nThree", state.source);
    try std.testing.expect(try execute(&state, "editor.markdown.quote"));
    try std.testing.expect(try state.restoreHistory(false));
    try std.testing.expect(!state.isDirty());
    try state.load("~~~zig\r\nfoo\r\n~~~\nend");
    state.setSelectionUtf16(8, 8);
    try std.testing.expect(try execute(&state, "editor.markdown.fence"));
    try std.testing.expectEqualStrings("foo\nend", state.source);
    try std.testing.expect(try execute(&state, "editor.markdown.heading4"));
    try std.testing.expectEqualStrings("#### foo\nend", state.source);
    try std.testing.expect(try execute(&state, "editor.markdown.heading1"));
    try std.testing.expectEqualStrings("# foo\nend", state.source);
    try std.testing.expect(try execute(&state, "editor.markdown.fence"));
    try std.testing.expect(try execute(&state, "editor.markdown.fence"));
    try std.testing.expectEqualStrings("# foo\nend", state.source);
}

test "inline marks toggle across separate paragraphs and preserve separators" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();
    try state.load("first\r\n\nsecond");
    state.setSelectionUtf16(2, 10);
    try std.testing.expect(try execute(&state, "editor.markdown.toggleStrong"));
    try std.testing.expectEqualStrings("fi**rst**\n\n**sec**ond", state.source);
    try std.testing.expect(try execute(&state, "editor.markdown.toggleStrong"));
    try std.testing.expect(!state.isDirty());
}

test "link command selects a new or existing destination for editing" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();
    try state.load("some text");
    state.setSelectionUtf16(4, 0);
    try std.testing.expect(try execute(&state, "editor.markdown.link"));
    try std.testing.expectEqualStrings("[some](url) text", state.source);
    try std.testing.expectEqualStrings("url", state.source[state.anchor..state.focus]);
    try state.load("[some](sub_(file).md \"title\") text");
    state.setSelectionUtf16(2, 2);
    try std.testing.expect(try execute(&state, "editor.markdown.link"));
    try std.testing.expectEqualStrings("sub_(file).md", state.source[state.anchor..state.focus]);
    try std.testing.expect(!state.isDirty());
}

test "existing inline code accepts longer inner runs and keeps distinct spans separate" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();
    for ([_][2]usize{ .{ 1, 5 }, .{ 6, 0 } }) |range| {
        try state.load("`a``b`");
        state.setSelectionUtf16(range[0], range[1]);
        try std.testing.expect(try execute(&state, "editor.markdown.inlineCode"));
        try std.testing.expectEqualStrings("a``b", state.source);
        try std.testing.expectEqual(range[0] > range[1], state.anchor > state.focus);
    }
    try state.load("`a` and `b`");
    state.setSelectionUtf16(0, 11);
    try std.testing.expect(try execute(&state, "editor.markdown.inlineCode"));
    try std.testing.expectEqualStrings("`` `a` and `b` ``", state.source);
    try std.testing.expect(try execute(&state, "editor.markdown.inlineCode"));
    try std.testing.expect(!state.isDirty());
}

test "toggling a fence preserves backtick text that cannot open a block" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();
    try state.load("```tag`suffix\nselected\n```");
    state.setSelectionUtf16(15, 15);
    try std.testing.expect(try execute(&state, "editor.markdown.fence"));
    try std.testing.expectEqualStrings("```tag`suffix\n```\nselected\n```\n```", state.source);
    try std.testing.expect(try execute(&state, "editor.markdown.fence"));
    try std.testing.expect(!state.isDirty());
}

test "link editing recognizes a nested label after an unmatched opening bracket" {
    var state = State.init(std.testing.allocator);
    defer state.deinit();
    const source = "draft [ before [read [more]](guide.md)";
    try state.load(source);
    state.setSelectionUtf16(18, 18);
    try std.testing.expect(try execute(&state, "editor.markdown.link"));
    try std.testing.expectEqualStrings("guide.md", state.source[state.anchor..state.focus]);
    try std.testing.expect(!state.isDirty());
    state.setSelectionUtf16(source.len, source.len);
    try std.testing.expect(try execute(&state, "editor.markdown.link"));
    try std.testing.expectEqualStrings(source ++ "[link](url)", state.source);
}
