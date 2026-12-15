//! Build the two linked reader pages and the web version of the math stylesheet.
const std = @import("std");
const reader = @import("render_html.zig");
const assets = @import("viewer_assets");

const Page = enum { privacy, license };

pub fn main(init: std.process.Init) !void {
    const arena = init.arena.allocator();
    const args = try init.minimal.args.toSlice(arena);
    if (args.len != 6) return error.ExpectedPrivacyLicenseAndThreeOutputs;
    try writePage(init, .privacy, args[1], args[3]);
    try writePage(init, .license, args[2], args[4]);

    const font = @import("app_core").standalone.math_font_url;
    const css = try std.mem.replaceOwned(u8, arena, assets.math_css, font, "fonts/ZigMathSTIX.woff2");
    if (std.mem.indexOf(u8, css, "chrome-extension://") != null) return error.UnresolvedExtensionAsset;
    try std.Io.Dir.cwd().writeFile(init.io, .{ .sub_path = args[5], .data = css });
}

fn writePage(init: std.process.Init, page: Page, input: []const u8, output: []const u8) !void {
    const arena = init.arena.allocator();
    const cwd = std.Io.Dir.cwd();
    const content = try cwd.readFileAlloc(init.io, input, arena, .limited(1024 * 1024));
    const markdown = switch (page) {
        .privacy => try std.mem.replaceOwned(u8, arena, content, "(CHANGELOG.md)", "(https://github.com/alogic0/zig-markdown-viewer/blob/main/CHANGELOG.md)"),
        .license => try arena.print("# {s}", .{content}),
    };
    const html = try reader.renderSource(arena, try arena.print("{s}\n[← Zig Markdown Viewer](./)\n", .{markdown}), .{
        .input_path = input,
        .title = switch (page) {
            .privacy => "Privacy policy · Zig Markdown Viewer",
            .license => "MIT License · Zig Markdown Viewer",
        },
        .theme = .dark,
        .toc_visible = false,
    });
    const before, const after = std.mem.cut(u8, html, "<meta charset=\"utf-8\">") orelse return error.MissingCharset;
    const file = try cwd.createFile(init.io, output, .{});
    defer file.close(init.io);
    try file.writeStreamingAll(init.io, before);
    try file.writeStreamingAll(init.io,
        \\<meta charset="utf-8">
        \\  <link rel="icon" type="image/svg+xml" href="icons/favicon.svg">
        \\  <meta name="theme-color" content="#121212">
    );
    try file.writeStreamingAll(init.io, after);
}
