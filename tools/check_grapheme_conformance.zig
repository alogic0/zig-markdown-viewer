//! Compare both movement directions with every row of GraphemeBreakTest.txt.
const std = @import("std");
const grapheme = @import("grapheme");

pub fn main(init: std.process.Init) !void {
    const args = try init.minimal.args.toSlice(init.arena.allocator());
    if (args.len != 2) return error.ExpectedGraphemeBreakTestFile;
    const fixture = try std.Io.Dir.cwd().readFileAlloc(init.io, args[1], init.arena.allocator(), .limited(4 * 1024 * 1024));
    var cases: usize = 0;
    var rows = std.mem.tokenizeAny(u8, fixture, "\r\n");
    while (rows.next()) |raw| {
        const row = std.mem.sliceTo(raw, '#');
        var fields = std.mem.tokenizeAny(u8, row, " \t");
        var bytes: std.ArrayList(u8) = .empty;
        defer bytes.deinit(init.gpa);
        var bounds: std.ArrayList(usize) = .empty;
        defer bounds.deinit(init.gpa);
        while (fields.next()) |field| {
            if (std.mem.eql(u8, field, "÷")) {
                try bounds.append(init.gpa, bytes.items.len);
            } else if (!std.mem.eql(u8, field, "×")) {
                var buf: [4]u8 = undefined;
                const size = try std.unicode.utf8Encode(try std.fmt.parseInt(u21, field, 16), &buf);
                try bytes.appendSlice(init.gpa, buf[0..size]);
            }
        }
        if (bounds.items.len < 2) continue;
        for (bounds.items[0 .. bounds.items.len - 1], bounds.items[1..]) |lo, hi| {
            if (grapheme.next(bytes.items, lo) != hi or grapheme.previous(bytes.items, hi) != lo) {
                std.debug.print("Boundary mismatch in {s}\n", .{raw});
                return error.BoundaryMismatch;
            }
        }
        cases += 1;
    }
    if (cases == 0) return error.EmptyConformanceFile;
    std.debug.print("Passed {d} Unicode grapheme conformance cases in both directions.\n", .{cases});
}
