const std = @import("std");
pub const Line = struct { byte: usize, utf16: usize };
pub const Index = struct {
    lines: []Line = &.{},
    pub fn init(allocator: std.mem.Allocator, source: []const u8) !Index {
        const lines = try allocator.alloc(Line, 1 + std.mem.count(u8, source, "\n"));
        lines[0] = .{ .byte = 0, .utf16 = 0 };
        var byte: usize = 0;
        var utf16: usize = 0;
        var line: usize = 1;
        while (byte < source.len) {
            const width = std.unicode.utf8ByteSequenceLength(source[byte]) catch unreachable;
            utf16 += if (width == 4) @as(usize, 2) else 1;
            byte += width;
            if (source[byte - 1] == '\n') {
                lines[line] = .{ .byte = byte, .utf16 = utf16 };
                line += 1;
            }
        }
        return .{ .lines = lines };
    }
    pub fn deinit(self: *Index, allocator: std.mem.Allocator) void {
        allocator.free(self.lines);
        self.* = .{};
    }
    fn find(self: Index, comptime field: []const u8, offset: usize) usize {
        var low: usize = 0;
        var high = self.lines.len;
        while (low < high) {
            const middle = low + (high - low) / 2;
            if (@field(self.lines[middle], field) <= offset) low = middle + 1 else high = middle;
        }
        return low -| 1;
    }
    pub fn lineForUtf16(self: Index, offset: usize) usize {
        return self.find("utf16", offset);
    }
    pub fn byteForUtf16(self: Index, source: []const u8, offset: usize) usize {
        const line = if (self.lines.len == 0) Line{ .byte = 0, .utf16 = 0 } else self.lines[self.find("utf16", offset)];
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
        const line = if (self.lines.len == 0) Line{ .byte = 0, .utf16 = 0 } else self.lines[self.find("byte", offset)];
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
