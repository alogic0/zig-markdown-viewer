const std = @import("std");
pub const settings = @import("settings.zig");

pub fn dispatch(allocator: std.mem.Allocator, operation: u32, value: std.json.Value) ![]u8 {
    return switch (operation) {
        1 => std.json.Stringify.valueAlloc(allocator, settings.normalize(value), .{}),
        else => error.UnknownOperation,
    };
}

test {
    std.testing.refAllDecls(@This());
}
