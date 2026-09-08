const std = @import("std");
const syntax = @import("native_syntax");
const syntax_registry = @import("native_syntax_registry");

pub fn fenceLanguage(info: []const u8) []const u8 {
    var start: usize = 0;
    while (start < info.len and isInfoWhitespace(info[start])) start += 1;

    var end = start;
    while (end < info.len and !isInfoWhitespace(info[end])) end += 1;
    return info[start..end];
}

pub fn backendFor(name: []const u8) ?syntax.Backend {
    return syntax_registry.backendForName(name);
}

pub fn renderAlloc(
    allocator: std.mem.Allocator,
    language: []const u8,
    source: []const u8,
) ?[]u8 {
    const backend = backendFor(fenceLanguage(language)) orelse return null;

    var sink: syntax.CaptureSink = .init(allocator, source.len);
    defer sink.deinit();
    backend.highlight(source, &sink) catch return null;
    if (std.mem.eql(u8, backend.info.canonical_name, "markdown")) {
        highlightMarkdownHtml(source, &sink) catch return null;
    }

    var writer: std.Io.Writer.Allocating = .init(allocator);
    defer writer.deinit();
    syntax.html.render(source, sink.captures(), allocator, &writer.writer) catch return null;
    return writer.toOwnedSlice() catch null;
}

fn highlightMarkdownHtml(source: []const u8, sink: *syntax.CaptureSink) syntax.HighlightError!void {
    const html_backend = backendFor("html") orelse return;
    // The Markdown backend marks only HTML nodes as embedded. Use those spans
    // so angle brackets in code, autolinks, and ordinary text stay Markdown.
    const markdown_capture_count = sink.captures().len;
    for (0..markdown_capture_count) |index| {
        // Copy before appending: adding HTML captures can reallocate the sink.
        const capture = sink.captures()[index];
        if (capture.scope != .embedded) continue;
        const fragment = source[capture.span.start..capture.span.end];
        var html_sink: syntax.CaptureSink = .init(sink.allocator, fragment.len);
        defer html_sink.deinit();
        try html_backend.highlight(fragment, &html_sink);
        for (html_sink.captures()) |html_capture| {
            try sink.add(
                capture.span.start + html_capture.span.start,
                capture.span.start + html_capture.span.end,
                html_capture.scope,
            );
        }
    }
}

fn isInfoWhitespace(byte: u8) bool {
    return byte == ' ' or byte == '\t' or byte == '\r' or byte == '\n';
}

/// Compose search ranges with the fixed span/entity vocabulary emitted by
/// native_syntax.html. Never pass browser/raw HTML to this function.
pub fn writeSearch(html: []const u8, source: []const u8, matches: anytype, active: ?usize, writer: *std.Io.Writer) !void {
    var html_offset: usize = 0;
    var source_offset: usize = 0;
    var match_index: usize = 0;
    var open: ?usize = null;
    while (html_offset < html.len) {
        if (html[html_offset] == '<') {
            if (open != null) {
                try writer.writeAll("</mark>");
                open = null;
            }
            const end = (std.mem.indexOfScalarPos(u8, html, html_offset, '>') orelse return error.InvalidHighlight) + 1;
            try writer.writeAll(html[html_offset..end]);
            html_offset = end;
            continue;
        }
        if (source_offset >= source.len) return error.InvalidHighlight;
        while (match_index < matches.len and matches[match_index].end_byte <= source_offset) match_index += 1;
        const wanted: ?usize = if (match_index < matches.len and matches[match_index].start_byte <= source_offset and
            matches[match_index].end_byte > matches[match_index].start_byte) match_index else null;
        if (open != wanted) {
            if (open != null) try writer.writeAll("</mark>");
            if (wanted) |index| try writer.print(
                "<mark class=\"zig-editor-search-match{s}\" data-search-index=\"{d}\">",
                .{ if (active == index) " is-active" else "", index },
            );
            open = wanted;
        }
        const width = try std.unicode.utf8ByteSequenceLength(source[source_offset]);
        const end = if (html[html_offset] == '&')
            (std.mem.indexOfScalarPos(u8, html, html_offset, ';') orelse return error.InvalidHighlight) + 1
        else
            html_offset + width;
        if (end > html.len) return error.InvalidHighlight;
        try writer.writeAll(html[html_offset..end]);
        html_offset = end;
        source_offset += width;
    }
    if (open != null) try writer.writeAll("</mark>");
    if (source_offset != source.len) return error.InvalidHighlight;
}

test "search decorations span syntax boundaries without changing escaped Unicode text" {
    const Match = struct { start_byte: usize, end_byte: usize };
    var writer: std.Io.Writer.Allocating = .init(std.testing.allocator);
    defer writer.deinit();
    try writeSearch("a<span class=\"syntax-tag\">&amp;世</span>b", "a&世b", &[_]Match{.{ .start_byte = 0, .end_byte = 5 }}, 0, &writer.writer);
    try std.testing.expectEqualStrings(
        "<mark class=\"zig-editor-search-match is-active\" data-search-index=\"0\">a</mark>" ++
            "<span class=\"syntax-tag\"><mark class=\"zig-editor-search-match is-active\" data-search-index=\"0\">&amp;世</mark></span>b",
        writer.written(),
    );
}

test "Markdown HTML inserts use HTML captures at their original byte offsets" {
    const source = "# Heading\r\n\r\nПривет <span class=\"note\">世界</span>.\r\n\r\n" ++
        "<div>\r\n<!-- comment -->\r\n</div>\r\n\r\n" ++
        "`<i>literal</i>`\r\n\r\n```text\r\n<b>literal</b>\r\n```\r\n";
    const html = renderAlloc(std.testing.allocator, "md", source).?;
    defer std.testing.allocator.free(html);
    for ([_][]const u8{
        "<span class=\"syntax-markup-heading\"># Heading</span>\r\n",
        "Привет <span class=\"syntax-embedded syntax-punctuation\">&lt;</span>",
        "<span class=\"syntax-embedded syntax-tag\">span</span>",
        "<span class=\"syntax-attribute syntax-embedded\">class</span>",
        "<span class=\"syntax-embedded syntax-string\">&quot;note&quot;</span>",
        "世界<span class=\"syntax-embedded syntax-punctuation\">&lt;</span>",
        "<span class=\"syntax-comment syntax-embedded\">&lt;!-- comment --&gt;</span>",
        "<span class=\"syntax-markup-code\">`&lt;i&gt;literal&lt;/i&gt;`</span>",
        "<span class=\"syntax-markup-code\">```text\r\n&lt;b&gt;literal&lt;/b&gt;\r\n```</span>",
    }) |expected| {
        try std.testing.expect(std.mem.indexOf(u8, html, expected) != null);
    }
}

test "routes every quality-verified backend" {
    for (syntax_registry.backends) |backend| {
        try std.testing.expect(backend.info.support_level != .experimental);
        try std.testing.expectEqualStrings(
            backend.info.canonical_name,
            backendFor(backend.info.canonical_name).?.info.canonical_name,
        );
    }
}

test "routes aliases and ignores fence attributes" {
    try std.testing.expectEqualStrings("javascript", backendFor("JS").?.info.canonical_name);
    try std.testing.expectEqualStrings("bash", backendFor("shell").?.info.canonical_name);
    try std.testing.expectEqualStrings("markdown", backendFor("md").?.info.canonical_name);
    try std.testing.expectEqualStrings("zig", backendFor(fenceLanguage(" zig title=demo")).?.info.canonical_name);
    try std.testing.expectEqual(null, backendFor("unknown-language"));
}

test "does not route experimental or unsupported dialect aliases" {
    for ([_][]const u8{
        "jsx",
        "tsx",
        "glsl",
        "conf",
        "nimble",
    }) |name| {
        try std.testing.expectEqual(null, backendFor(name));
    }
}

test "renders exact structural classifications" {
    const html = renderAlloc(
        std.testing.allocator,
        "javascript",
        "const answer = thing.value();",
    ).?;
    defer std.testing.allocator.free(html);

    try std.testing.expectEqualStrings(
        "<span class=\"syntax-keyword\">const</span> " ++
            "<span class=\"syntax-variable\">answer</span> " ++
            "<span class=\"syntax-operator\">=</span> " ++
            "<span class=\"syntax-variable\">thing</span>" ++
            "<span class=\"syntax-punctuation\">.</span>" ++
            "<span class=\"syntax-function syntax-property\">value</span>" ++
            "<span class=\"syntax-punctuation\">(</span>" ++
            "<span class=\"syntax-punctuation\">)</span>" ++
            "<span class=\"syntax-punctuation\">;</span>",
        html,
    );
}

test "renders exact verified lexical classifications" {
    const html = renderAlloc(
        std.testing.allocator,
        "json",
        "{\"ok\": true}",
    ).?;
    defer std.testing.allocator.free(html);

    try std.testing.expectEqualStrings(
        "<span class=\"syntax-punctuation\">{</span>" ++
            "<span class=\"syntax-property\">&quot;ok&quot;</span>" ++
            "<span class=\"syntax-punctuation\">:</span> " ++
            "<span class=\"syntax-boolean\">true</span>" ++
            "<span class=\"syntax-punctuation\">}</span>",
        html,
    );
}

test "renders exact TOML key and value classifications" {
    const html = renderAlloc(
        std.testing.allocator,
        "toml",
        "title = \"demo\"",
    ).?;
    defer std.testing.allocator.free(html);

    try std.testing.expectEqualStrings(
        "<span class=\"syntax-property\">title</span> " ++
            "<span class=\"syntax-operator\">=</span> " ++
            "<span class=\"syntax-string\">&quot;demo&quot;</span>",
        html,
    );
}

test "renders exact YAML key and value classifications" {
    const html = renderAlloc(
        std.testing.allocator,
        "yml",
        "name: \"demo\"\nenabled: true",
    ).?;
    defer std.testing.allocator.free(html);

    try std.testing.expectEqualStrings(
        "<span class=\"syntax-property\">name</span>" ++
            "<span class=\"syntax-operator\">:</span> " ++
            "<span class=\"syntax-string\">&quot;demo&quot;</span>\n" ++
            "<span class=\"syntax-property\">enabled</span>" ++
            "<span class=\"syntax-operator\">:</span> " ++
            "<span class=\"syntax-boolean\">true</span>",
        html,
    );
}

test "renders exact composed Dockerfile classifications" {
    const html = renderAlloc(
        std.testing.allocator,
        "dockerfile",
        "RUN echo \"$HOME\"",
    ).?;
    defer std.testing.allocator.free(html);

    try std.testing.expectEqualStrings(
        "<span class=\"syntax-keyword\">RUN</span> " ++
            "<span class=\"syntax-builtin syntax-embedded syntax-function\">echo</span>" ++
            "<span class=\"syntax-embedded\"> </span>" ++
            "<span class=\"syntax-embedded syntax-string\">&quot;</span>" ++
            "<span class=\"syntax-embedded syntax-string syntax-variable\">$HOME</span>" ++
            "<span class=\"syntax-embedded syntax-string\">&quot;</span>",
        html,
    );
}

test "renders exact structural Python classifications" {
    const html = renderAlloc(
        std.testing.allocator,
        "py",
        "def greet(name: str):\n    return name.upper()",
    ).?;
    defer std.testing.allocator.free(html);

    try std.testing.expectEqualStrings(
        "<span class=\"syntax-keyword\">def</span> " ++
            "<span class=\"syntax-function\">greet</span>" ++
            "<span class=\"syntax-punctuation\">(</span>" ++
            "<span class=\"syntax-parameter\">name</span>" ++
            "<span class=\"syntax-operator\">:</span> " ++
            "<span class=\"syntax-builtin syntax-type\">str</span>" ++
            "<span class=\"syntax-punctuation\">)</span>" ++
            "<span class=\"syntax-operator\">:</span>\n    " ++
            "<span class=\"syntax-keyword\">return</span> " ++
            "<span class=\"syntax-variable\">name</span>" ++
            "<span class=\"syntax-punctuation\">.</span>" ++
            "<span class=\"syntax-function syntax-property\">upper</span>" ++
            "<span class=\"syntax-punctuation\">(</span>" ++
            "<span class=\"syntax-punctuation\">)</span>",
        html,
    );
}

test "renders exact SQL lexical classifications" {
    const html = renderAlloc(std.testing.allocator, "sql", "SELECT count(\"user_id\") WHERE id = :id;").?;
    defer std.testing.allocator.free(html);

    try std.testing.expectEqualStrings(
        "<span class=\"syntax-keyword\">SELECT</span> " ++
            "<span class=\"syntax-function\">count</span>" ++
            "<span class=\"syntax-punctuation\">(</span>" ++
            "<span class=\"syntax-property\">&quot;user_id&quot;</span>" ++
            "<span class=\"syntax-punctuation\">)</span> " ++
            "<span class=\"syntax-keyword\">WHERE</span> " ++
            "<span class=\"syntax-variable\">id</span> " ++
            "<span class=\"syntax-operator\">=</span> " ++
            "<span class=\"syntax-parameter\">:id</span>" ++
            "<span class=\"syntax-punctuation\">;</span>",
        html,
    );
}

test "renders exact HCL lexical classifications" {
    const html = renderAlloc(std.testing.allocator, "terraform", "enabled = true\nname = format(\"app\")").?;
    defer std.testing.allocator.free(html);

    try std.testing.expectEqualStrings(
        "<span class=\"syntax-property\">enabled</span> " ++
            "<span class=\"syntax-operator\">=</span> " ++
            "<span class=\"syntax-boolean\">true</span>\n" ++
            "<span class=\"syntax-property\">name</span> " ++
            "<span class=\"syntax-operator\">=</span> " ++
            "<span class=\"syntax-function\">format</span>" ++
            "<span class=\"syntax-punctuation\">(</span>" ++
            "<span class=\"syntax-string\">&quot;app&quot;</span>" ++
            "<span class=\"syntax-punctuation\">)</span>",
        html,
    );
}

test "renders exact composed Make classifications" {
    const html = renderAlloc(std.testing.allocator, "makefile", "app:\n\techo hi").?;
    defer std.testing.allocator.free(html);

    try std.testing.expectEqualStrings(
        "<span class=\"syntax-label\">app</span>" ++
            "<span class=\"syntax-operator\">:</span>\n\t" ++
            "<span class=\"syntax-builtin syntax-embedded syntax-function\">echo</span>" ++
            "<span class=\"syntax-embedded\"> hi</span>",
        html,
    );
}

test "renders exact CMake lexical classifications" {
    const html = renderAlloc(std.testing.allocator, "cmake", "if(ON)\n  message(\"ready\")\nendif()").?;
    defer std.testing.allocator.free(html);

    try std.testing.expectEqualStrings(
        "<span class=\"syntax-keyword\">if</span>" ++
            "<span class=\"syntax-punctuation\">(</span>" ++
            "<span class=\"syntax-boolean\">ON</span>" ++
            "<span class=\"syntax-punctuation\">)</span>\n  " ++
            "<span class=\"syntax-function\">message</span>" ++
            "<span class=\"syntax-punctuation\">(</span>" ++
            "<span class=\"syntax-string\">&quot;ready&quot;</span>" ++
            "<span class=\"syntax-punctuation\">)</span>\n" ++
            "<span class=\"syntax-keyword\">endif</span>" ++
            "<span class=\"syntax-punctuation\">(</span>" ++
            "<span class=\"syntax-punctuation\">)</span>",
        html,
    );
}

test "renders exact KDL lexical classifications" {
    const html = renderAlloc(std.testing.allocator, "kdl", "service image=\"demo\" enabled=true").?;
    defer std.testing.allocator.free(html);

    try std.testing.expectEqualStrings(
        "<span class=\"syntax-tag\">service</span> " ++
            "<span class=\"syntax-property\">image</span>" ++
            "<span class=\"syntax-operator\">=</span>" ++
            "<span class=\"syntax-string\">&quot;demo&quot;</span> " ++
            "<span class=\"syntax-property\">enabled</span>" ++
            "<span class=\"syntax-operator\">=</span>" ++
            "<span class=\"syntax-boolean\">true</span>",
        html,
    );
}

test "renders exact SSH config lexical classifications" {
    const html = renderAlloc(std.testing.allocator, "sshconfig", "Host demo\n  Port 2222").?;
    defer std.testing.allocator.free(html);

    try std.testing.expectEqualStrings(
        "<span class=\"syntax-keyword\">Host</span> demo\n  " ++
            "<span class=\"syntax-property\">Port</span> " ++
            "<span class=\"syntax-number\">2222</span>",
        html,
    );
}

test "renders exact Git commit lexical classifications" {
    const html = renderAlloc(std.testing.allocator, "git-commit", "feat: render safely").?;
    defer std.testing.allocator.free(html);

    try std.testing.expectEqualStrings(
        "<span class=\"syntax-keyword syntax-markup-heading\">feat</span>" ++
            "<span class=\"syntax-punctuation syntax-markup-heading\">:</span>" ++
            "<span class=\"syntax-markup-heading\"> render safely</span>",
        html,
    );
}

test "renders exact composed Git rebase classifications" {
    const html = renderAlloc(std.testing.allocator, "gitrebase", "pick abc123 render safely\nexec echo done").?;
    defer std.testing.allocator.free(html);

    try std.testing.expectEqualStrings(
        "<span class=\"syntax-keyword\">pick</span> " ++
            "<span class=\"syntax-constant\">abc123</span> " ++
            "<span class=\"syntax-string\">render safely</span>\n" ++
            "<span class=\"syntax-keyword\">exec</span> " ++
            "<span class=\"syntax-builtin syntax-embedded syntax-function\">echo</span>" ++
            "<span class=\"syntax-embedded\"> </span>" ++
            "<span class=\"syntax-embedded syntax-keyword\">done</span>",
        html,
    );
}

test "renders exact Gettext PO lexical classifications" {
    const html = renderAlloc(std.testing.allocator, "gettext", "msgid \"file\"\nmsgstr[0] \"Datei\"").?;
    defer std.testing.allocator.free(html);

    try std.testing.expectEqualStrings(
        "<span class=\"syntax-keyword\">msgid</span> " ++
            "<span class=\"syntax-string\">&quot;file&quot;</span>\n" ++
            "<span class=\"syntax-keyword\">msgstr</span>" ++
            "<span class=\"syntax-punctuation\">[</span>" ++
            "<span class=\"syntax-number\">0</span>" ++
            "<span class=\"syntax-punctuation\">]</span> " ++
            "<span class=\"syntax-string\">&quot;Datei&quot;</span>",
        html,
    );
}

test "renders exact Ninja lexical classifications" {
    const html = renderAlloc(std.testing.allocator, "ninja", "rule cc\n  command = cc $in\nbuild app: cc main.c").?;
    defer std.testing.allocator.free(html);

    try std.testing.expectEqualStrings(
        "<span class=\"syntax-keyword\">rule</span> " ++
            "<span class=\"syntax-label\">cc</span>\n  " ++
            "<span class=\"syntax-property\">command</span> " ++
            "<span class=\"syntax-operator\">=</span> cc " ++
            "<span class=\"syntax-variable\">$in</span>\n" ++
            "<span class=\"syntax-keyword\">build</span> " ++
            "<span class=\"syntax-label\">app</span>" ++
            "<span class=\"syntax-operator\">:</span> " ++
            "<span class=\"syntax-type\">cc</span> " ++
            "<span class=\"syntax-string\">main.c</span>",
        html,
    );
}

test "unsupported dialects request plain-text fallback" {
    try std.testing.expectEqual(
        null,
        renderAlloc(std.testing.allocator, "jsx", "const node = <main />"),
    );
}
