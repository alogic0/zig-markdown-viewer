const std = @import("std");
pub const settings = @import("settings.zig");
pub const files = @import("files.zig");
pub const recent = @import("recent.zig");
pub const commands = @import("commands.zig");
pub const keymap = @import("keymap.zig");
var editor_keys: keymap.Map = .{};
pub const state = @import("state.zig");
pub const services = @import("services.zig");
pub const html_policy = @import("html_policy.zig");
pub const standalone = @import("standalone.zig");
pub const presentation = @import("presentation.zig");
pub const requests = @import("requests.zig");
var view: state.State = .{};
var pending: requests.Requests = .{};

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
            var current: keymap.BindingBuffer = undefined;
            break :blk std.json.Stringify.valueAlloc(allocator, commands.resolveWith(parsed.value, editor_keys.active(&current, parsed.value.mac)), .{});
        },
        6 => blk: {
            if (value != .object) return error.InvalidRequest;
            const next = try view.apply(string(value, "event"), value.object.get("value") orelse .null);
            const result = try std.json.Stringify.valueAlloc(allocator, next, .{});
            view = next;
            break :blk result;
        },
        7 => blk: {
            const event = string(value, "event");
            if (std.mem.eql(u8, event, "invalidate")) {
                const result = try allocator.dupe(u8, "true");
                pending.invalidate();
                break :blk result;
            }
            const scope = std.meta.stringToEnum(requests.Scope, string(value, "scope")) orelse return error.InvalidRequest;
            if (std.mem.eql(u8, event, "begin")) {
                var next = pending;
                const id = try next.begin(scope);
                const result = try std.json.Stringify.valueAlloc(allocator, id, .{});
                pending = next;
                break :blk result;
            }
            if (!std.mem.eql(u8, event, "current") or value != .object) return error.InvalidRequest;
            const id = value.object.get("id") orelse return error.InvalidRequest;
            if (id != .integer or id.integer < 0 or id.integer > std.math.maxInt(u32)) return error.InvalidRequest;
            break :blk std.json.Stringify.valueAlloc(allocator, pending.current(scope, @intCast(id.integer)), .{});
        },
        8 => blk: {
            const parsed = try std.json.parseFromValue(presentation.Input, allocator, value, .{ .ignore_unknown_fields = true });
            defer parsed.deinit();
            break :blk presentation.build(allocator, parsed.value);
        },
        10 => blk: {
            const format = std.meta.stringToEnum(standalone.DownloadFormat, string(value, "format")) orelse .html;
            const name = try standalone.downloadName(allocator, string(value, "name"), format);
            defer allocator.free(name);
            break :blk std.json.Stringify.valueAlloc(allocator, name, .{});
        },
        12, 13 => blk: {
            const parsed = try std.json.parseFromValue(html_policy.math.Element, allocator, value, .{ .ignore_unknown_fields = true });
            defer parsed.deinit();
            break :blk std.json.Stringify.valueAlloc(allocator, if (operation == 12) html_policy.math.mathElement(parsed.value) else html_policy.math.visualElement(parsed.value), .{});
        },
        14 => std.json.Stringify.valueAlloc(allocator, html_policy.math.glyph(string(value, "text")), .{}),
        15 => services.ui(allocator, value),
        16 => services.message(allocator, value),
        17 => blk: {
            const parsed = try std.json.parseFromValue(commands.Facts, allocator, value, .{ .ignore_unknown_fields = true });
            defer parsed.deinit();
            var current: keymap.BindingBuffer = undefined;
            break :blk commands.catalogWith(allocator, parsed.value, editor_keys.active(&current, parsed.value.mac));
        },
        19 => keymap.request(allocator, value, &editor_keys),
        else => dispatchDocument(allocator, operation, value),
    };
}

/// The playground only needs these two JSON operations. Word export has a
/// separate binary path. Keep extension state out of the website module.
pub fn dispatchDocument(allocator: std.mem.Allocator, operation: u32, value: std.json.Value) ![]u8 {
    return switch (operation) {
        9 => blk: {
            var arena = std.heap.ArenaAllocator.init(allocator);
            defer arena.deinit();
            const html = try standalone.build(allocator, try standalone.fromValue(arena.allocator(), value));
            defer allocator.free(html);
            break :blk std.json.Stringify.valueAlloc(allocator, html, .{});
        },
        11 => blk: {
            const parsed = try std.json.parseFromValue(html_policy.Input, allocator, value, .{ .ignore_unknown_fields = true });
            defer parsed.deinit();
            break :blk html_policy.validate(allocator, parsed.value);
        },
        else => error.UnknownOperation,
    };
}

test "website dispatch excludes extension settings" {
    try std.testing.expectError(error.UnknownOperation, dispatchDocument(std.testing.allocator, 1, .null));
}

test {
    _ = @import("docx.zig");
    std.testing.refAllDecls(@This());
}
