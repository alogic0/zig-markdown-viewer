const std = @import("std");
pub const Entry = struct { name: []const u8, language: []const u8 };
pub const extensions = [_]Entry{
    .{ .name = "zig", .language = "zig" },
    .{ .name = "zon", .language = "zig" },
    .{ .name = "c", .language = "c" },
    .{ .name = "h", .language = "c" },
    .{ .name = "cc", .language = "cpp" },
    .{ .name = "cpp", .language = "cpp" },
    .{ .name = "cxx", .language = "cpp" },
    .{ .name = "hpp", .language = "cpp" },
    .{ .name = "hh", .language = "cpp" },
    .{ .name = "hxx", .language = "cpp" },
    .{ .name = "cs", .language = "c-sharp" },
    .{ .name = "m", .language = "objc" },
    .{ .name = "mm", .language = "objc" },
    .{ .name = "rs", .language = "rust" },
    .{ .name = "go", .language = "go" },
    .{ .name = "java", .language = "java" },
    .{ .name = "kt", .language = "kotlin" },
    .{ .name = "kts", .language = "kotlin" },
    .{ .name = "swift", .language = "swift" },
    .{ .name = "js", .language = "javascript" },
    .{ .name = "mjs", .language = "javascript" },
    .{ .name = "cjs", .language = "javascript" },
    .{ .name = "ts", .language = "typescript" },
    .{ .name = "mts", .language = "typescript" },
    .{ .name = "cts", .language = "typescript" },
    .{ .name = "py", .language = "python" },
    .{ .name = "rb", .language = "ruby" },
    .{ .name = "php", .language = "php" },
    .{ .name = "lua", .language = "lua" },
    .{ .name = "pl", .language = "perl" },
    .{ .name = "pm", .language = "perl" },
    .{ .name = "sh", .language = "bash" },
    .{ .name = "bash", .language = "bash" },
    .{ .name = "zsh", .language = "bash" },
    .{ .name = "fish", .language = "fish" },
    .{ .name = "ps1", .language = "powershell" },
    .{ .name = "bat", .language = "batch" },
    .{ .name = "cmd", .language = "batch" },
    .{ .name = "ex", .language = "elixir" },
    .{ .name = "exs", .language = "elixir" },
    .{ .name = "jl", .language = "julia" },
    .{ .name = "hs", .language = "haskell" },
    .{ .name = "lhs", .language = "haskell" },
    .{ .name = "ml", .language = "ocaml" },
    .{ .name = "mli", .language = "ocaml" },
    .{ .name = "fs", .language = "fsharp" },
    .{ .name = "fsx", .language = "fsharp" },
    .{ .name = "gleam", .language = "gleam" },
    .{ .name = "d", .language = "d" },
    .{ .name = "v", .language = "v" },
    .{ .name = "odin", .language = "odin" },
    .{ .name = "c3", .language = "c3" },
    .{ .name = "elm", .language = "elm" },
    .{ .name = "purs", .language = "purescript" },
    .{ .name = "sv", .language = "systemverilog" },
    .{ .name = "svh", .language = "systemverilog" },
    .{ .name = "nim", .language = "nim" },
    .{ .name = "asm", .language = "asm" },
    .{ .name = "s", .language = "asm" },
    .{ .name = "nasm", .language = "nasm" },
    .{ .name = "scad", .language = "openscad" },
    .{ .name = "ha", .language = "hare" },
    .{ .name = "ncl", .language = "nickel" },
    .{ .name = "agda", .language = "agda" },
    .{ .name = "vim", .language = "vim" },
    .{ .name = "tal", .language = "uxntal" },
    .{ .name = "f", .language = "fortran" },
    .{ .name = "f90", .language = "fortran" },
    .{ .name = "f95", .language = "fortran" },
    .{ .name = "f03", .language = "fortran" },
    .{ .name = "f08", .language = "fortran" },
    .{ .name = "sql", .language = "sql" },
    .{ .name = "json", .language = "json" },
    .{ .name = "toml", .language = "toml" },
    .{ .name = "yaml", .language = "yaml" },
    .{ .name = "yml", .language = "yaml" },
    .{ .name = "hcl", .language = "hcl" },
    .{ .name = "tf", .language = "hcl" },
    .{ .name = "nix", .language = "nix" },
    .{ .name = "kdl", .language = "kdl" },
    .{ .name = "proto", .language = "proto" },
    .{ .name = "tex", .language = "latex" },
    .{ .name = "sty", .language = "latex" },
    .{ .name = "cls", .language = "latex" },
    .{ .name = "xml", .language = "xml" },
    .{ .name = "xsd", .language = "xml" },
    .{ .name = "xsl", .language = "xml" },
    .{ .name = "xslt", .language = "xml" },
    .{ .name = "csproj", .language = "xml" },
    .{ .name = "props", .language = "xml" },
    .{ .name = "css", .language = "css" },
    .{ .name = "vue", .language = "vue" },
    .{ .name = "astro", .language = "astro" },
    .{ .name = "diff", .language = "diff" },
    .{ .name = "patch", .language = "diff" },
    .{ .name = "cmake", .language = "cmake" },
    .{ .name = "ninja", .language = "ninja" },
    .{ .name = "bzl", .language = "starlark" },
    .{ .name = "bazel", .language = "starlark" },
    .{ .name = "typ", .language = "typst" },
    .{ .name = "org", .language = "org" },
    .{ .name = "rst", .language = "rst" },
    .{ .name = "po", .language = "po" },
    .{ .name = "pot", .language = "po" },
    .{ .name = "hurl", .language = "hurl" },
    .{ .name = "mlir", .language = "mlir" },
    .{ .name = "td", .language = "tablegen" },
    .{ .name = "ll", .language = "llvm" },
    .{ .name = "pdll", .language = "pdll" },
    .{ .name = "dtd", .language = "dtd" },
    .{ .name = "eml", .language = "mail" },
    .{ .name = "ziggy", .language = "ziggy" },
    .{ .name = "ziggy-schema", .language = "ziggy-schema" },
    .{ .name = "scripty", .language = "scripty" },
    .{ .name = "superhtml", .language = "superhtml" },
};
pub const fileNames = [_]Entry{
    .{ .name = "dockerfile", .language = "dockerfile" },
    .{ .name = "makefile", .language = "make" },
    .{ .name = "gnumakefile", .language = "make" },
    .{ .name = "cmakelists.txt", .language = "cmake" },
    .{ .name = "build", .language = "starlark" },
    .{ .name = "workspace", .language = "starlark" },
    .{ .name = "git-rebase-todo", .language = "git-rebase" },
};

pub fn markdownExtension(path: []const u8) ?[]const u8 {
    for ([_][]const u8{ ".md", ".markdown", ".mkd", ".mdx" }) |extension| {
        if (std.ascii.endsWithIgnoreCase(path, extension)) return extension;
    }
    return null;
}

pub fn markdownDocument(path: []const u8, content_type: []const u8, source_start: []const u8) enum { markdown, html, other } {
    const separator = std.mem.indexOfScalar(u8, content_type, ';') orelse content_type.len;
    const mime = std.mem.trim(u8, content_type[0..separator], " \t");
    if (std.ascii.eqlIgnoreCase(mime, "text/html") or std.ascii.eqlIgnoreCase(mime, "application/xhtml+xml")) return .html;
    if (markdownExtension(path) == null) return .other;
    if (std.ascii.eqlIgnoreCase(mime, "text/plain")) {
        // Some servers send a whole HTML document as plain text. Preserve indented
        // Markdown code blocks and ordinary inline HTML such as <details>.
        const without_bom = if (std.mem.startsWith(u8, source_start, "\xef\xbb\xbf")) source_start[3..] else source_start;
        const start = std.mem.trimStart(u8, without_bom, "\r\n");
        const tag = std.mem.trimStart(u8, start, " ");
        if (start.len - tag.len <= 3) {
            for ([_][]const u8{ "<!doctype html", "<html" }) |prefix| {
                if (std.ascii.startsWithIgnoreCase(tag, prefix) and tag.len > prefix.len and
                    (tag[prefix.len] == '>' or std.ascii.isWhitespace(tag[prefix.len]))) return .html;
            }
        }
        return .markdown;
    }
    for ([_][]const u8{ "text/markdown", "text/x-markdown", "text/mdx", "application/markdown", "application/x-markdown", "application/mdx" }) |supported| {
        if (std.ascii.eqlIgnoreCase(mime, supported)) return .markdown;
    }
    return .other;
}

pub fn language(protocol: []const u8, name: []const u8) ?[]const u8 {
    if (!std.mem.eql(u8, protocol, "file:")) return null;
    for (fileNames) |entry| if (std.ascii.eqlIgnoreCase(entry.name, name)) return entry.language;
    const dot = std.mem.lastIndexOfScalar(u8, name, '.') orelse return null;
    for (extensions) |entry| if (std.ascii.eqlIgnoreCase(entry.name, name[dot + 1 ..])) return entry.language;
    return null;
}

pub fn redirect(allocator: std.mem.Allocator, id: u32, destination: []const u8) ![]u8 {
    const substitution = try std.fmt.allocPrint(allocator, "{s}#\\0", .{destination});
    defer allocator.free(substitution);
    return std.json.Stringify.valueAlloc(allocator, .{
        .id = id,
        .priority = @as(u32, 1),
        .action = .{ .type = "redirect", .redirect = .{ .regexSubstitution = substitution } },
        .condition = .{ .regexFilter = "^file://[^?#]*\\.sh(?:\\?[^#]*)?$", .isUrlFilterCaseSensitive = false, .resourceTypes = .{"main_frame"} },
    }, .{});
}

test "file classification preserves local-only eligibility" {
    try std.testing.expectEqualStrings("zig", language("file:", "main.ZIG").?);
    try std.testing.expectEqualStrings("cmake", language("file:", "CMakeLists.txt").?);
    try std.testing.expect(language("https:", "main.zig") == null);
    try std.testing.expect(language("file:", "report.html") == null);
    try std.testing.expect(language("file:", "build.sh.zip") == null);
}

test "Markdown navigation uses the pathname and the response media type" {
    try std.testing.expect(markdownDocument("/README.MD", "Text/Plain; charset=utf-8", "# Title") == .markdown);
    try std.testing.expect(markdownDocument("/README.markdown", "text/x-markdown", "<em>inline</em>") == .markdown);
    try std.testing.expect(markdownDocument("/readme.mdx", "text/mdx", "") == .markdown);
    try std.testing.expect(markdownDocument("/article", "text/markdown", "# Heading") == .other);
    for ([_][]const u8{ "text/html; charset=utf-8", "application/xhtml+xml" }) |mime|
        try std.testing.expect(markdownDocument("/view.mkd", mime, "<pre># Heading</pre>") == .html);
    for ([_][]const u8{ "", "application/json", "application/xml", "image/svg+xml", "text/css" }) |mime|
        try std.testing.expect(markdownDocument("/view.md", mime, "") == .other);
}

test "plain-text Markdown can contain HTML examples" {
    for ([_][]const u8{ "\xef\xbb\xbf\n<!DOCTYPE html>", "   <HTML lang=en>" }) |source|
        try std.testing.expect(markdownDocument("/view.md", "text/plain", source) == .html);
    for ([_][]const u8{ "    <!DOCTYPE html>", "\t<html>", "```html\n<html>", "<details>Notes</details>", "<html-example>" }) |source|
        try std.testing.expect(markdownDocument("/view.md", "text/plain", source) == .markdown);
}
