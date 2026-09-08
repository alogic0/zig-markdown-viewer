const std = @import("std");
pub const settings = @import("settings.zig");
pub const files = @import("files.zig");
pub const recent = @import("recent.zig");

pub fn string(value: std.json.Value, name: []const u8) []const u8 {
    if (value != .object) return "";
    const field = value.object.get(name) orelse return "";
    return if (field == .string) field.string else "";
}

pub fn dispatch(allocator: std.mem.Allocator, operation: u32, value: std.json.Value) ![]u8 {
    return switch (operation) {
        1 => std.json.Stringify.valueAlloc(allocator, settings.normalize(value), .{}),
        2 => std.json.Stringify.valueAlloc(allocator, files.language(string(value, "protocol"), string(value, "name")), .{}),
        3 => blk: {
            if (value != .object) return error.InvalidRequest;
            const id = value.object.get("id") orelse return error.InvalidRequest;
            if (id != .integer or id.integer < 1 or id.integer > std.math.maxInt(i32)) return error.InvalidRequest;
            break :blk files.redirect(allocator, @intCast(id.integer), string(value, "destination"));
        },
        4 => recent.update(allocator, value),
        else => error.UnknownOperation,
    };
}

test {
    std.testing.refAllDecls(@This());
}
