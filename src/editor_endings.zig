const std = @import("std");
pub const Normalized = struct { source: []u8, endings: []u8 };

pub fn normalize(allocator: std.mem.Allocator, raw: []const u8) !Normalized {
    if (!std.unicode.utf8ValidateSlice(raw)) return error.InvalidUtf8;
    var source: std.Io.Writer.Allocating = .init(allocator);
    defer source.deinit();
    var endings: std.Io.Writer.Allocating = .init(allocator);
    defer endings.deinit();
    var index: usize = 0;
    while (index < raw.len) : (index += 1) {
        if (raw[index] == '\r') {
            const crlf = index + 1 < raw.len and raw[index + 1] == '\n';
            try source.writer.writeByte('\n');
            try endings.writer.writeByte(if (crlf) 2 else 3);
            if (crlf) index += 1;
        } else {
            try source.writer.writeByte(raw[index]);
            if (raw[index] == '\n') try endings.writer.writeByte(1);
        }
    }
    const bytes = try source.toOwnedSlice();
    errdefer allocator.free(bytes);
    return .{ .source = bytes, .endings = try endings.toOwnedSlice() };
}

pub fn changed(allocator: std.mem.Allocator, old: []const u8, endings: []const u8, next: []const u8, preferred: u8) ![]u8 {
    var prefix: usize = 0;
    while (prefix < @min(old.len, next.len) and old[prefix] == next[prefix]) prefix += 1;
    var suffix: usize = 0;
    while (suffix < @min(old.len, next.len) - prefix and old[old.len - suffix - 1] == next[next.len - suffix - 1]) suffix += 1;
    const retained_prefix = std.mem.count(u8, old[0..prefix], "\n");
    const retained_suffix = std.mem.count(u8, old[old.len - suffix ..], "\n");
    const result = try allocator.alloc(u8, std.mem.count(u8, next, "\n"));
    @memset(result, preferred);
    @memcpy(result[0..retained_prefix], endings[0..retained_prefix]);
    @memcpy(result[result.len - retained_suffix ..], endings[endings.len - retained_suffix ..]);
    return result;
}

pub fn serialize(allocator: std.mem.Allocator, source: []const u8, endings: []const u8) ![]u8 {
    var writer: std.Io.Writer.Allocating = .init(allocator);
    errdefer writer.deinit();
    var line: usize = 0;
    for (source) |byte| {
        if (byte == '\n') {
            const ending = endings[line];
            line += 1;
            if (ending != 1) try writer.writer.writeByte('\r');
            if (ending == 3) continue;
        }
        try writer.writer.writeByte(byte);
    }
    return writer.toOwnedSlice();
}
