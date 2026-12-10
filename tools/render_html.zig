const std = @import("std");
const renderer = @import("renderer_core");
const viewer_assets = @import("viewer_assets");

const max_input_size = 256 * 1024 * 1024;
const content_css = viewer_assets.content_css;
const math_css = viewer_assets.math_css;
const math_font = viewer_assets.math_font;
const font_url = "chrome-extension://__MSG_@@extension_id__/css/fonts/ZigMathSTIX.woff2";

const Theme = enum { auto, light, dark };

const Options = struct {
    input_path: []const u8,
    output_path: ?[]const u8 = null,
    theme: Theme = .auto,
    centered: bool = true,
    toc_visible: bool = true,
    code_wrap: bool = false,
    heading_metadata: []const u8 = "[]",
};

const Command = union(enum) {
    help,
    render: Options,
};

const ArgumentError = error{
    MissingInput,
    MissingOptionValue,
    MultipleInputs,
    MultipleOutputs,
    InvalidTheme,
    UnknownOption,
};

pub fn main(init: std.process.Init) !void {
    const args = try init.minimal.args.toSlice(init.arena.allocator());
    const command = parseArgs(args[1..]) catch |err| {
        var stderr_buffer: [2048]u8 = undefined;
        var stderr_writer = std.Io.File.stderr().writer(init.io, &stderr_buffer);
        const stderr = &stderr_writer.interface;
        try stderr.print("zig-md-render: {s}\n\n", .{argumentErrorMessage(err)});
        try writeUsage(stderr);
        try stderr.flush();
        std.process.exit(2);
    };

    if (command == .help) {
        var stdout_buffer: [2048]u8 = undefined;
        var stdout_writer = std.Io.File.stdout().writer(init.io, &stdout_buffer);
        try writeUsage(&stdout_writer.interface);
        try stdout_writer.interface.flush();
        return;
    }

    const options = command.render;
    const owned_output = if (options.output_path == null)
        try defaultOutputPath(init.gpa, options.input_path)
    else
        null;
    defer if (owned_output) |path| init.gpa.free(path);
    const output_path = options.output_path orelse owned_output.?;
    if (std.mem.eql(u8, options.input_path, output_path) or
        pathsReferToSameFile(init.io, init.gpa, options.input_path, output_path))
    {
        return fatal(init, "input and output paths must differ: '{s}'", .{output_path});
    }

    const source = std.Io.Dir.cwd().readFileAlloc(
        init.io,
        options.input_path,
        init.gpa,
        .limited(max_input_size),
    ) catch |err| return fatal(init, "cannot read '{s}': {s}", .{
        options.input_path,
        @errorName(err),
    });
    defer init.gpa.free(source);

    var metadata: std.Io.Writer.Allocating = .init(init.gpa);
    defer metadata.deinit();
    const document_html = renderer.renderAllocOptions(init.gpa, source, .{
        .escape_raw_html = true,
        .safe_urls = true,
        .heading_metadata = &metadata.writer,
    }) catch |err| return fatal(init, "cannot render '{s}': {s}", .{
        options.input_path,
        @errorName(err),
    });
    defer init.gpa.free(document_html);

    var export_options = options;
    export_options.heading_metadata = metadata.written();
    const html = try buildStandaloneAlloc(
        init.gpa,
        std.Io.Dir.path.basename(options.input_path),
        document_html,
        export_options,
    );
    defer init.gpa.free(html);

    var output = std.Io.Dir.cwd().createFile(init.io, output_path, .{}) catch |err| {
        return fatal(init, "cannot create '{s}': {s}", .{ output_path, @errorName(err) });
    };
    defer output.close(init.io);
    try output.writeStreamingAll(init.io, html);

    var stdout_buffer: [2048]u8 = undefined;
    var stdout_writer = std.Io.File.stdout().writer(init.io, &stdout_buffer);
    try stdout_writer.interface.print("Rendered {s} -> {s}\n", .{
        options.input_path,
        output_path,
    });
    try stdout_writer.interface.flush();
}

fn fatal(init: std.process.Init, comptime format: []const u8, args: anytype) noreturn {
    var stderr_buffer: [2048]u8 = undefined;
    var stderr_writer = std.Io.File.stderr().writer(init.io, &stderr_buffer);
    stderr_writer.interface.print("zig-md-render: " ++ format ++ "\n", args) catch {};
    stderr_writer.interface.flush() catch {};
    std.process.exit(1);
}

fn parseArgs(args: []const [:0]const u8) ArgumentError!Command {
    var options: Options = .{ .input_path = "" };
    var positional_only = false;
    var index: usize = 0;
    while (index < args.len) : (index += 1) {
        const arg: []const u8 = args[index];
        if (!positional_only and std.mem.eql(u8, arg, "--")) {
            positional_only = true;
        } else if (!positional_only and
            (std.mem.eql(u8, arg, "-h") or std.mem.eql(u8, arg, "--help")))
        {
            return .help;
        } else if (!positional_only and
            (std.mem.eql(u8, arg, "-o") or std.mem.eql(u8, arg, "--output")))
        {
            if (options.output_path != null) return error.MultipleOutputs;
            index += 1;
            if (index == args.len) return error.MissingOptionValue;
            options.output_path = args[index];
        } else if (!positional_only and std.mem.eql(u8, arg, "--theme")) {
            index += 1;
            if (index == args.len) return error.MissingOptionValue;
            options.theme = std.meta.stringToEnum(Theme, args[index]) orelse
                return error.InvalidTheme;
        } else if (!positional_only and std.mem.eql(u8, arg, "--wide")) {
            options.centered = false;
        } else if (!positional_only and std.mem.eql(u8, arg, "--wrap")) {
            options.code_wrap = true;
        } else if (!positional_only and std.mem.eql(u8, arg, "--no-toc")) {
            options.toc_visible = false;
        } else if (!positional_only and std.mem.startsWith(u8, arg, "-")) {
            return error.UnknownOption;
        } else if (options.input_path.len != 0) {
            return error.MultipleInputs;
        } else {
            options.input_path = arg;
        }
    }
    if (options.input_path.len == 0) return error.MissingInput;
    return .{ .render = options };
}

fn argumentErrorMessage(err: ArgumentError) []const u8 {
    return switch (err) {
        error.MissingInput => "missing Markdown input path",
        error.MissingOptionValue => "missing option value",
        error.MultipleInputs => "expected one Markdown input path",
        error.MultipleOutputs => "output path specified more than once",
        error.InvalidTheme => "theme must be auto, light, or dark",
        error.UnknownOption => "unknown option",
    };
}

fn writeUsage(writer: *std.Io.Writer) std.Io.Writer.Error!void {
    try writer.writeAll(
        \\Usage: zig-md-render [options] <input.md>
        \\
        \\Render Markdown to a self-contained HTML document using the native Zig renderer.
        \\
        \\Argument:
        \\  <input.md>                 Markdown source to render. Supported filename
        \\                             extensions include .md, .markdown, .mkd, and .mdx.
        \\
        \\Options:
        \\  -o, --output <path>        Write HTML to this path. Without this option,
        \\                             the input extension is replaced with .html.
        \\                             An existing output file is replaced only after
        \\                             Markdown rendering succeeds. The input itself
        \\                             is never accepted as the output path.
        \\
        \\      --theme <name>         Select the initial color theme:
        \\                               auto   follow the browser or OS preference
        \\                               light  start with the light palette
        \\                               dark   start with the dark palette
        \\                             The generated page still includes its theme
        \\                             switch. Default: auto.
        \\
        \\      --wide                 Remove the centered 960px content limit and
        \\                             use the available browser width.
        \\
        \\      --wrap                 Wrap long fenced-code lines instead of giving
        \\                             each code block a horizontal scrollbar.
        \\
        \\      --no-toc               Start with Contents hidden. The generated page
        \\                             still includes the Contents toggle.
        \\
        \\  -h, --help                 Print this option reference and exit successfully.
        \\
        \\Output behavior:
        \\  The result is one portable HTML file containing CSS, JavaScript, syntax
        \\  highlighting, Contents, theme, copy, and scroll controls. Raw HTML is
        \\  escaped, and unsafe link and image URL schemes are removed.
        \\
        \\Examples:
        \\  ./build.sh render-html -- input.md -o output.html
        \\  zig-out/bin/zig-md-render --theme dark --wide README.md
        \\
    );
}

fn defaultOutputPath(allocator: std.mem.Allocator, input: []const u8) ![]u8 {
    const extension = std.Io.Dir.path.extension(input);
    const stem = if (std.ascii.eqlIgnoreCase(extension, ".md") or
        std.ascii.eqlIgnoreCase(extension, ".markdown") or
        std.ascii.eqlIgnoreCase(extension, ".mkd") or
        std.ascii.eqlIgnoreCase(extension, ".mdx"))
        input[0 .. input.len - extension.len]
    else
        input;
    return std.fmt.allocPrint(allocator, "{s}.html", .{stem});
}

fn pathsReferToSameFile(
    io: std.Io,
    allocator: std.mem.Allocator,
    input_path: []const u8,
    output_path: []const u8,
) bool {
    const input_real = std.Io.Dir.cwd().realPathFileAlloc(io, input_path, allocator) catch
        return false;
    defer allocator.free(input_real);
    const output_real = std.Io.Dir.cwd().realPathFileAlloc(io, output_path, allocator) catch
        return false;
    defer allocator.free(output_real);
    return std.mem.eql(u8, input_real, output_real);
}

fn buildStandaloneAlloc(allocator: std.mem.Allocator, title: []const u8, document_html: []const u8, options: Options) ![]u8 {
    var css: std.Io.Writer.Allocating = .init(allocator);
    defer css.deinit();
    try css.writer.writeAll(content_css);
    if (std.mem.indexOf(u8, document_html, "zig-math-composite") != null) try writeStandaloneMathCss(&css.writer);
    var toc: std.Io.Writer.Allocating = .init(allocator);
    defer toc.deinit();
    const headings = try std.json.parseFromSlice([]const @import("app_core").presentation.Heading, allocator, options.heading_metadata, .{ .ignore_unknown_fields = true });
    defer headings.deinit();
    try @import("app_core").presentation.toc(&toc.writer, headings.value);
    var enhanced: std.Io.Writer.Allocating = .init(allocator);
    defer enhanced.deinit();
    try writeEnhancedCodeBlocks(document_html, &enhanced.writer);
    return @import("app_core").standalone.build(allocator, .{
        .title = title,
        .theme = @fromBackingInt(@intCast(@backingInt(options.theme))),
        .centered = options.centered,
        .tocVisible = options.toc_visible,
        .codeWrap = options.code_wrap,
        .css = css.written(),
        .tocHtml = toc.written(),
        .documentHtml = enhanced.written(),
    });
}

fn writeStandaloneMathCss(out: *std.Io.Writer) std.Io.Writer.Error!void {
    const start = std.mem.indexOf(u8, math_css, font_url) orelse unreachable;
    try out.writeAll(math_css[0..start]);
    try out.writeAll("data:font/woff2;base64,");
    try out.printBase64(math_font);
    try out.writeAll(math_css[start + font_url.len ..]);
}

fn writeEnhancedCodeBlocks(html: []const u8, writer: *std.Io.Writer) !void {
    var cursor: usize = 0;
    while (std.mem.indexOfPos(u8, html, cursor, "<pre")) |start| {
        const tag_end = std.mem.indexOfScalarPos(u8, html, start, '>') orelse break;
        const close_start = std.mem.indexOfPos(u8, html, tag_end + 1, "</pre>") orelse break;
        const end = close_start + "</pre>".len;
        try writer.writeAll(html[cursor..start]);
        cursor = end;
        const body = html[tag_end + 1 .. close_start];
        const has_code = std.mem.startsWith(u8, body, "<code>") or std.mem.startsWith(u8, body, "<code ");
        if (!has_code or !std.mem.endsWith(u8, body, "</code>")) {
            try writer.writeAll(html[start..end]);
            continue;
        }
        try writer.writeAll("<div class=\"zig-md-code-block\">");
        try writer.writeAll(html[start..end]);

        const pre_tag = html[start .. tag_end + 1];
        try @import("app_core").presentation.controlsEscaped(writer, attributeValue(pre_tag, "data-language") orelse "");
        try writer.writeAll("</div>");
    }
    try writer.writeAll(html[cursor..]);
}

fn attributeValue(tag: []const u8, name: []const u8) ?[]const u8 {
    var marker_buffer: [64]u8 = undefined;
    if (name.len + 2 > marker_buffer.len) return null;
    @memcpy(marker_buffer[0..name.len], name);
    marker_buffer[name.len] = '=';
    marker_buffer[name.len + 1] = '"';
    const marker = marker_buffer[0 .. name.len + 2];
    const marker_start = std.mem.indexOf(u8, tag, marker) orelse return null;
    const value_start = marker_start + marker.len;
    const value_end = std.mem.indexOfScalarPos(u8, tag, value_start, '"') orelse return null;
    return tag[value_start..value_end];
}

test "arguments select native standalone options" {
    const command = try parseArgs(&.{
        "--theme",
        "dark",
        "--wide",
        "--wrap",
        "--no-toc",
        "input.md",
        "-o",
        "output.html",
    });
    const options = command.render;
    try std.testing.expectEqualStrings("input.md", options.input_path);
    try std.testing.expectEqualStrings("output.html", options.output_path.?);
    try std.testing.expectEqual(Theme.dark, options.theme);
    try std.testing.expect(!options.centered);
    try std.testing.expect(!options.toc_visible);
    try std.testing.expect(options.code_wrap);
}

test "help option documents every rendering option" {
    const command = try parseArgs(&.{"--help"});
    try std.testing.expect(command == .help);

    var writer: std.Io.Writer.Allocating = .init(std.testing.allocator);
    const usage_writer = &writer.writer;
    try writeUsage(usage_writer);
    const usage = try writer.toOwnedSlice();
    defer std.testing.allocator.free(usage);

    const documented_options: []const []const u8 = &.{
        "--output",
        "--theme",
        "--wide",
        "--wrap",
        "--no-toc",
        "--help",
    };
    for (documented_options) |option| {
        try std.testing.expect(std.mem.indexOf(u8, usage, option) != null);
    }
    try std.testing.expect(std.mem.indexOf(u8, usage, "auto   follow") != null);
    try std.testing.expect(std.mem.indexOf(u8, usage, "input itself") != null);
    try std.testing.expect(std.mem.indexOf(u8, usage, "one portable HTML file") != null);
}

test "default output replaces Markdown extensions" {
    const output = try defaultOutputPath(std.testing.allocator, "/tmp/example.markdown");
    defer std.testing.allocator.free(output);
    try std.testing.expectEqualStrings("/tmp/example.html", output);
}

test "standalone output contains navigation and enhanced code" {
    const document_html =
        "<h2 id=\"example\"><a class=\"zig-md-heading-anchor\" href=\"#example\" " ++
        "aria-label=\"Link to Example\">#</a>Example</h2>\n" ++
        "<pre data-language=\"zig\"><code class=\"language-zig\">const x = 1;</code></pre>\n";
    const html = try buildStandaloneAlloc(std.testing.allocator, "Example.md", document_html, .{
        .input_path = "Example.md",
        .heading_metadata = "[{\"id\":\"example\",\"label\":\"Example\",\"level\":2}]",
    });
    defer std.testing.allocator.free(html);
    try std.testing.expect(std.mem.startsWith(u8, html, "<!doctype html>"));
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"level-2\">Example</a>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"zig-md-language\">zig</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"zig-md-copy\">Copy</button>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "--zig-md-syntax-comment: #545454") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "data:font/woff2") == null);
    try std.testing.expect(std.mem.indexOf(u8, html, font_url) == null);
}

test "standalone visual math embeds its font" {
    const html = try buildStandaloneAlloc(
        std.testing.allocator,
        "Math.md",
        "<span class=\"zig-math-composite\"></span>",
        .{ .input_path = "Math.md" },
    );
    defer std.testing.allocator.free(html);
    try std.testing.expect(std.mem.indexOf(u8, html, "data:font/woff2;base64,d09GMg") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, font_url) == null);
}

test "native export keeps metadata separate from following code controls" {
    const source = "---\ntitle: Cooking\n---\n\n# Preparation\n\n" ++
        "~~~\nWarm the pan\n~~~\n\n~~~zig\nconst minutes = 30;\n~~~\n";
    const document_html = try renderer.renderAllocOptions(std.testing.allocator, source, .{
        .escape_raw_html = true,
        .safe_urls = true,
    });
    defer std.testing.allocator.free(document_html);
    const html = try buildStandaloneAlloc(std.testing.allocator, "Recipe", document_html, .{ .input_path = "Recipe.md" });
    defer std.testing.allocator.free(html);

    const wrapper = "<div class=\"zig-md-code-block\">";
    const copy = "<button type=\"button\" class=\"zig-md-copy\">Copy</button>";
    try std.testing.expect(std.mem.indexOf(u8, html, "<summary>Document metadata</summary><pre>\ntitle: Cooking\n</pre></details>\n<h1") != null);
    try std.testing.expectEqual(@as(usize, 2), std.mem.count(u8, html, wrapper));
    try std.testing.expect(std.mem.indexOf(u8, html, wrapper ++ "<pre><code>Warm the pan\n</code></pre>" ++ copy ++ "</div>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, wrapper ++ "<pre data-language=\"zig\"><code class=\"language-zig\">") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "</code></pre><span class=\"zig-md-language\">zig</span>" ++ copy ++ "</div>") != null);
}
