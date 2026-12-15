const std = @import("std");
const renderer = @import("renderer");

test "native consumers can collect headings and apply HTML and URL policy" {
    const gpa = std.testing.allocator;
    _ = try std.SemanticVersion.parse(renderer.version);
    var headings: std.Io.Writer.Allocating = .init(gpa);
    defer headings.deinit();
    const options: renderer.RenderOptions = .{
        .heading_metadata = &headings.writer,
        .escape_raw_html = true,
        .safe_urls = true,
    };
    const html = try renderer.renderAllocOptions(gpa,
        \\# First Page
        \\
        \\<script>raw</script>
        \\
        \\[local](./next.html) [bad](javascript:alert(1))
    , options);
    defer gpa.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "id=\"first-page\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, headings.written(), "\"id\":\"first-page\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "&lt;script&gt;") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "href=\"./next.html\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "javascript:") == null);
}

test "native callers can render math, diagrams and highlighted code without the extension" {
    const gpa = std.testing.allocator;
    const html = try renderer.renderAlloc(gpa,
        \\A formula $x^2$.
        \\
        \\```mermaid
        \\graph TD
        \\  A[Start] --> B[End]
        \\```
    );
    defer gpa.free(html);
    try std.testing.expect(std.mem.indexOf(u8, html, "<math") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<svg") != null);

    const code = try renderer.renderSourceAlloc(gpa, "zig", "const value = 1;");
    defer gpa.free(code);
    try std.testing.expect(std.mem.indexOf(u8, code, "syntax-keyword") != null);
}
