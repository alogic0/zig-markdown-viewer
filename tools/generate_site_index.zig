const std = @import("std");
const escape = @import("app_core").presentation.escape;

const Example = struct {
    id: []const u8,
    label: []const u8,
    icon: ?[]const u8 = null,
    filename: ?[]const u8 = null,
};

// The first example is already editable while the browser loads WebAssembly.
const examples = [_]Example{
    .{ .id = "notes", .label = "Field notes", .filename = "field-notes" },
    .{ .id = "math", .label = "Math" },
    .{ .id = "diagrams", .label = "Diagrams", .icon = "diagram" },
    .{ .id = "code", .label = "Code" },
};

pub fn main(init: std.process.Init) !void {
    const arena = init.arena.allocator();
    const args = try init.minimal.args.toSlice(arena);
    if (args.len != 3) return error.ExpectedOutputAndRevision;
    _ = try std.fmt.parseInt(u32, args[2], 10);

    const cwd = std.Io.Dir.cwd();
    const template = try cwd.readFileAlloc(init.io, "site/index.html", arena, .limited(1024 * 1024));
    const index = try std.mem.replaceOwned(u8, arena, template, "@revision@", args[2]);
    const head, const rest = std.mem.cut(u8, index, "<!-- example-buttons -->") orelse return error.MissingButtons;
    const middle, const tail = std.mem.cut(u8, rest, "<!-- example-inputs -->") orelse return error.MissingInputs;
    var html = std.Io.Writer.Allocating.init(arena);
    const out = &html.writer;
    try out.writeAll(head);
    for (examples, 0..) |example, i| {
        if (i != 0) try out.writeAll("\n            ");
        try out.print(
            \\<button data-example="{s}" aria-pressed="{}" aria-controls="input"><svg aria-hidden="true"><use href="#{s}"/></svg>
        , .{ example.id, i == 0, example.icon orelse example.id });
        try escape(out, example.label);
        try out.writeAll("</button>");
    }
    try out.writeAll(middle);
    for (examples, 0..) |example, i| {
        if (i != 0) try out.writeAll("\n                ");
        const filename = example.filename orelse example.id;
        const path = try arena.print("site/examples/{s}.md", .{filename});
        const source = try cwd.readFileAlloc(init.io, path, arena, .limited(1024 * 1024));
        try writeEditor(out, example, i == 0, source);
    }
    try out.writeAll(tail);
    try cwd.writeFile(init.io, .{ .sub_path = args[1], .data = html.written() });
}

fn writeEditor(out: *std.Io.Writer, example: Example, selected: bool, source: []const u8) !void {
    try out.print(
        \\<textarea {s} data-source="{s}" data-filename="{s}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" wrap="off" aria-describedby="tip">
    , .{ if (selected) "id=\"input\"" else "hidden", example.id, example.filename orelse example.id });
    // HTML strips this first newline. The file's final newline is not part of the example.
    try out.writeByte('\n');
    try escape(out, std.mem.cutSuffix(u8, source, "\r\n") orelse std.mem.cutSuffix(u8, source, "\n") orelse source);
    try out.writeAll("</textarea>");
}

test "examples remain literal textarea values, with one selected editor" {
    var html = std.Io.Writer.Allocating.init(std.testing.allocator);
    defer html.deinit();
    for (examples, 0..) |example, i| {
        try writeEditor(&html.writer, example, i == 0, "# </textarea> & tea\r\n");
    }
    const text = html.written();
    try std.testing.expectEqual(1, std.mem.count(u8, text, "id=\"input\""));
    try std.testing.expectEqual(examples.len - 1, std.mem.count(u8, text, "<textarea hidden"));
    try std.testing.expectEqual(examples.len, std.mem.count(u8, text, "# &lt;/textarea&gt; &amp; tea</textarea>"));
}
