const std = @import("std");
pub const Line = struct { byte: usize, utf16: usize };
pub const Index = struct {
    lines: []Line = &.{},
    points: []Line = &.{},
    pub fn init(allocator: std.mem.Allocator, source: []const u8) !Index {
        const lines = try allocator.alloc(Line, 1 + std.mem.count(u8, source, "\n"));
        errdefer allocator.free(lines);
        var points = try std.ArrayList(Line).initCapacity(allocator, 1 + source.len / 128);
        errdefer points.deinit(allocator);
        points.appendAssumeCapacity(.{ .byte = 0, .utf16 = 0 });
        lines[0] = .{ .byte = 0, .utf16 = 0 };
        var byte: usize = 0;
        var utf16: usize = 0;
        var line: usize = 1;
        while (byte < source.len) {
            const width = std.unicode.utf8ByteSequenceLength(source[byte]) catch unreachable;
            utf16 += if (width == 4) @as(usize, 2) else 1;
            byte += width;
            if (byte - points.items[points.items.len - 1].byte >= 128) points.appendAssumeCapacity(.{ .byte = byte, .utf16 = utf16 });
            if (source[byte - 1] == '\n') {
                lines[line] = .{ .byte = byte, .utf16 = utf16 };
                line += 1;
            }
        }
        return .{ .lines = lines, .points = try points.toOwnedSlice(allocator) };
    }
    pub fn deinit(self: *Index, allocator: std.mem.Allocator) void {
        allocator.free(self.lines);
        allocator.free(self.points);
        self.* = .{};
    }
    fn find(lines: []const Line, comptime field: []const u8, offset: usize) usize {
        var low: usize = 0;
        var high = lines.len;
        while (low < high) {
            const middle = low + (high - low) / 2;
            if (@field(lines[middle], field) <= offset) low = middle + 1 else high = middle;
        }
        return low -| 1;
    }
    pub fn lineForByte(self: Index, offset: usize) usize {
        return find(self.lines, "byte", offset);
    }
    pub fn lineForUtf16(self: Index, offset: usize) usize {
        return find(self.lines, "utf16", offset);
    }
    pub fn byteForUtf16(self: Index, source: []const u8, offset: usize) usize {
        const line = if (self.points.len == 0) Line{ .byte = 0, .utf16 = 0 } else self.points[find(self.points, "utf16", offset)];
        var byte = line.byte;
        var utf16 = line.utf16;
        while (byte < source.len and utf16 < offset) {
            const width = std.unicode.utf8ByteSequenceLength(source[byte]) catch unreachable;
            const units: usize = if (width == 4) 2 else 1;
            if (utf16 + units > offset) break;
            byte += width;
            utf16 += units;
        }
        return byte;
    }
    pub fn utf16ForByte(self: Index, source: []const u8, offset: usize) usize {
        const line = if (self.points.len == 0) Line{ .byte = 0, .utf16 = 0 } else self.points[find(self.points, "byte", offset)];
        var byte = line.byte;
        var utf16 = line.utf16;
        while (byte < source.len and byte < offset) {
            const width = std.unicode.utf8ByteSequenceLength(source[byte]) catch unreachable;
            if (byte + width > offset) break;
            byte += width;
            utf16 += if (width == 4) @as(usize, 2) else 1;
        }
        return utf16;
    }
};
