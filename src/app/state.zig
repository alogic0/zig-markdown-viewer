const std = @import("std");
const settings = @import("settings.zig");

pub const State = struct {
    settings: settings.Settings = .{},
    previewVisible: bool = true,
    previewScripts: bool = false,
    searchOpen: bool = false,
    replacementOpen: bool = false,
    rawMode: bool = false,
    tocOpen: bool = true,
    mobile: bool = false,
    refreshMilliseconds: u32 = 0,

    pub fn apply(current: State, event: []const u8, value: std.json.Value) !State {
        var next = current;
        if (std.mem.eql(u8, event, "settings")) {
            next.settings = settings.normalize(value);
            // Keep the mobile drawer in place when another display preference changes.
            if (next.settings.tocVisible != current.settings.tocVisible) next.tocOpen = next.settings.tocVisible;
        } else if (std.mem.eql(u8, event, "theme")) {
            next.settings.theme = switch (current.settings.theme) {
                .auto => .light,
                .light => .dark,
                .dark => .auto,
            };
        } else if (std.mem.eql(u8, event, "font-decrease")) {
            next.settings.fontSize = @max(settings.min_font_size, current.settings.fontSize - settings.font_size_step);
        } else if (std.mem.eql(u8, event, "font-increase")) {
            next.settings.fontSize = @min(settings.max_font_size, current.settings.fontSize + settings.font_size_step);
        } else if (std.mem.eql(u8, event, "wrap")) {
            next.settings.codeWrap = !current.settings.codeWrap;
        } else if (std.mem.eql(u8, event, "toc")) {
            next.tocOpen = !current.tocOpen;
            next.settings.tocVisible = next.tocOpen;
        } else if (std.mem.eql(u8, event, "closeMobileToc")) {
            if (current.mobile) next.tocOpen = false;
        } else if (std.mem.eql(u8, event, "mobile")) {
            if (value != .bool) return error.InvalidEvent;
            next.mobile = value.bool;
            next.tocOpen = !next.mobile and next.settings.tocVisible;
        } else if (std.mem.eql(u8, event, "raw")) {
            next.rawMode = !current.rawMode;
        } else if (std.mem.eql(u8, event, "preview")) {
            if (value != .bool) return error.InvalidEvent;
            next.previewVisible = value.bool;
        } else if (std.mem.eql(u8, event, "previewScripts")) {
            if (value != .bool) return error.InvalidEvent;
            next.previewScripts = value.bool;
        } else if (std.mem.eql(u8, event, "search")) {
            next.searchOpen = true;
            next.replacementOpen = value == .bool and value.bool;
        } else if (std.mem.eql(u8, event, "replacement")) {
            if (value != .bool) return error.InvalidEvent;
            next.replacementOpen = value.bool;
        } else if (std.mem.eql(u8, event, "closeSearch")) {
            next.searchOpen = false;
            next.replacementOpen = false;
        } else return error.UnknownEvent;
        next.refreshMilliseconds = if (next.settings.autoRefresh)
            @intFromFloat(next.settings.autoRefreshInterval * 1000)
        else
            0;
        return next;
    }
};

test "view transitions preserve user settings across responsive TOC closure" {
    var state: State = .{};
    state = try state.apply("theme", .null);
    try std.testing.expectEqual(.light, state.settings.theme);
    state = try state.apply("mobile", .{ .bool = true });
    try std.testing.expect(!state.tocOpen and state.settings.tocVisible);
    state = try state.apply("mobile", .{ .bool = false });
    try std.testing.expect(state.tocOpen);
    state = try state.apply("search", .{ .bool = true });
    try std.testing.expect(state.searchOpen and state.replacementOpen);
    state = try state.apply("closeSearch", .null);
    try std.testing.expect(!state.searchOpen and !state.replacementOpen);
}
