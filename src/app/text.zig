const std = @import("std");
/// ECMAScript trim whitespace, without a Unicode database dependency.
pub fn trim(value: []const u8) []const u8 {
    const view = std.unicode.Utf8View.init(value) catch return value;
    var it = view.iterator();
    var first: ?usize = null;
    var end: usize = 0;
    while (it.nextCodepointSlice()) |bytes| {
        const cp = std.unicode.utf8Decode(bytes) catch unreachable;
        const space = switch (cp) {
            0x9...0xd, 0x20, 0xa0, 0x1680, 0x2000...0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff => true,
            else => false,
        };
        if (!space) {
            if (first == null) first = it.i - bytes.len;
            end = it.i;
        }
    }
    return value[first orelse 0 .. end];
}
test "trim preserves browser Unicode whitespace semantics" {
    try std.testing.expectEqualStrings("世", trim("\u{feff} \u{a0}世\u{3000}"));
}
