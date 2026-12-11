//! Unicode 16.0 extended grapheme boundaries (UAX #29, GB1–GB999).
//! Inputs are valid UTF-8. Offsets can be inside a displayed grapheme.
const std = @import("std");
const ranges = @import("editor_grapheme_data.zig").ranges;

const Break = enum(u4) { other, cr, lf, control, extend, zwj, ri, prepend, spacing_mark, l, v, t, lv, lvt };
const Indic = enum(u2) { none, consonant, linker, extend };
const Properties = packed struct(u8) {
    gcb: Break = .other,
    indic: Indic = .none,
    pictographic: bool = false,
    reserved: bool = false,
};

fn priorScalar(text: []const u8, pos: usize) usize {
    var at = pos - 1;
    while (text[at] & 0xc0 == 0x80) at -= 1;
    return at;
}

fn scalarEnd(text: []const u8, pos: usize) usize {
    return pos + @as(usize, std.unicode.utf8ByteSequenceLength(text[pos]) catch unreachable);
}

fn get(text: []const u8, pos: usize) Properties {
    const first = text[pos];
    if (first < 0x80) return .{ .gcb = switch (first) {
        '\r' => .cr,
        '\n' => .lf,
        0...9, 11...12, 14...31, 127 => .control,
        else => .other,
    } };
    const cp = std.unicode.utf8Decode(text[pos..scalarEnd(text, pos)]) catch unreachable;
    if (cp >= 0xAC00 and cp <= 0xD7A3) return .{ .gcb = if ((cp - 0xAC00) % 28 == 0) .lv else .lvt };
    var low: usize = 0;
    var high: usize = ranges.len;
    while (low + 1 < high) {
        const mid = low + (high - low) / 2;
        if (ranges[mid] >> 8 <= cp) low = mid else high = mid;
    }
    return @bitCast(@as(u8, @truncate(ranges[low])));
}

fn control(kind: Break) bool {
    return kind == .cr or kind == .lf or kind == .control;
}

pub fn isBoundary(text: []const u8, pos: usize) bool {
    if (pos == 0 or pos >= text.len) return true;
    if (text[pos] & 0xc0 == 0x80) return false;
    var at = priorScalar(text, pos);
    const left = get(text, at);
    const right = get(text, pos);
    const a = left.gcb;
    const b = right.gcb;
    if (a == .cr and b == .lf) return false; // GB3
    if (control(a) or control(b)) return true; // GB4–5
    if (a == .l and (b == .l or b == .v or b == .lv or b == .lvt)) return false;
    if ((a == .lv or a == .v) and (b == .v or b == .t)) return false;
    if ((a == .lvt or a == .t) and b == .t) return false; // GB6–8
    if (b == .extend or b == .zwj or b == .spacing_mark or a == .prepend) return false; // GB9–9b
    if (right.indic == .consonant) { // GB9c
        var prop = left.indic;
        var linker = false;
        while (prop == .extend or prop == .linker) {
            linker = linker or prop == .linker;
            if (at == 0) break;
            at = priorScalar(text, at);
            prop = get(text, at).indic;
        }
        if (linker and prop == .consonant) return false;
    }
    if (a == .zwj and right.pictographic) { // GB11
        at = priorScalar(text, pos);
        while (at > 0) {
            at = priorScalar(text, at);
            const prop = get(text, at);
            if (prop.gcb != .extend) return !prop.pictographic;
        }
    }
    if (a == .ri and b == .ri) { // GB12–13
        var odd = true;
        at = priorScalar(text, pos);
        while (at > 0) {
            at = priorScalar(text, at);
            if (get(text, at).gcb != .ri) break;
            odd = !odd;
        }
        return !odd;
    }
    return true;
}

pub fn previous(text: []const u8, byte: usize) usize {
    var at = @min(byte, text.len);
    while (at > 0) {
        at = priorScalar(text, at);
        if (isBoundary(text, at)) break;
    }
    return at;
}

pub fn next(text: []const u8, byte: usize) usize {
    var at = @min(byte, text.len);
    if (at == text.len) return at;
    while (text[at] & 0xc0 == 0x80) at -= 1;
    while (at < text.len) {
        at = scalarEnd(text, at);
        if (isBoundary(text, at)) break;
    }
    return at;
}

test "extended graphemes cover flags, combining marks, ZWJ sequences, Hangul, Indic and interior offsets" {
    for ([_][]const u8{ "e\u{301}", "🇿🇦", "👩🏽‍🔧", "각", "क्ष", "\r\n" }) |cluster| {
        for (0..cluster.len) |byte| try std.testing.expectEqual(cluster.len, next(cluster, byte));
        for (1..cluster.len + 1) |byte| try std.testing.expectEqual(@as(usize, 0), previous(cluster, byte));
    }
}
