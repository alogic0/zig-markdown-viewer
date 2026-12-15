const std = @import("std");
const settings = @import("settings.zig");

fn fontButton(comptime action: []const u8, comptime label: []const u8, comptime step: i32, comptime limit: i32, comptime extra_path: []const u8) []const u8 {
    return std.fmt.comptimePrint(
        \\<button type="button" data-action="font-{s}" data-font-step="{d}" value="{d}" aria-label="{s}" title="{s}" hidden>
        \\  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m2 19 5.5-14L13 19M4 14h7M16 11h6{s}"/></svg>
        \\</button>
    , .{ action, step, limit, label, label, extra_path });
}

pub const font_size_controls = "<span class=\"zig-md-font-controls\" role=\"group\" aria-label=\"Font size\">" ++
    fontButton("increase", "Increase font size", settings.font_size_step, settings.max_font_size, "M19 8v6") ++
    fontButton("decrease", "Decrease font size", -settings.font_size_step, settings.min_font_size, "") ++ "</span>";

pub const Heading = struct {
    id: []const u8,
    label: []const u8,
    level: u8,
    raw: bool = false,

    pub fn inToc(self: Heading) bool {
        return self.level >= 1 and self.level <= 3;
    }
};
pub const Input = struct { headings: []const Heading = &.{}, languages: []const []const u8 = &.{}, raw: ?[]const u8 = null };

pub fn escape(out: *std.Io.Writer, value: []const u8) !void {
    for (value) |byte| switch (byte) {
        '&' => try out.writeAll("&amp;"),
        '<' => try out.writeAll("&lt;"),
        '>' => try out.writeAll("&gt;"),
        '"' => try out.writeAll("&quot;"),
        '\'' => try out.writeAll("&#39;"),
        else => try out.writeByte(byte),
    };
}
fn fragment(out: *std.Io.Writer, value: []const u8) !void {
    const hex = "0123456789ABCDEF";
    for (value) |byte| {
        if (std.ascii.isAlphanumeric(byte) or std.mem.indexOfScalar(u8, "-_.!~*'()", byte) != null) {
            try escape(out, &.{byte});
        } else try out.writeAll(&.{ '%', hex[byte >> 4], hex[byte & 15] });
    }
}
pub fn toc(out: *std.Io.Writer, headings: []const Heading) !void {
    var count: usize = 0;
    for (headings) |heading| {
        if (!heading.inToc()) continue;
        try out.writeAll("<a href=\"#");
        try fragment(out, heading.id);
        try out.print("\" class=\"level-{d}\">", .{heading.level});
        const label = if (heading.raw) @import("text.zig").trim(if (std.mem.startsWith(u8, heading.label, "#")) heading.label[1..] else heading.label) else heading.label;
        try escape(out, label);
        try out.writeAll("</a>");
        count += 1;
    }
    if (count == 0) try out.writeAll("<p class=\"zig-md-toc-empty\">No headings</p>");
}
pub fn controls(out: *std.Io.Writer, language: []const u8) !void {
    return writeControls(out, language, false);
}
/// Only for attributes extracted from trusted renderer output (already escaped).
pub fn controlsEscaped(out: *std.Io.Writer, language: []const u8) !void {
    return writeControls(out, language, true);
}
fn writeControls(out: *std.Io.Writer, language: []const u8, escaped: bool) !void {
    if (language.len != 0) {
        try out.writeAll("<span class=\"zig-md-language\">");
        if (escaped) try out.writeAll(language) else try escape(out, language);
        try out.writeAll("</span>");
    }
    try out.writeAll("<button type=\"button\" class=\"zig-md-copy\">Copy</button>");
}
pub fn build(allocator: std.mem.Allocator, input: Input) ![]u8 {
    if (input.headings.len > 100000 or input.languages.len > 100000) return error.TooLarge;
    var arena = std.heap.ArenaAllocator.init(allocator);
    defer arena.deinit();
    const a = arena.allocator();
    var nav: std.Io.Writer.Allocating = .init(a);
    try toc(&nav.writer, input.headings);
    const blocks = try a.alloc([]const u8, input.languages.len);
    for (input.languages, blocks) |language, *block| {
        var html: std.Io.Writer.Allocating = .init(a);
        try html.writer.writeAll("<div class=\"zig-md-code-block\">");
        try controls(&html.writer, language);
        try html.writer.writeAll("</div>");
        block.* = html.written();
    }
    var raw: std.Io.Writer.Allocating = .init(a);
    if (input.raw) |source| {
        try raw.writer.writeAll("<pre class=\"zig-md-raw\">");
        try escape(&raw.writer, source);
        try raw.writer.writeAll("</pre>");
    }
    return std.json.Stringify.valueAlloc(allocator, .{ .toc = nav.written(), .blocks = blocks, .raw = raw.written() }, .{});
}

test "presentation escapes labels and encodes fragment bytes" {
    var out: std.Io.Writer.Allocating = .init(std.testing.allocator);
    defer out.deinit();
    try toc(&out.writer, &.{.{ .id = "a&世", .label = "<Title>", .level = 2 }});
    try std.testing.expectEqualStrings("<a href=\"#a%26%E4%B8%96\" class=\"level-2\">&lt;Title&gt;</a>", out.written());
}
