const std = @import("std");
pub const settings = @import("settings.zig");
pub const files = @import("files.zig");
pub const recent = @import("recent.zig");
pub const commands = @import("commands.zig");
pub const state = @import("state.zig");
var view: state.State = .{};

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
        5 => blk: {
            const parsed = try std.json.parseFromValue(commands.Input, allocator, value, .{ .ignore_unknown_fields = true });
            defer parsed.deinit();
            break :blk std.json.Stringify.valueAlloc(allocator, commands.resolve(parsed.value), .{});
        },
        6 => blk: {
            if (value != .object) return error.InvalidRequest;
            const next = try view.apply(string(value, "event"), value.object.get("value") orelse .null);
            const result = try std.json.Stringify.valueAlloc(allocator, next, .{});
            view = next;
            break :blk result;
        },
        else => error.UnknownOperation,
    };
}

test {
    std.testing.refAllDecls(@This());
}
