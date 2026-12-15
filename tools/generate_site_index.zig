const std = @import("std");
const gui = @import("zg_gui");
const example_button = @import("example_button");
const example_editor = @import("example_editor");

const Example = struct {
    key: []const u8,
    label: []const u8,
    icon: []const u8,
    filename: ?[]const u8 = null,
};

// The first example is already editable while the browser loads WebAssembly.
const examples = [_]Example{
    .{ .key = "notes", .label = "Field notes", .icon = "#notes", .filename = "field-notes" },
    .{ .key = "math", .label = "Math", .icon = "#math" },
    .{ .key = "diagrams", .label = "Diagrams", .icon = "#diagram" },
    .{ .key = "code", .label = "Code", .icon = "#code" },
};

pub fn main(init: std.process.Init) !void {
    const arena = init.arena.allocator();
    const args = try init.minimal.args.toSlice(arena);
    if (args.len != 3 + examples.len) return error.ExpectedOutputTemplateAndExamples;

    const cwd = std.Io.Dir.cwd();
    const template = try cwd.readFileAlloc(init.io, args[2], arena, .limited(1024 * 1024));
    var sources: [examples.len][]const u8 = undefined;
    for (args[3..], &sources) |path, *source| {
        source.* = try cwd.readFileAlloc(init.io, path, arena, .limited(1024 * 1024));
    }
    var html = try cwd.createFileAtomic(init.io, args[1], .{ .replace = true });
    defer html.deinit(init.io);
    var buffer: [8192]u8 = undefined;
    var stream = html.file.writer(init.io, &buffer);
    try writeIndex(arena, &stream.interface, template, sources);
    try stream.interface.flush();
    try html.replace(init.io);
}

fn writeIndex(allocator: std.mem.Allocator, out: *std.Io.Writer, template: []const u8, sources: [examples.len][]const u8) !void {
    const head, const rest = std.mem.cut(u8, template, "<!-- example-buttons -->") orelse return error.MissingButtons;
    const middle, const tail = std.mem.cut(u8, rest, "<!-- example-inputs -->") orelse return error.MissingInputs;
    try out.writeAll(head);
    for (examples, 0..) |example, i| {
        try gui.renderHtmlTo(out, example_button, .{
            .key = example.key,
            .label = example.label,
            .icon = example.icon,
            .selected = i == 0,
        });
    }
    try out.writeAll(middle);
    for (examples, sources, 0..) |example, source, i| {
        // Remove one file terminator. The template renderer protects leading newlines.
        const markdown = std.mem.cutSuffix(u8, source, "\r\n") orelse std.mem.cutSuffix(u8, source, "\n") orelse source;
        const active_id: ?[]const u8 = if (i == 0) "input" else null;
        const view = .{
            .key = example.key,
            .filename = example.filename orelse example.key,
            .selected = i == 0,
            .active_id = active_id,
            .source = markdown,
        };
        if (std.mem.indexOf(u8, markdown, "@assets@/") == null) {
            try gui.renderHtmlTo(out, example_editor, view);
            continue;
        }
        // A literal asset marker in Markdown must survive the later URL rewrite.
        // Encode it after template escaping so HTML decodes the original text.
        var editor = std.Io.Writer.Allocating.init(allocator);
        defer editor.deinit();
        try gui.renderHtmlTo(&editor.writer, example_editor, view);
        const safe = try std.mem.replaceOwned(u8, allocator, editor.written(), "@assets@/", "&#64;assets@/");
        defer allocator.free(safe);
        try out.writeAll(safe);
    }
    try out.writeAll(tail);
}

test "static controls expose only the first editor and preserve asset markers" {
    var html = std.Io.Writer.Allocating.init(std.testing.allocator);
    defer html.deinit();
    const template = "<link href=\"@assets@/site.css\"><!-- example-buttons --><label for=\"input\">Markdown</label><!-- example-inputs -->";
    try writeIndex(std.testing.allocator, &html.writer, template, @splat("hello"));
    const text = html.written();
    try std.testing.expect(std.mem.startsWith(u8, text, "<link href=\"@assets@/site.css\">"));
    try std.testing.expectEqual(1, std.mem.count(u8, text, "id=\"input\""));
    try std.testing.expectEqual(1, std.mem.count(u8, text, "aria-pressed=\"true\""));
    try std.testing.expectEqual(examples.len - 1, std.mem.count(u8, text, "aria-pressed=\"false\""));
    try std.testing.expectEqual(examples.len - 1, std.mem.count(u8, text, "<textarea hidden"));
    try std.testing.expectEqual(examples.len, std.mem.count(u8, text, "aria-controls=\"input\""));
    try std.testing.expectEqual(examples.len, std.mem.count(u8, text, "aria-describedby=\"tip\""));
    try std.testing.expect(std.mem.indexOf(u8, text, "data-filename=\"field-notes\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, text, "data-node-id") == null);
}

test "textarea markup stays literal and a leading newline survives browser parsing" {
    var html = std.Io.Writer.Allocating.init(std.testing.allocator);
    defer html.deinit();
    try writeIndex(std.testing.allocator, &html.writer, "<!-- example-buttons --><!-- example-inputs -->", .{
        "\n# </textarea> & tea\r\n", "Math\n", "Diagram\n\n", "Code",
    });
    const text = html.written();
    try std.testing.expectEqual(examples.len, std.mem.count(u8, text, "</textarea>"));
    for ([_][]const u8{
        ">\n\n# &lt;/textarea&gt; &amp; tea</textarea>",
        ">Math</textarea>",
        ">Diagram\n</textarea>",
        ">Code</textarea>",
    }) |fragment| try std.testing.expect(std.mem.indexOf(u8, text, fragment) != null);
}

test "asset URL substitution skips literal markers inside the Markdown samples" {
    var html = std.Io.Writer.Allocating.init(std.testing.allocator);
    defer html.deinit();
    const template = "<link href=\"@assets@/site.css\"><!-- example-buttons --><!-- example-inputs -->";
    try writeIndex(std.testing.allocator, &html.writer, template, @splat("@assets@/icons & <@assets@/script>"));
    const text = html.written();
    try std.testing.expectEqual(1, std.mem.count(u8, text, "@assets@/"));
    try std.testing.expectEqual(examples.len, std.mem.count(u8, text, "&#64;assets@/icons &amp; &lt;&#64;assets@/script&gt;"));
}

test "static projection reports a short output buffer" {
    var buffer: [16]u8 = undefined;
    var out = std.Io.Writer.fixed(&buffer);
    try std.testing.expectError(error.WriteFailed, writeIndex(std.testing.allocator, &out, "<!-- example-buttons --><!-- example-inputs -->", @splat("hello")));
}
