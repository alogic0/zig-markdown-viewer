const std = @import("std");
const presentation = @import("presentation.zig");
pub const Options = struct {
    title: []const u8 = "Markdown document",
    theme: @FieldType(@import("settings.zig").Settings, "theme") = .auto,
    centered: bool = false,
    tocVisible: bool = false,
    codeWrap: bool = false,
    maxWidth: f64 = 960,
    fontSize: f64 = 16,
    lineHeight: f64 = 1.65,
    css: []const u8 = "",
    documentHtml: []const u8 = "",
    tocHtml: []const u8 = "",
};
pub fn build(allocator: std.mem.Allocator, options: Options) ![]u8 {
    var writer: std.Io.Writer.Allocating = .init(allocator);
    errdefer writer.deinit();
    const out = &writer.writer;

    try out.writeAll("<!doctype html>\n<html lang=\"en\" data-zig-markdown-theme=\"");
    try out.writeAll(@tagName(options.theme));
    try out.writeAll("\">\n<head>\n  <meta charset=\"utf-8\">\n");
    try out.writeAll("  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n  <title>");
    try presentation.escape(out, if (options.title.len == 0) "Markdown document" else options.title);
    try out.writeAll("</title>\n  <style>\n");
    try out.writeAll(options.css);
    try out.writeAll("\n  </style>\n</head>\n<body class=\"zig-md-page\">\n  <div id=\"zig-md-shell\" class=\"");
    var wrote_class = false;
    if (options.centered) {
        try out.writeAll("is-centered");
        wrote_class = true;
    }
    if (options.tocVisible) {
        if (wrote_class) try out.writeByte(' ');
        try out.writeAll("has-toc");
        wrote_class = true;
    }
    if (options.codeWrap) {
        if (wrote_class) try out.writeByte(' ');
        try out.writeAll("code-wrap");
    }
    try out.print("\" style=\"--zig-md-width:{d}px;--zig-md-font-size:{d}px;--zig-md-line-height:{d}\">\n", .{ options.maxWidth, options.fontSize, options.lineHeight });
    try out.writeAll("    <aside id=\"zig-md-toc\" aria-label=\"Table of contents\">\n      <div class=\"zig-md-toc-heading\">On this page</div>\n      <nav>");
    try out.writeAll(options.tocHtml);
    try out.writeAll("</nav>\n    </aside>\n    <div id=\"zig-md-main\">\n");
    try out.writeAll("      <header id=\"zig-md-toolbar\" aria-label=\"Document tools\">\n        <div class=\"zig-md-actions\">\n");
    try out.writeAll("          <button type=\"button\" data-action=\"toc\" title=\"Toggle table of contents\" aria-label=\"Toggle table of contents\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M4 6h16M4 12h16M4 18h16\"/></svg></button>\n");
    try out.writeAll("          <button type=\"button\" data-action=\"theme\" title=\"Switch color theme\" aria-label=\"Switch color theme\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9Z\"/></svg></button>\n");
    try out.writeAll("        </div>\n      </header>\n      <main id=\"zig-md-document\">");
    try out.writeAll(options.documentHtml);
    try out.writeAll("</main>\n      <button id=\"zig-md-scroll-top\" type=\"button\" aria-label=\"Scroll to top\">↑</button>\n    </div>\n  </div>\n  <script>\n");
    try out.writeAll(@import("viewer_assets").standalone_runtime);
    try out.writeAll("\n  </script>\n</body>\n</html>\n");
    return writer.toOwnedSlice();
}

pub fn downloadName(allocator: std.mem.Allocator, input: []const u8) ![]u8 {
    var name = input;
    for ([_][]const u8{ ".md", ".markdown", ".mkd", ".mdx" }) |extension| {
        if (std.ascii.endsWithIgnoreCase(name, extension)) {
            name = name[0 .. name.len - extension.len];
            break;
        }
    }
    var out: std.Io.Writer.Allocating = .init(allocator);
    defer out.deinit();
    var invalid = false;
    for (name) |byte| {
        if (std.mem.indexOfScalar(u8, "\\/:*?\"<>|", byte) != null) {
            if (!invalid) try out.writer.writeByte('-');
            invalid = true;
        } else {
            try out.writer.writeByte(byte);
            invalid = false;
        }
    }
    const cleaned = std.mem.trim(u8, out.written(), " \t\r\n");
    return std.fmt.allocPrint(allocator, "{s}.html", .{if (cleaned.len == 0) "markdown-document" else cleaned});
}
fn positive(value: std.json.Value, name: []const u8, fallback: f64) f64 {
    const v = value.object.get(name) orelse return fallback;
    const number: f64 = switch (v) {
        .integer => @floatFromInt(v.integer),
        .float => v.float,
        else => return fallback,
    };
    return if (std.math.isFinite(number) and number > 0) number else fallback;
}
pub fn fromValue(value: std.json.Value) !Options {
    if (value != .object) return error.InvalidRequest;
    var result: Options = .{};
    inline for (.{ "title", "css", "documentHtml", "tocHtml" }) |name| {
        if (value.object.get(name)) |v| {
            if (v == .string) @field(result, name) = v.string;
        }
    }
    inline for (.{ "centered", "tocVisible", "codeWrap" }) |name| {
        if (value.object.get(name)) |v| {
            if (v == .bool) @field(result, name) = v.bool;
        }
    }
    result.theme = @import("settings.zig").normalize(value).theme;
    result.maxWidth = positive(value, "maxWidth", 960);
    result.fontSize = positive(value, "fontSize", 16);
    result.lineHeight = positive(value, "lineHeight", 1.65);
    return result;
}
test "standalone filename rules" {
    const name = try downloadName(std.testing.allocator, "My:/Roadmap.MARKDOWN");
    defer std.testing.allocator.free(name);
    try std.testing.expectEqualStrings("My-Roadmap.html", name);
}
