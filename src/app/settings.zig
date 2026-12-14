const std = @import("std");
pub const min_font_size = 12;
pub const max_font_size = 32;
pub const font_size_step = 2;

pub const Settings = struct {
    enabled: bool = true,
    sourceViewer: bool = true,
    rememberRecent: bool = true,
    theme: enum { auto, light, dark } = .auto,
    centered: bool = true,
    maxWidth: f64 = 960,
    fontSize: f64 = 16,
    lineHeight: f64 = 1.65,
    tocVisible: bool = true,
    codeWrap: bool = false,
    autoRefresh: bool = false,
    autoRefreshInterval: f64 = 3,
};

pub fn normalize(value: std.json.Value) Settings {
    var result: Settings = .{};
    if (value != .object) return result;
    inline for (.{ "enabled", "sourceViewer", "rememberRecent", "centered", "tocVisible", "codeWrap", "autoRefresh" }) |key| {
        if (value.object.get(key)) |v| {
            if (v == .bool) @field(result, key) = v.bool;
        }
    }
    if (value.object.get("theme")) |v| {
        if (v == .string) result.theme = std.meta.stringToEnum(@TypeOf(result.theme), v.string) orelse .auto;
    }
    inline for (.{
        .{ "maxWidth", 600.0, 1400.0 },
        .{ "fontSize", min_font_size, max_font_size },
        .{ "lineHeight", 1.3, 2.0 },
        .{ "autoRefreshInterval", 1.0, 10.0 },
    }) |spec| {
        if (value.object.get(spec[0])) |v| {
            const number: ?f64 = switch (v) {
                .integer => @floatFromInt(v.integer),
                .float => v.float,
                else => null,
            };
            if (number) |n| {
                if (std.math.isFinite(n)) @field(result, spec[0]) = std.math.clamp(n, spec[1], spec[2]);
            }
        }
    }
    return result;
}

test "settings validate types, clamp ranges and ignore legacy fields" {
    const parsed = try std.json.parseFromSlice(std.json.Value, std.testing.allocator,
        \\{"enabled":false,"sourceViewer":true,"theme":"bad","fontSize":100,"lineHeight":"2","autoRefreshInterval":0,"mathMacros":"ignored"}
    , .{});
    defer parsed.deinit();
    const result = normalize(parsed.value);
    try std.testing.expect(!result.enabled and result.sourceViewer);
    try std.testing.expectEqual(.auto, result.theme);
    try std.testing.expectEqual(32, result.fontSize);
    try std.testing.expectEqual(1.65, result.lineHeight);
    try std.testing.expectEqual(1, result.autoRefreshInterval);
}
