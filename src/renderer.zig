const std = @import("std");
const builtin = @import("builtin");
const markdown = @import("markdown");
const math = @import("math_typesetter");
const diagrams = @import("diagram_rendering.zig");
const editor = @import("editor.zig");
const highlight = @import("highlight.zig");
const unicode_slug = @import("unicode_slug.zig");

const allocator = if (builtin.target.cpu.arch.isWasm())
    @import("wasm_allocator.zig").allocator
else
    std.heap.page_allocator;
const Renderer = markdown.Renderer(*const RenderContext);
const max_macro_declaration_bytes = 1024 * 1024;
const max_document_settings_bytes = 4096;

const MathBlockAlignment = enum {
    center,
    start,
};

const MathBackend = enum {
    mathml,
    html,
};

const DocumentSettings = struct {
    math_block_alignment: MathBlockAlignment = .center,
    math_backend: MathBackend = .mathml,
};

const CollectedDocumentSettings = struct {
    settings: DocumentSettings = .{},
    hide_fence: bool = false,
};

pub const MathMacroDefinition = math.MacroDefinition;

pub const RenderOptions = struct {
    escape_raw_html: bool = false,
    safe_urls: bool = false,
    /// Optional ordered heading records; source spans are half-open UTF-8 byte ranges.
    heading_metadata: ?*std.Io.Writer = null,
    /// Caller-owned definitions compiled once and reused for every math span
    /// in this render operation.
    math_macros: []const MathMacroDefinition = &.{},
};

const RenderContext = struct {
    diagram_count: *usize,
    allocator: std.mem.Allocator,
    headings: *const HeadingIndex,
    options: RenderOptions,
    math_session: ?*const math.MacroSession,
    hide_math_macro_declarations: bool,
    document_settings: DocumentSettings,
    hide_document_settings: bool,
};

// Native consumers only use the allocator-based API. Loading this namespace
// on Wasm registers the browser entry points and their shared editor state.
comptime {
    if (builtin.target.cpu.arch.isWasm()) _ = Browser;
}

const Browser = struct {
    var input: []u8 = &.{};
    var output: []u8 = &.{};
    var editor_state = editor.State.init(allocator);
    var last_error: ErrorCode = .none;

    const ErrorCode = enum(u32) {
        none = 0,
        out_of_memory = 1,
        parse = 2,
        render = 3,
        invalid_input = 4,
        invalid_pattern = 5,
        pattern_too_long = 6,
        pattern_too_complex = 7,
        too_many_matches = 8,
        document_too_large = 9,
        too_many_selections = 10,
    };

    /// Reserves a source buffer in WebAssembly memory. A later call invalidates
    /// the previous input pointer.
    export fn allocateSource(length: u32) u32 {
        releaseSource();
        last_error = .none;
        input = allocator.alloc(u8, length) catch {
            last_error = .out_of_memory;
            return 0;
        };
        return @intCast(@intFromPtr(input.ptr));
    }

    /// Parses the source buffer and returns the rendered HTML pointer. The output
    /// remains valid until the next render or releaseOutput call.
    export fn renderMarkdown(length: u32) u32 {
        releaseOutput();
        last_error = .none;
        if (length > input.len) {
            last_error = .invalid_input;
            return 0;
        }

        output = renderAllocWithMathSession(
            allocator,
            input[0..length],
            .{},
            null,
        ) catch |err| {
            last_error = switch (err) {
                error.OutOfMemory => .out_of_memory,
                error.ParseFailed => .parse,
                error.RenderFailed => .render,
            };
            return 0;
        };
        return @intCast(@intFromPtr(output.ptr));
    }

    /// Highlights a complete source file. The input buffer contains the language
    /// name followed immediately by the source bytes.
    export fn renderSource(language_length: u32, source_length: u32) u32 {
        releaseOutput();
        last_error = .none;

        const language_end: usize = language_length;
        const source_len: usize = source_length;
        if (language_end > input.len or source_len > input.len - language_end) {
            last_error = .invalid_input;
            return 0;
        }

        output = renderSourceAlloc(
            allocator,
            input[0..language_end],
            input[language_end..][0..source_len],
        ) catch |err| {
            last_error = switch (err) {
                error.OutOfMemory => .out_of_memory,
                error.ParseFailed => .parse,
                error.RenderFailed => .render,
            };
            return 0;
        };
        return @intCast(@intFromPtr(output.ptr));
    }

    /// Replaces the editor's UTF-8 source snapshot and maps the browser's UTF-16
    /// selection offsets onto scalar-safe byte boundaries.
    export fn editorSetSource(length: u32, anchor_utf16: u32, focus_utf16: u32) u32 {
        last_error = .none;
        if (length > input.len) {
            last_error = .invalid_input;
            return 0;
        }
        editor_state.setSourceUtf16(input[0..length], anchor_utf16, focus_utf16) catch |err| {
            last_error = switch (err) {
                error.OutOfMemory => .out_of_memory,
                error.InvalidUtf8 => .invalid_input,
            };
            return 0;
        };
        return 1;
    }

    /// Synchronizes a native textarea selection without copying the source again.
    export fn editorSetSelection(anchor_utf16: u32, focus_utf16: u32) void {
        editor_state.setSelectionUtf16(anchor_utf16, focus_utf16);
    }

    export fn editorOccurrenceCount() u32 {
        return @intCast(@max(1, editor_state.selections.len));
    }

    /// Snapshot returns directed UTF-16 ranges and copy returns plain text.
    export fn editorOccurrenceAction(action: u32, length: u32) u32 {
        releaseOutput();
        last_error = .none;
        if (length > input.len) {
            last_error = .invalid_input;
            return 0;
        }
        output = occurrenceOutput(action, input[0..length]) catch |err| {
            last_error = switch (err) {
                error.TooManySelections => .too_many_selections,
                error.DocumentTooLarge => .document_too_large,
                error.OutOfMemory, error.WriteFailed => .out_of_memory,
                else => .invalid_input,
            };
            return 0;
        };
        return @intCast(@intFromPtr(output.ptr));
    }

    fn occurrenceOutput(action: u32, data: []const u8) ![]u8 {
        const occurrences = editor.occurrences;
        if (action != 0 and action != 4) editor_state.endInputGroup();
        switch (action) {
            0 => return occurrences.snapshot(&editor_state, allocator),
            1, 2 => try occurrences.select(&editor_state, action == 2),
            3 => editor_state.clearSelections(),
            4 => return occurrences.clipboard(&editor_state, allocator),
            5...12 => try occurrences.edit(&editor_state, @fromBackingInt(@intCast(action - 5)), data),
            else => return error.InvalidAction,
        }
        return &.{};
    }

    /// Moves the cursor or extends a directed selection using a registered command ID.
    export fn editorMoveNamed(length: u32) u32 {
        if (length > input.len or length > 64) {
            last_error = .invalid_input;
            return 0;
        }
        const id = input[0..length];
        const extend = std.mem.startsWith(u8, id, "editor.selection.");
        if (extend or std.mem.startsWith(u8, id, "editor.cursor.")) {
            const names = std.StaticStringMap(editor.Command).initComptime(.{
                .{ "graphemePrevious", .left },            .{ "graphemeNext", .right },
                .{ "wordPrevious", .word_backward },       .{ "wordNext", .word_forward },
                .{ "lineStart", .line_start },             .{ "lineEnd", .line_end },
                .{ "documentStart", .document_start },     .{ "documentEnd", .document_end },
                .{ "headingPrevious", .heading_previous }, .{ "headingNext", .heading_next },
            });
            const prefix: []const u8 = if (extend) "editor.selection." else "editor.cursor.";
            const command = names.get(id[prefix.len..]) orelse {
                last_error = .invalid_input;
                return 0;
            };
            return moveEditorDirected(command, extend);
        }
        var name: [64]u8 = undefined;
        for (input[0..length], name[0..length]) |byte, *target| target.* = if (byte == '-') '_' else byte;
        const command = std.meta.stringToEnum(editor.Command, name[0..length]) orelse {
            last_error = .invalid_input;
            return 0;
        };
        return editorMove(@backingInt(command));
    }

    export fn editorMove(command_value: u32) u32 {
        last_error = .none;
        const command = std.enums.fromInt(editor.Command, command_value) orelse {
            last_error = .invalid_input;
            return 0;
        };
        return moveEditorDirected(command, false);
    }

    fn moveEditorDirected(command: editor.Command, extend: bool) u32 {
        last_error = .none;
        if (command == .heading_previous or command == .heading_next) {
            // Use the same parsed heading spans as the picker, including Setext
            // headings and container headings while excluding fenced source.
            var document = parseMarkdown(allocator, editor_state.source) catch {
                last_error = .parse;
                return 0;
            };
            defer document.deinit(allocator);
            const backward = command == .heading_previous;
            const cursor = editor_state.focus;
            var target: usize = if (backward) 0 else editor_state.source.len;
            for (0..document.nodeCount()) |i| {
                const view = document.nodeAt(i).?;
                if (view.tag != .heading) continue;
                if (backward and view.span.start < cursor) target = @max(target, view.span.start);
                if (!backward and view.span.start > cursor) target = @min(target, view.span.start);
            }
            editor_state.endInputGroup();
            editor_state.clearSelections();
            if (!extend) editor_state.anchor = target;
            editor_state.focus = target;
        } else editor_state.moveDirected(command, extend);
        return 1;
    }

    export fn editorSelectionStart() u32 {
        return @intCast(editor_state.selectionStartUtf16());
    }

    export fn editorSelectionEnd() u32 {
        return @intCast(editor_state.selectionEndUtf16());
    }

    /// Compiles a literal or regular-expression query and records every bounded,
    /// non-overlapping match in UTF-16 coordinates for the browser textarea.
    export fn editorSearch(length: u32, flags: u32) u32 {
        last_error = .none;
        if (length > input.len or flags & ~@as(u32, 0b111) != 0) {
            last_error = .invalid_input;
            return 0;
        }
        editor_state.search(input[0..length], .{
            .case_sensitive = flags & 0b001 != 0,
            .whole_word = flags & 0b010 != 0,
            .regex = flags & 0b100 != 0,
        }) catch |err| {
            last_error = switch (err) {
                error.OutOfMemory => .out_of_memory,
                error.InvalidPattern => .invalid_pattern,
                error.PatternTooLong => .pattern_too_long,
                error.PatternTooComplex => .pattern_too_complex,
            };
            return 0;
        };
        return 1;
    }

    /// Versioned batch: version/count/active/flags/selection, then UTF-16 start/end pairs.
    export fn editorSearchSnapshot() u32 {
        releaseOutput();
        last_error = .none;
        output = searchSnapshotAlloc(allocator) catch {
            last_error = .out_of_memory;
            return 0;
        };
        return @intCast(@intFromPtr(output.ptr));
    }
    fn searchSnapshotAlloc(gpa: std.mem.Allocator) ![]u8 {
        var writer: std.Io.Writer.Allocating = .init(gpa);
        errdefer writer.deinit();
        try writer.writer.writeInt(u32, 1, .little);
        try writer.writer.writeInt(u32, editorSearchMatchCount(), .little);
        try writer.writer.writeInt(u32, editorSearchActiveIndex(), .little);
        try writer.writer.writeInt(u32, editorSearchTruncated(), .little);
        try writer.writer.writeInt(u32, editorSelectionStart(), .little);
        try writer.writer.writeInt(u32, editorSelectionEnd(), .little);
        for (editor_state.search_matches) |match| {
            try writer.writer.writeInt(u32, @intCast(match.start_utf16), .little);
            try writer.writer.writeInt(u32, @intCast(match.end_utf16), .little);
        }
        return writer.toOwnedSlice();
    }

    export fn editorSearchMatchCount() u32 {
        return @intCast(editor_state.search_matches.len);
    }

    export fn editorSearchMatchStart(index: u32) u32 {
        if (index >= editor_state.search_matches.len) return std.math.maxInt(u32);
        return @intCast(editor_state.search_matches[index].start_utf16);
    }

    export fn editorSearchMatchEnd(index: u32) u32 {
        if (index >= editor_state.search_matches.len) return std.math.maxInt(u32);
        return @intCast(editor_state.search_matches[index].end_utf16);
    }

    export fn editorSearchActiveIndex() u32 {
        return if (editor_state.search_active) |index|
            @intCast(index)
        else
            std.math.maxInt(u32);
    }

    export fn editorSearchTruncated() u32 {
        return @intFromBool(editor_state.search_truncated);
    }

    export fn editorSearchMove(backward: u32) u32 {
        if (backward > 1) {
            last_error = .invalid_input;
            return 0;
        }
        return @intFromBool(editor_state.moveSearch(backward == 1));
    }

    export fn editorClearSearch() void {
        editor_state.clearSearch();
    }

    /// Replaces the active search match, or every stored match, expanding numbered
    /// capture references for regex searches in the shared input buffer.
    export fn editorSubstitute(length: u32, replace_all: u32) u32 {
        last_error = .none;
        if (length > input.len or replace_all > 1) {
            last_error = .invalid_input;
            return 0;
        }
        const replaced = editor_state.substitute(input[0..length], replace_all == 1) catch |err| {
            last_error = switch (err) {
                error.OutOfMemory => .out_of_memory,
                error.InvalidUtf8 => .invalid_input,
                error.TooManyMatches => .too_many_matches,
                error.DocumentTooLarge => .document_too_large,
            };
            return 0;
        };
        return @intCast(replaced);
    }

    export fn editorSourcePointer() u32 {
        if (editor_state.source.len == 0) return 0;
        return @intCast(@intFromPtr(editor_state.source.ptr));
    }

    export fn editorSourceLength() u32 {
        return @intCast(editor_state.source.len);
    }

    export fn editorLineForOffset(offset_utf16: u32) u32 {
        return @intCast(editor_state.index.lineForUtf16(offset_utf16));
    }

    /// UTF-16 offset of a one-based logical line, or maxInt(u32) if it is absent.
    export fn editorLineStart(line: u32) u32 {
        const lines = editor_state.index.lines;
        if (line == 0 or line > lines.len) return std.math.maxInt(u32);
        return @intCast(lines[line - 1].utf16);
    }

    /// Ordered Markdown headings for the current, newline-normalized editor source.
    export fn editorHeadings() u32 {
        releaseOutput();
        last_error = .none;
        output = editorHeadingsAlloc(allocator, &editor_state) catch |err| {
            last_error = switch (err) {
                error.OutOfMemory => .out_of_memory,
                error.ParseFailed => .parse,
                else => .render,
            };
            return 0;
        };
        return @intCast(@intFromPtr(output.ptr));
    }

    fn editorHeadingsAlloc(gpa: std.mem.Allocator, state: *const editor.State) ![]u8 {
        var document = try parseMarkdown(gpa, state.source);
        defer document.deinit(gpa);
        var headings = try HeadingIndex.init(gpa, document);
        defer headings.deinit();
        var metadata: std.Io.Writer.Allocating = .init(gpa);
        errdefer metadata.deinit();
        try writeHeadingMetadata(document, headings, &metadata.writer, state);
        return metadata.toOwnedSlice();
    }

    export fn editorInput(kind: u32, start: u32, end: u32, anchor: u32, focus: u32, total: u32, length: u32) u32 {
        return editorTimedInput(kind, start, end, anchor, focus, total, length, std.math.nan(f64));
    }

    export fn editorTimedInput(kind: u32, start: u32, end: u32, anchor: u32, focus: u32, total: u32, length: u32, time_ms: f64) u32 {
        last_error = .none;
        if (length > input.len) {
            last_error = .invalid_input;
            return 0;
        }
        return @intFromBool(editor_state.applyTimedInput(kind, start, end, anchor, focus, total, input[0..length], time_ms) catch |err| {
            last_error = if (err == error.OutOfMemory) .out_of_memory else .invalid_input;
            return 0;
        });
    }

    export fn editorTextCommand(length: u32) u32 {
        last_error = .none;
        if (length > input.len) {
            last_error = .invalid_input;
            return 0;
        }
        return @intFromBool(editor_state.textCommand(input[0..length]) catch {
            last_error = .out_of_memory;
            return 0;
        });
    }

    export fn editorRender(kind: u32) u32 {
        last_error = .none;
        releaseOutput();
        output = switch (kind) {
            1 => renderAlloc(allocator, editor_state.source) catch {
                last_error = .render;
                return 0;
            },
            2, 3 => renderEditorSourceAlloc(allocator, if (kind == 3) "html" else "markdown") catch {
                last_error = .render;
                return 0;
            },
            else => {
                last_error = .invalid_input;
                return 0;
            },
        };
        return @intCast(@intFromPtr(output.ptr));
    }

    fn renderEditorSourceAlloc(gpa: std.mem.Allocator, language: []const u8) ![]u8 {
        const html = highlight.renderAlloc(gpa, language, editor_state.source) orelse return error.OutOfMemory;
        defer gpa.free(html);
        var writer: std.Io.Writer.Allocating = .init(gpa);
        errdefer writer.deinit();
        try writer.writer.print("<pre data-language=\"{s}\"><code class=\"language-{s}\">", .{ language, language });
        try highlight.writeSearch(html, editor_state.source, editor_state.search_matches, editor_state.search_active, &writer.writer);
        try writer.writer.writeAll("</code></pre>\n");
        return writer.toOwnedSlice();
    }

    /// Document commands: 1 load, 2 mark saved, 3 undo, 4 redo, 5 flags,
    /// 6 line count, 7 selection direction (backward=1), 8 line-number text, 9 file bytes, 10 end a native input group.
    /// Load/mark-saved use the shared input buffer; all others require length=0.
    export fn editorDocumentAction(command: u32, length: u32) u32 {
        last_error = .none;
        if (length > input.len or (command > 2 and length != 0)) {
            last_error = .invalid_input;
            return 0;
        }
        switch (command) {
            1 => {
                editor_state.load(input[0..length]) catch {
                    last_error = .out_of_memory;
                    return 0;
                };
                return 1;
            },
            2 => {
                editor_state.markSavedBytes(input[0..length]) catch {
                    last_error = .out_of_memory;
                    return 0;
                };
                return 1;
            },
            3, 4 => return @intFromBool(editor_state.restoreHistory(command == 4) catch {
                last_error = .out_of_memory;
                return 0;
            }),
            5 => return @as(u32, @intFromBool(editor_state.isDirty())) |
                (@as(u32, @intFromBool(editor_state.history.undo_items.items.len > 0)) << 1) |
                (@as(u32, @intFromBool(editor_state.history.redo_items.items.len > 0)) << 2),
            10 => {
                editor_state.endInputGroup();
                return 1;
            },
            6 => return @intCast(editor_state.line_count),
            7 => return @intFromBool(editor_state.anchor > editor_state.focus),
            8 => {
                releaseOutput();
                var writer: std.Io.Writer.Allocating = .init(allocator);
                defer writer.deinit();
                for (0..editor_state.line_count) |line| {
                    writer.writer.print("{s}{d}", .{ if (line == 0) "" else "\n", line + 1 }) catch {
                        last_error = .out_of_memory;
                        return 0;
                    };
                }
                output = writer.toOwnedSlice() catch {
                    last_error = .out_of_memory;
                    return 0;
                };
                return @intCast(@intFromPtr(output.ptr));
            },
            9 => {
                releaseOutput();
                output = editor_state.fileSourceAlloc(allocator) catch {
                    last_error = .out_of_memory;
                    return 0;
                };
                return @intCast(@intFromPtr(output.ptr));
            },
            else => {
                last_error = .invalid_input;
                return 0;
            },
        }
    }

    export fn releaseEditor() void {
        editor_state.deinit();
    }

    export fn renderedLength() u32 {
        return @intCast(output.len);
    }

    export fn errorCode() u32 {
        return @backingInt(last_error);
    }

    export fn releaseSource() void {
        if (input.len != 0) allocator.free(input);
        input = &.{};
    }

    export fn releaseOutput() void {
        if (output.len != 0) allocator.free(output);
        output = &.{};
    }

    /// Combined HTML and metadata share one render and one output lifetime.
    export fn renderMarkdownDocument(length: u32) u32 {
        releaseOutput();
        last_error = .none;
        if (length > input.len) {
            last_error = .invalid_input;
            return 0;
        }
        output = renderDocumentAlloc(allocator, input[0..length]) catch {
            last_error = .render;
            return 0;
        };
        return @intCast(@intFromPtr(output.ptr));
    }

    /// Semantic HTML for the browser's inert HTML parser. Keep code, TeX and
    /// Mermaid source available without running highlighting, layout or typesetting.
    export fn renderTextExportHtml(length: u32) u32 {
        releaseOutput();
        last_error = .none;
        if (length > input.len) {
            last_error = .invalid_input;
            return 0;
        }
        var document = parseMarkdown(allocator, input[0..length]) catch |err| {
            last_error = if (err == error.OutOfMemory) .out_of_memory else .parse;
            return 0;
        };
        defer document.deinit(allocator);
        var buffer: std.Io.Writer.Allocating = .init(allocator);
        defer buffer.deinit();
        var headings = HeadingIndex.init(allocator, document) catch {
            last_error = .out_of_memory;
            return 0;
        };
        defer headings.deinit();
        const renderer: TextExportRenderer = .{ .context = .{ .hide_fence = collectDocumentSettings(document).hide_fence, .headings = &headings }, .renderFn = renderTextExportNode };
        renderer.render(document, &buffer.writer) catch {
            last_error = .render;
            return 0;
        };
        output = buffer.toOwnedSlice() catch {
            last_error = .out_of_memory;
            return 0;
        };
        return @intCast(@intFromPtr(output.ptr));
    }
};

pub const RenderError = error{ OutOfMemory, ParseFailed, RenderFailed };

pub fn renderAlloc(gpa: std.mem.Allocator, source: []const u8) RenderError![]u8 {
    return renderAllocOptions(gpa, source, .{});
}

pub fn renderSourceAlloc(
    gpa: std.mem.Allocator,
    language: []const u8,
    source: []const u8,
) RenderError![]u8 {
    var writer: std.Io.Writer.Allocating = .init(gpa);
    errdefer writer.deinit();

    writer.writer.print(
        "<pre data-language=\"{f}\"><code class=\"language-{f}\">",
        .{ markdown.fmtHtml(language), markdown.fmtHtml(language) },
    ) catch return error.RenderFailed;
    if (highlight.renderAlloc(gpa, language, source)) |html| {
        defer gpa.free(html);
        writer.writer.writeAll(html) catch return error.RenderFailed;
    } else {
        writer.writer.print("{f}", .{markdown.fmtHtml(source)}) catch
            return error.RenderFailed;
    }
    writer.writer.writeAll("</code></pre>\n") catch return error.RenderFailed;
    return writer.toOwnedSlice() catch return error.OutOfMemory;
}

pub fn renderAllocOptions(
    gpa: std.mem.Allocator,
    source: []const u8,
    options: RenderOptions,
) RenderError![]u8 {
    var math_session = if (options.math_macros.len == 0)
        null
    else
        math.MacroSession.init(gpa, options.math_macros, .{}) catch |err| switch (err) {
            error.OutOfMemory => return error.OutOfMemory,
            else => return error.RenderFailed,
        };
    defer if (math_session) |*session| session.deinit();

    return renderAllocWithMathSession(
        gpa,
        source,
        options,
        if (math_session) |*session| session else null,
    );
}

fn parseMarkdown(gpa: std.mem.Allocator, source: []const u8) RenderError!markdown.Document {
    var parser = markdown.Parser.init(gpa) catch return error.OutOfMemory;
    defer parser.deinit();
    parser.feedWithOptions(source, .{ .frontmatter = true, .alerts = true }) catch return error.ParseFailed;
    return parser.endInput() catch error.ParseFailed;
}

fn renderAllocWithMathSession(
    gpa: std.mem.Allocator,
    source: []const u8,
    options: RenderOptions,
    math_session: ?*const math.MacroSession,
) RenderError![]u8 {
    var document = try parseMarkdown(gpa, source);
    defer document.deinit(gpa);

    const collected_settings = collectDocumentSettings(document);

    var declaration_collection_failed = false;
    const declaration_source: ?[]u8 = collectMathMacroDeclarationsAlloc(
        gpa,
        document,
    ) catch |err| switch (err) {
        error.OutOfMemory => return error.OutOfMemory,
        error.TooLarge => failed: {
            declaration_collection_failed = true;
            break :failed null;
        },
    };
    defer if (declaration_source) |bytes| gpa.free(bytes);

    var declaration_limits: math.Limits = .{};
    declaration_limits.max_source_bytes = @intCast(max_macro_declaration_bytes);
    var declaration_result: ?math.MacroDeclarationResult = if (declaration_source) |bytes|
        math.parseMacroDeclarationsAlloc(gpa, bytes, declaration_limits) catch
            return error.OutOfMemory
    else
        null;
    defer if (declaration_result) |*result| result.deinit();

    const parsed_definitions: ?[]const MathMacroDefinition = if (declaration_result) |result|
        switch (result) {
            .declarations => |declarations| declarations.definitions,
            .diagnostic => null,
        }
    else
        null;

    var local_math_session: ?math.MacroSession = if (parsed_definitions) |definitions|
        if (definitions.len == 0)
            null
        else
            math.MacroSession.init(gpa, definitions, .{}) catch |err| switch (err) {
                error.OutOfMemory => return error.OutOfMemory,
                else => null,
            }
    else
        null;
    defer if (local_math_session) |*session| session.deinit();

    const declarations_valid = declaration_source != null and parsed_definitions != null and
        (parsed_definitions.?.len == 0 or local_math_session != null);
    const effective_math_session = if (declaration_source == null and
        !declaration_collection_failed)
        math_session
    else if (declarations_valid)
        if (local_math_session) |*session| session else null
    else
        null;

    var headings = HeadingIndex.init(gpa, document) catch return error.OutOfMemory;
    defer headings.deinit();

    var diagram_count: usize = 0;
    const context: RenderContext = .{
        .diagram_count = &diagram_count,
        .allocator = gpa,
        .headings = &headings,
        .options = options,
        .math_session = effective_math_session,
        .hide_math_macro_declarations = declarations_valid,
        .document_settings = collected_settings.settings,
        .hide_document_settings = collected_settings.hide_fence,
    };

    var writer: std.Io.Writer.Allocating = .init(gpa);
    errdefer writer.deinit();
    const renderer: Renderer = .{ .context = &context, .renderFn = renderNode };
    renderer.render(document, &writer.writer) catch return error.RenderFailed;
    if (options.heading_metadata) |metadata| {
        writeHeadingMetadata(document, headings, metadata, null) catch return error.RenderFailed;
    }
    return writer.toOwnedSlice() catch return error.OutOfMemory;
}

fn writeHeadingMetadata(document: markdown.Document, headings: HeadingIndex, out: *std.Io.Writer, editor_document: ?*const editor.State) !void {
    try out.writeByte('[');
    var first = true;
    for (0..document.nodeCount()) |ordinal| {
        const view = document.nodeAt(ordinal).?;
        if (view.tag != .heading) continue;
        const heading = headings.get(view.index).?;
        if (!first) try out.writeByte(',');
        first = false;
        try std.json.Stringify.value(.{
            .id = heading.slug,
            .label = heading.text,
            .level = view.data.heading.level,
            .start = view.span.start,
            .end = view.span.end,
            .offset = if (editor_document) |state| state.index.utf16ForByte(state.source, view.span.start) else null,
        }, .{ .emit_null_optional_fields = false }, out);
    }
    try out.writeByte(']');
}

fn renderDocumentAlloc(gpa: std.mem.Allocator, source: []const u8) ![]u8 {
    var metadata: std.Io.Writer.Allocating = .init(gpa);
    defer metadata.deinit();
    const html = try renderAllocOptions(gpa, source, .{ .heading_metadata = &metadata.writer });
    defer gpa.free(html);
    var result: std.Io.Writer.Allocating = .init(gpa);
    errdefer result.deinit();
    // ABI v1: three little-endian u32 values, then UTF-8 HTML and JSON metadata.
    try result.writer.writeInt(u32, 1, .little);
    try result.writer.writeInt(u32, @intCast(html.len), .little);
    try result.writer.writeInt(u32, @intCast(metadata.written().len), .little);
    try result.writer.writeAll(html);
    try result.writer.writeAll(metadata.written());
    return result.toOwnedSlice();
}

const TextExportRenderer = markdown.Renderer(struct { hide_fence: bool, headings: *const HeadingIndex });
fn renderTextExportNode(renderer: TextExportRenderer, document: markdown.Document, node: markdown.Document.Node.Index, out: *std.Io.Writer) std.Io.Writer.Error!void {
    const view = document.nodeAt(@backingInt(node)).?;
    if (renderer.context.headings.get(node)) |heading| {
        const level = view.data.heading.level;
        try out.print("<h{d} id=\"{f}\">", .{ level, markdown.fmtHtml(heading.slug) });
        for (document.children(node)) |child| try renderer.renderFn(renderer, document, child, out);
        try out.print("</h{d}>\n", .{level});
        return;
    }
    if (view.tag == .math_inline) {
        try out.print("<code>{f}</code>", .{markdown.fmtHtml(document.string(view.data.text.content))});
        return;
    }
    if (renderer.context.hide_fence and view.tag == .code_block and std.mem.eql(u8, document.string(view.data.code_block.tag), "markdown-viewer")) return;
    try renderer.renderDefault(document, node, out);
}

fn collectDocumentSettings(document: markdown.Document) CollectedDocumentSettings {
    var content: ?[]const u8 = null;
    for (0..document.nodeCount()) |ordinal| {
        const view = document.nodeAt(ordinal).?;
        if (view.tag != .code_block or !std.mem.eql(
            u8,
            document.string(view.data.code_block.tag),
            "markdown-viewer",
        )) continue;
        if (content != null) return .{};
        content = document.string(view.data.code_block.content);
    }

    const source = content orelse return .{};
    if (source.len > max_document_settings_bytes) return .{};
    const settings = parseDocumentSettings(source) orelse return .{};
    return .{ .settings = settings, .hide_fence = true };
}

fn parseDocumentSettings(source: []const u8) ?DocumentSettings {
    var settings: DocumentSettings = .{};
    var saw_alignment = false;
    var saw_backend = false;
    var lines = std.mem.splitScalar(u8, source, '\n');
    while (lines.next()) |raw_line| {
        const line = std.mem.trim(u8, raw_line, " \t\r");
        if (line.len == 0) continue;
        const separator = std.mem.indexOfScalar(u8, line, '=') orelse return null;
        if (std.mem.indexOfScalarPos(u8, line, separator + 1, '=') != null) return null;
        const key = std.mem.trim(u8, line[0..separator], " \t");
        const value = std.mem.trim(u8, line[separator + 1 ..], " \t");
        if (std.mem.eql(u8, key, "math-block-alignment")) {
            if (saw_alignment) return null;
            settings.math_block_alignment = if (std.mem.eql(u8, value, "center"))
                .center
            else if (std.mem.eql(u8, value, "start"))
                .start
            else
                return null;
            saw_alignment = true;
        } else if (std.mem.eql(u8, key, "math-backend")) {
            if (saw_backend) return null;
            settings.math_backend = if (std.mem.eql(u8, value, "mathml"))
                .mathml
            else if (std.mem.eql(u8, value, "html"))
                .html
            else
                return null;
            saw_backend = true;
        } else return null;
    }
    return if (saw_alignment or saw_backend) settings else null;
}

const CollectMacroDeclarationsError = error{ OutOfMemory, TooLarge };

fn collectMathMacroDeclarationsAlloc(
    gpa: std.mem.Allocator,
    document: markdown.Document,
) CollectMacroDeclarationsError!?[]u8 {
    var writer: std.Io.Writer.Allocating = .init(gpa);
    errdefer writer.deinit();
    var found = false;

    for (0..document.nodeCount()) |ordinal| {
        const view = document.nodeAt(ordinal).?;
        if (view.tag != .code_block) continue;
        if (!std.mem.eql(
            u8,
            document.string(view.data.code_block.tag),
            "math-macros",
        )) continue;

        const content = document.string(view.data.code_block.content);
        const separator_bytes: usize = if (found) 1 else 0;
        if (content.len > max_macro_declaration_bytes -| writer.written().len or
            separator_bytes > max_macro_declaration_bytes -| writer.written().len -| content.len)
        {
            return error.TooLarge;
        }
        if (found) writer.writer.writeByte('\n') catch return error.OutOfMemory;
        writer.writer.writeAll(content) catch return error.OutOfMemory;
        found = true;
    }
    if (!found) {
        writer.deinit();
        return null;
    }
    return writer.toOwnedSlice() catch return error.OutOfMemory;
}

const Heading = struct {
    text: []u8,
    slug: []u8,
};

const HeadingIndex = struct {
    allocator: std.mem.Allocator,
    items: std.AutoHashMap(markdown.Document.Node.Index, Heading),

    fn init(gpa: std.mem.Allocator, document: markdown.Document) error{OutOfMemory}!HeadingIndex {
        var result: HeadingIndex = .{
            .allocator = gpa,
            .items = .init(gpa),
        };
        errdefer result.deinit();

        var counts = std.StringHashMap(u32).init(gpa);
        defer counts.deinit();

        for (0..document.nodeCount()) |ordinal| {
            const view = document.nodeAt(ordinal).?;
            if (view.tag != .heading) continue;
            const heading = try buildHeading(
                gpa,
                document,
                view.index,
                &counts,
            );
            errdefer {
                gpa.free(heading.text);
                gpa.free(heading.slug);
            }
            try result.items.put(view.index, heading);
        }
        return result;
    }

    fn deinit(index: *HeadingIndex) void {
        var values = index.items.valueIterator();
        while (values.next()) |heading| {
            index.allocator.free(heading.text);
            index.allocator.free(heading.slug);
        }
        index.items.deinit();
        index.* = undefined;
    }

    fn get(index: HeadingIndex, node: markdown.Document.Node.Index) ?Heading {
        return index.items.get(node);
    }
};

fn buildHeading(
    gpa: std.mem.Allocator,
    document: markdown.Document,
    node: markdown.Document.Node.Index,
    counts: *std.StringHashMap(u32),
) error{OutOfMemory}!Heading {
    const text = try headingTextAlloc(gpa, document, node);
    errdefer gpa.free(text);

    const base = try slugAlloc(gpa, text);
    var base_owned = true;
    errdefer if (base_owned) gpa.free(base);

    if (counts.getPtr(base)) |count| {
        count.* += 1;
        const unique = try std.fmt.allocPrint(gpa, "{s}-{d}", .{ base, count.* });
        gpa.free(base);
        base_owned = false;
        return .{ .text = text, .slug = unique };
    }

    try counts.put(base, 1);
    return .{ .text = text, .slug = base };
}

fn headingTextAlloc(
    gpa: std.mem.Allocator,
    document: markdown.Document,
    heading: markdown.Document.Node.Index,
) error{OutOfMemory}![]u8 {
    var writer: std.Io.Writer.Allocating = .init(gpa);
    errdefer writer.deinit();
    for (document.children(heading)) |child| {
        writeHeadingText(document, child, &writer.writer) catch return error.OutOfMemory;
    }
    return writer.toOwnedSlice();
}

fn writeHeadingText(
    document: markdown.Document,
    node: markdown.Document.Node.Index,
    writer: *std.Io.Writer,
) std.Io.Writer.Error!void {
    const view = document.nodeAt(@backingInt(node)).?;
    switch (view.tag) {
        .link, .strong, .emphasis, .strikethrough => {
            for (document.children(node)) |child| {
                try writeHeadingText(document, child, writer);
            }
        },
        .image, .html_inline => {},
        .code_span, .math_inline, .text => try writer.writeAll(document.string(view.data.text.content)),
        .footnote_reference => try writer.print(
            "{d}",
            .{footnoteOrdinal(document, document.string(view.data.text.content))},
        ),
        .line_break, .soft_break => try writer.writeByte('\n'),
        else => {},
    }
}

fn footnoteOrdinal(document: markdown.Document, label: []const u8) usize {
    var ordinal: usize = 0;
    for (0..document.nodeCount()) |node_ordinal| {
        const view = document.nodeAt(node_ordinal).?;
        if (view.tag != .footnote_definition) continue;
        ordinal += 1;
        if (std.ascii.eqlIgnoreCase(
            document.string(view.data.footnote_definition.label),
            label,
        )) return ordinal;
    }
    return 0;
}

fn slugAlloc(
    gpa: std.mem.Allocator,
    text: []const u8,
) error{OutOfMemory}![]u8 {
    var writer: std.Io.Writer.Allocating = .init(gpa);
    errdefer writer.deinit();
    var wrote_content = false;
    var pending_separator = false;
    var iterator = std.unicode.Utf8View.initUnchecked(text).iterator();

    while (iterator.nextCodepoint()) |codepoint| {
        appendSlugCodepoint(
            &writer.writer,
            codepoint,
            &wrote_content,
            &pending_separator,
        ) catch return error.OutOfMemory;
    }

    if (!wrote_content) writer.writer.writeAll("section") catch return error.OutOfMemory;
    return writer.toOwnedSlice();
}

fn appendSlugCodepoint(
    writer: *std.Io.Writer,
    codepoint: u21,
    wrote_content: *bool,
    pending_separator: *bool,
) std.Io.Writer.Error!void {
    if (codepoint == '-' or unicode_slug.isWhitespace(codepoint)) {
        if (wrote_content.*) pending_separator.* = true;
        return;
    }

    const folded = unicode_slug.fold(codepoint);
    if (!unicode_slug.isLetter(folded) and !unicode_slug.isNumber(folded)) return;

    if (pending_separator.*) {
        try writer.writeByte('-');
        pending_separator.* = false;
    }
    var encoded: [4]u8 = undefined;
    const length = std.unicode.utf8Encode(folded, &encoded) catch unreachable;
    try writer.writeAll(encoded[0..length]);
    wrote_content.* = true;
}

fn renderNode(
    renderer: Renderer,
    document: markdown.Document,
    node: markdown.Document.Node.Index,
    writer: *std.Io.Writer,
) std.Io.Writer.Error!void {
    const view = document.nodeAt(@backingInt(node)).?;
    switch (view.tag) {
        .alert => {
            const kind = view.data.alert.kind;
            const modifier = switch (kind) {
                .NOTE => "note",
                .TIP => "tip",
                .IMPORTANT => "important",
                .WARNING => "warning",
                .CAUTION => "caution",
            };
            try writer.print("<blockquote class=\"zig-md-alert zig-md-alert-{s}\"><p class=\"zig-md-alert-title\">{s}</p>\n", .{ modifier, kind.label() });
            for (document.children(node)) |child| {
                try renderer.renderFn(renderer, document, child, writer);
            }
            try writer.writeAll("</blockquote>\n");
        },
        .frontmatter => {
            try writer.print("<details class=\"zig-md-frontmatter\"><summary>Document metadata</summary><pre>\n{f}</pre></details>\n", .{
                markdown.fmtHtml(document.string(view.data.frontmatter.content)),
            });
        },
        .heading => {
            const heading = renderer.context.headings.get(node).?;
            const level = view.data.heading.level;
            try writer.print(
                "<h{d} id=\"{f}\"><a class=\"zig-md-heading-anchor\" href=\"#",
                .{ level, markdown.fmtHtml(heading.slug) },
            );
            try writeUriFragment(writer, heading.slug);
            try writer.print(
                "\" aria-label=\"Link to {f}\">#</a>",
                .{markdown.fmtHtml(heading.text)},
            );
            for (document.children(node)) |child| {
                try renderer.renderFn(renderer, document, child, writer);
            }
            try writer.print("</h{d}>\n", .{level});
        },
        .list_item => {
            const item = view.data.list_item;
            if (item.task == .none) {
                try writer.writeAll("<li>");
            } else {
                try writer.writeAll("<li class=\"zig-md-task-item\">");
            }
            switch (item.task) {
                .none => {},
                .unchecked => try writer.writeAll("<input type=\"checkbox\" disabled=\"\" /> "),
                .checked => try writer.writeAll("<input type=\"checkbox\" checked=\"\" disabled=\"\" /> "),
            }
            for (document.children(node)) |child| {
                const child_view = document.nodeAt(@backingInt(child)).?;
                if (item.tight and child_view.tag == .paragraph) {
                    for (document.children(child)) |paragraph_child| {
                        try renderer.renderFn(renderer, document, paragraph_child, writer);
                    }
                } else {
                    try renderer.renderFn(renderer, document, child, writer);
                }
            }
            try writer.writeAll("</li>\n");
        },
        .code_block => {
            const language = document.string(view.data.code_block.tag);
            const content = document.string(view.data.code_block.content);
            if (renderer.context.hide_math_macro_declarations and
                std.mem.eql(u8, language, "math-macros")) return;
            if (renderer.context.hide_document_settings and
                std.mem.eql(u8, language, "markdown-viewer")) return;
            if (std.mem.eql(u8, language, "mermaid")) {
                if (renderMermaidDiagram(renderer.context, content, writer)) {
                    return;
                } else |err| {
                    if (err == error.WriteFailed) return error.WriteFailed;
                }
            }
            if (language.len == 0) {
                try writer.writeAll("<pre><code>");
            } else {
                try writer.print(
                    "<pre data-language=\"{f}\"><code class=\"language-{f}\">",
                    .{ markdown.fmtHtml(language), markdown.fmtHtml(language) },
                );
            }
            if (highlight.renderAlloc(renderer.context.allocator, language, content)) |html| {
                defer renderer.context.allocator.free(html);
                try writer.writeAll(html);
            } else {
                try writer.print("{f}", .{markdown.fmtHtml(content)});
            }
            try writer.writeAll("</code></pre>\n");
        },
        .math_inline => try renderMath(
            renderer.context,
            document.string(view.data.text.content),
            .inline_math,
            writer,
        ),
        .math_block => {
            try writer.print(
                "<div class=\"zig-math-display zig-math-display-{t}\">",
                .{renderer.context.document_settings.math_block_alignment},
            );
            try renderMath(
                renderer.context,
                document.string(view.data.text.content),
                .display_math,
                writer,
            );
            try writer.writeAll("</div>\n");
        },
        .html_block, .html_inline => {
            if (!renderer.context.options.escape_raw_html) {
                try renderer.renderDefault(document, node, writer);
                return;
            }
            try writer.print("{f}", .{markdown.fmtHtml(document.string(view.data.text.content))});
            if (view.tag == .html_block) try writer.writeByte('\n');
        },
        .link => {
            if (!renderer.context.options.safe_urls or
                isSafeUrl(document.string(view.data.link.target), true))
            {
                try renderer.renderDefault(document, node, writer);
                return;
            }
            for (document.children(node)) |child| {
                try renderer.renderFn(renderer, document, child, writer);
            }
        },
        .image => {
            if (!renderer.context.options.safe_urls or
                isSafeUrl(document.string(view.data.link.target), false))
            {
                try renderer.renderDefault(document, node, writer);
                return;
            }
            for (document.children(node)) |child| {
                try renderer.renderFn(renderer, document, child, writer);
            }
        },
        else => try renderer.renderDefault(document, node, writer),
    }
}

fn renderMermaidDiagram(
    context: *const RenderContext,
    source: []const u8,
    writer: *std.Io.Writer,
) !void {
    const ordinal = std.math.add(usize, context.diagram_count.*, 1) catch return error.RenderFailed;
    const svg_out = try diagrams.render(.{ .allocator = context.allocator, .source = source, .ordinal = ordinal });
    defer context.allocator.free(svg_out);

    try writer.writeAll("<div class=\"zig-diagram-container\">\n");
    try writer.writeAll(svg_out);
    try writer.writeAll("</div>\n");
    context.diagram_count.* = ordinal;
}

fn renderMath(
    context: *const RenderContext,
    source: []const u8,
    display_mode: math.DisplayMode,
    writer: *std.Io.Writer,
) std.Io.Writer.Error!void {
    return switch (context.document_settings.math_backend) {
        .mathml => renderMathMl(context, source, display_mode, writer),
        .html => renderMathHtml(context, source, display_mode, writer),
    };
}

fn renderMathMl(
    context: *const RenderContext,
    source: []const u8,
    display_mode: math.DisplayMode,
    writer: *std.Io.Writer,
) std.Io.Writer.Error!void {
    var result = if (context.math_session) |session|
        session.renderMathMlAlloc(context.allocator, source, .{
            .display_mode = display_mode,
            .profile = .ams,
        }) catch return renderMathFallback(source, display_mode, writer)
    else
        math.renderMathMlAlloc(context.allocator, source, .{
            .display_mode = display_mode,
            .profile = .ams,
        }) catch return renderMathFallback(source, display_mode, writer);
    defer result.deinit(context.allocator);

    switch (result) {
        .output => |output_html| try writer.writeAll(output_html),
        .diagnostic => try renderMathFallback(source, display_mode, writer),
    }
}

fn renderMathHtml(
    context: *const RenderContext,
    source: []const u8,
    display_mode: math.DisplayMode,
    writer: *std.Io.Writer,
) std.Io.Writer.Error!void {
    var result = if (context.math_session) |session|
        session.renderHtmlAlloc(
            context.allocator,
            source,
            .{ .display_mode = display_mode, .profile = .ams },
            math.layout.metrics.stix_two_math,
            .{},
        ) catch return renderMathFallback(source, display_mode, writer)
    else
        math.renderHtmlAlloc(
            context.allocator,
            source,
            .{ .display_mode = display_mode, .profile = .ams },
            math.layout.metrics.stix_two_math,
            .{},
        ) catch return renderMathFallback(source, display_mode, writer);
    defer result.deinit(context.allocator);

    switch (result) {
        .output => |output_html| try writer.writeAll(output_html),
        .diagnostic, .layout_failure => try renderMathFallback(source, display_mode, writer),
    }
}

fn renderMathFallback(
    source: []const u8,
    display_mode: math.DisplayMode,
    writer: *std.Io.Writer,
) std.Io.Writer.Error!void {
    switch (display_mode) {
        .inline_math => try writer.print("${f}$", .{markdown.fmtHtml(source)}),
        .display_math => try writer.print(
            "<pre><code class=\"language-math\">{f}</code></pre>",
            .{markdown.fmtHtml(source)},
        ),
    }
}

fn isSafeUrl(raw: []const u8, is_link: bool) bool {
    const url = std.mem.trim(u8, raw, " \t\r\n");
    if (url.len == 0 or url[0] == '#' or std.mem.startsWith(u8, url, "//")) return true;

    const boundary = std.mem.indexOfAny(u8, url, "/?#") orelse url.len;
    const colon = std.mem.indexOfScalar(u8, url, ':') orelse {
        const prefix = url[0..boundary];
        if (std.mem.indexOf(u8, prefix, "&#") != null or
            indexOfIgnoreCase(prefix, "&colon;") != null) return false;
        return true;
    };
    if (boundary < colon) return true;
    const scheme = url[0..colon];

    if (std.ascii.eqlIgnoreCase(scheme, "http") or
        std.ascii.eqlIgnoreCase(scheme, "https") or
        std.ascii.eqlIgnoreCase(scheme, "file")) return true;
    if (is_link and (std.ascii.eqlIgnoreCase(scheme, "mailto") or
        std.ascii.eqlIgnoreCase(scheme, "tel"))) return true;
    if (!is_link and std.ascii.eqlIgnoreCase(scheme, "data")) {
        return startsWithIgnoreCase(url[colon + 1 ..], "image/png;") or
            startsWithIgnoreCase(url[colon + 1 ..], "image/gif;") or
            startsWithIgnoreCase(url[colon + 1 ..], "image/jpeg;") or
            startsWithIgnoreCase(url[colon + 1 ..], "image/jpg;") or
            startsWithIgnoreCase(url[colon + 1 ..], "image/webp;");
    }
    return false;
}

fn startsWithIgnoreCase(value: []const u8, prefix: []const u8) bool {
    return value.len >= prefix.len and std.ascii.eqlIgnoreCase(value[0..prefix.len], prefix);
}

fn indexOfIgnoreCase(value: []const u8, needle: []const u8) ?usize {
    if (needle.len == 0) return 0;
    if (value.len < needle.len) return null;
    for (0..value.len - needle.len + 1) |start| {
        if (std.ascii.eqlIgnoreCase(value[start .. start + needle.len], needle)) return start;
    }
    return null;
}

fn writeUriFragment(writer: *std.Io.Writer, fragment: []const u8) std.Io.Writer.Error!void {
    const hex = "0123456789ABCDEF";
    for (fragment) |byte| {
        if (std.ascii.isAlphanumeric(byte) or byte == '-' or byte == '_' or byte == '.' or
            byte == '!' or byte == '~' or byte == '*' or byte == '\'' or
            byte == '(' or byte == ')')
        {
            try writer.writeByte(byte);
        } else {
            try writer.writeAll(&.{ '%', hex[byte >> 4], hex[byte & 0x0f] });
        }
    }
}

test "renders the viewer's core Markdown features" {
    const source =
        \\# Viewer
        \\
        \\| left | right |
        \\| :--- | ---: |
        \\| one | two |
        \\
        \\- [x] done
        \\
        \\```zig
        \\const answer = 42;
        \\```
    ;
    const html = try renderAlloc(std.testing.allocator, source);
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "<h1 id=\"viewer\">") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<table>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "checked=\"\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<li class=\"zig-md-task-item\">") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-zig\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "syntax-keyword") != null);
}

test "renders inline and display math as safe MathML" {
    const html = try renderAlloc(std.testing.allocator,
        \\Inline $x_1 + \alpha$.
        \\
        \\```math
        \\\frac{x}{\sqrt[3]{y}}
        \\```
        \\
        \\Alphabets $\mathrm{d}\mathbf{x}\mathbb{R}\mathcal{F}$.
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(
        u8,
        html,
        "<math class=\"zig-math\" display=\"inline\">",
    ) != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<msub>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<mi>α</mi>") != null);
    try std.testing.expect(std.mem.indexOf(
        u8,
        html,
        "<math class=\"zig-math\" display=\"block\">",
    ) != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<mfrac>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<mroot>") != null);
    try std.testing.expect(std.mem.indexOf(
        u8,
        html,
        "<mi mathvariant=\"normal\">d</mi>",
    ) != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<mi>𝐱</mi>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<mi>ℝ</mi>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<mi>ℱ</mi>") != null);
}

test "renders the integrated AMS table surface" {
    const html = try renderAlloc(std.testing.allocator,
        \\```math
        \\\begin{pmatrix}a&b\\c&d\end{pmatrix}
        \\```
        \\
        \\```math
        \\\begin{cases}x&x>0\\-x&x\le0\end{cases}
        \\```
        \\
        \\```math
        \\\begin{aligned}x&=1\\y&=2\end{aligned}
        \\```
        \\
        \\```math
        \\\begin{smallmatrix}a&b\\c&d\end{smallmatrix}
        \\\begin{gathered}u=1\\v=2\end{gathered}
        \\\begin{alignedat}{2}a&=b&c&=d\end{alignedat}
        \\\begin{array}{l|cr}p&q&r\end{array}
        \\\begin{multline}m=1\\n=2\end{multline}
        \\\begin{split}f(x)&=x^2\\&=(x+1)^2\end{split}
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expectEqual(@as(usize, 9), std.mem.count(u8, html, "<mtable"));
    try std.testing.expect(std.mem.indexOf(u8, html, "<mi>u</mi><mo>=</mo><mn>1</mn>") != null);
    try std.testing.expectEqual(@as(usize, 8), std.mem.count(
        u8,
        html,
        "<mtd columnalign=\"right\">",
    ));
    try std.testing.expect(std.mem.indexOf(
        u8,
        html,
        "<mtd columnalign=\"right\"><mrow><mi>r</mi></mrow></mtd>",
    ) != null);
    try std.testing.expect(std.mem.indexOf(
        u8,
        html,
        "<mtable columnlines=\"solid none\">",
    ) != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<mo>(</mo>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<mo>{</mo><mtable>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<mtd columnalign=\"right\">") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<mtd columnalign=\"left\">") != null);
    try std.testing.expect(std.mem.indexOf(
        u8,
        html,
        "<mrow><mi>f</mi><mo>(</mo><mi>x</mi><mo>)</mo></mrow>",
    ) != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "language-math") == null);
}

test "renders expanded math command families" {
    const html = try renderAlloc(std.testing.allocator,
        \\```math
        \\\forall x\exists y\nexists z\implies x\iff y
        \\a\ll b\cong c\parallel d\perp e
        \\\iint_A+\oint_C+\bigcup_i
        \\\uparrow+\nearrow+\hookrightarrow
        \\a\mp b\circ c\sqcup d\triangleleft e
        \\\aleph+\hbar+\ell+\Re+\Im+\ldots+\vdots+\ddots
        \\a\pmod{n}+\overbrace{x+y}^{k}+\underbrace{a+b}_{m}
        \\\sum_{\substack{i=0\\j<n}}+\mathfrak{AbRz7}
        \\\int\limits_0^1+\sum\nolimits_i^n
        \\\operatorname*{argmax}_{x\in X}+\mathop{F}_n+\mathop{G}\nolimits_k
        \\```
    );
    defer std.testing.allocator.free(html);

    for ([_][]const u8{
        "<mo>∀</mo>",
        "<mo>≪</mo>",
        "<mo>∬</mo>",
        "<mo>↪</mo>",
        "<mo>⊔</mo>",
        "<mi>ℵ</mi>",
        "<mi mathvariant=\"normal\">mod</mi>",
        "<mo stretchy=\"true\">⏞</mo>",
        "<munder accentunder=\"true\">",
        "<munder><mo>∑</mo><mrow><mtable>",
        "<mi>𝔄</mi>",
        "<munderover><mo>∫</mo><mn>0</mn><mn>1</mn></munderover>",
        "<msubsup><mo>∑</mo><mi>i</mi><mi>n</mi></msubsup>",
        "<munder><mi mathvariant=\"normal\">argmax</mi><mrow><mi>x</mi><mo>∈</mo><mi>X</mi></mrow></munder>",
        "<munder><mrow><mi>F</mi></mrow><mi>n</mi></munder>",
        "<msub><mrow><mi>G</mi></mrow><mi>k</mi></msub>",
    }) |fragment| try std.testing.expect(std.mem.indexOf(u8, html, fragment) != null);
}

test "renders extended math structures as fixed safe MathML" {
    const html = try renderAlloc(std.testing.allocator,
        \\```math
        \\\mathbf{\alpha}+\mathit{\vartheta}
        \\\dfrac{1}{2}+\tfrac{1}{2}+\binom{n}{k}
        \\\left\langle x\right\rangle+\left\lfloor y\right\rfloor
        \\\left\lceil z\right\rceil+\left\Vert v\right\Vert
        \\\operatorname{rank}_A+\widehat{xyz}+\widetilde{ab}
        \\\acute a+\grave b+\check c+\breve d+\mathring e+\overleftrightarrow{xy}
        \\\tiny{x}+\Huge{y}
        \\\textcolor{red}{x}+\color{blue}{y}
        \\\displaystyle\sum_i+\textstyle{x}+\scriptstyle{y}+\scriptscriptstyle{z}
        \\```
    );
    defer std.testing.allocator.free(html);

    for ([_][]const u8{
        "<mi>𝛂</mi>",
        "<mi>𝜗</mi>",
        "<mfrac displaystyle=\"true\">",
        "<mfrac displaystyle=\"false\">",
        "<mfrac linethickness=\"0\">",
        "<mo>⟨</mo>",
        "<mo>⌊</mo>",
        "<mo>⌈</mo>",
        "<mo>‖</mo>",
        "<mi mathvariant=\"normal\">rank</mi>",
        "<mover accent=\"true\">",
        "<mo stretchy=\"true\">^</mo>",
        "<mo>´</mo>",
        "<mo>˚</mo>",
        "<mo stretchy=\"true\">↔</mo>",
        "<mstyle mathsize=\"0.5em\"><mrow><mi>x</mi></mrow></mstyle>",
        "<mstyle mathsize=\"2.49em\"><mrow><mi>y</mi></mrow></mstyle>",
        "<mstyle mathcolor=\"red\"><mrow><mi>x</mi></mrow></mstyle>",
        "<mstyle mathcolor=\"blue\"><mrow><mi>y</mi></mrow></mstyle>",
        "<mstyle displaystyle=\"true\" scriptlevel=\"0\">",
        "<mstyle displaystyle=\"false\" scriptlevel=\"2\">",
    }) |fragment| try std.testing.expect(std.mem.indexOf(u8, html, fragment) != null);
}

test "renders caller-configured macros across a Markdown document" {
    const macros = [_]MathMacroDefinition{.{
        .name = "f",
        .replacement = "#1f(#2)",
        .argument_count = 2,
    }};
    const source =
        \\# KaTeX macro formula
        \\
        \\~~~math
        \\% \f is defined as #1f(#2) using the macro
        \\\f\relax{x} = \int_{-\infty}^\infty
        \\    \f\hat\xi\,e^{2 \pi i \xi x}
        \\    \,d\xi
        \\~~~
    ;
    const html = try renderAllocOptions(
        std.testing.allocator,
        source,
        .{ .math_macros = &macros },
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(
        u8,
        html,
        "<math class=\"zig-math\" display=\"block\">",
    ) != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<mover>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<mi>ξ</mi>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "language-math") == null);
    try std.testing.expect(std.mem.indexOf(u8, html, "using the macro") == null);

    const fallback = try renderAlloc(std.testing.allocator, source);
    defer std.testing.allocator.free(fallback);
    try std.testing.expect(std.mem.indexOf(u8, fallback, "language-math") != null);
    try std.testing.expect(std.mem.indexOf(u8, fallback, "\\f\\relax{x}") != null);
}

test "document-local macro fences are collected before rendering and hidden" {
    const source =
        \\Before $\R$.
        \\
        \\```math-macros
        \\\newcommand{\R}{R}
        \\```
        \\
        \\~~~math-macros
        \\\newcommand{\f}[2]{#1f(#2)}
        \\~~~
        \\
        \\After $\f{x}{y}$.
    ;
    const html = try renderAlloc(std.testing.allocator, source);
    defer std.testing.allocator.free(html);

    try std.testing.expectEqual(@as(usize, 2), std.mem.count(u8, html, "<math class=\"zig-math\""));
    try std.testing.expect(std.mem.indexOf(u8, html, "<mi>R</mi>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<mi>x</mi><mi>f</mi><mo>(</mo><mi>y</mi>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "math-macros") == null);
    try std.testing.expect(std.mem.indexOf(u8, html, "newcommand") == null);
}

test "document-local macro tables are atomic and authoritative" {
    const caller_macros = [_]MathMacroDefinition{.{
        .name = "external",
        .replacement = "x",
    }};
    const invalid_source =
        \\```math-macros
        \\\newcommand{\frac}{x}
        \\```
        \\
        \\Local $\external$.
    ;
    const invalid_html = try renderAllocOptions(
        std.testing.allocator,
        invalid_source,
        .{ .math_macros = &caller_macros },
    );
    defer std.testing.allocator.free(invalid_html);

    try std.testing.expect(std.mem.indexOf(u8, invalid_html, "language-math-macros") != null);
    try std.testing.expect(std.mem.indexOf(u8, invalid_html, "newcommand") != null);
    try std.testing.expect(std.mem.indexOf(u8, invalid_html, "<math") == null);
    try std.testing.expect(std.mem.indexOf(u8, invalid_html, "$\\external$") != null);

    const valid_source =
        \\```math-macros
        \\\newcommand{\local}{y}
        \\```
        \\
        \\$\local$ and $\external$.
    ;
    const valid_html = try renderAllocOptions(
        std.testing.allocator,
        valid_source,
        .{ .math_macros = &caller_macros },
    );
    defer std.testing.allocator.free(valid_html);

    try std.testing.expectEqual(@as(usize, 1), std.mem.count(u8, valid_html, "<math class=\"zig-math\""));
    try std.testing.expect(std.mem.indexOf(u8, valid_html, "$\\external$") != null);
}

test "math diagnostics fall back to complete escaped source" {
    const inline_html = try renderAlloc(std.testing.allocator, "Broken $\\frac{x}$ here.\n");
    defer std.testing.allocator.free(inline_html);
    try std.testing.expectEqualStrings("<p>Broken $\\frac{x}$ here.</p>\n", inline_html);
    try std.testing.expect(std.mem.indexOf(u8, inline_html, "<math") == null);

    const display = try renderAlloc(std.testing.allocator,
        \\```tex
        \\\text{a<&
        \\```
    );
    defer std.testing.allocator.free(display);
    try std.testing.expectEqualStrings(
        "<div class=\"zig-math-display zig-math-display-center\">" ++
            "<pre><code class=\"language-math\">\\text{a&lt;&amp;\n</code></pre></div>\n",
        display,
    );
    try std.testing.expect(std.mem.indexOf(u8, display, "<math") == null);
}

test "document settings parse exact block math alignment values" {
    try std.testing.expectEqual(
        MathBlockAlignment.start,
        parseDocumentSettings("  math-block-alignment = start  \r\n").?.math_block_alignment,
    );
    try std.testing.expectEqual(
        MathBlockAlignment.center,
        parseDocumentSettings("math-block-alignment=center\n").?.math_block_alignment,
    );
    try std.testing.expectEqual(
        MathBackend.html,
        parseDocumentSettings("math-backend=html\n").?.math_backend,
    );
    try std.testing.expectEqual(
        MathBackend.mathml,
        parseDocumentSettings("math-backend=mathml\n").?.math_backend,
    );
    const combined = parseDocumentSettings(
        "math-backend = html\nmath-block-alignment = start\n",
    ).?;
    try std.testing.expectEqual(MathBackend.html, combined.math_backend);
    try std.testing.expectEqual(MathBlockAlignment.start, combined.math_block_alignment);
    for ([_][]const u8{
        "",
        "unknown = start",
        "math-block-alignment = left",
        "math-block-alignment = start\nmath-block-alignment = center",
        "math-backend = svg",
        "math-backend = html\nmath-backend = mathml",
        "math-block-alignment == start",
        "math-block-alignment = \"start\"",
    }) |source| try std.testing.expectEqual(@as(?DocumentSettings, null), parseDocumentSettings(source));
}

test "valid document settings hide their fence and align display math" {
    const source =
        \\~~~markdown-viewer
        \\math-block-alignment = start
        \\~~~
        \\~~~math
        \\x=1
        \\~~~
    ;
    const html = try renderAlloc(std.testing.allocator, source);
    defer std.testing.allocator.free(html);
    try std.testing.expect(std.mem.indexOf(
        u8,
        html,
        "<div class=\"zig-math-display zig-math-display-start\"><math",
    ) != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "markdown-viewer") == null);
}

test "document-local HTML math backend is explicit and macro aware" {
    const source =
        \\~~~markdown-viewer
        \\math-backend = html
        \\~~~
        \\~~~math-macros
        \\\newcommand{\sq}[1]{#1^2}
        \\~~~
        \\Inline $\sq{x}$.
    ;
    const html = try renderAlloc(std.testing.allocator, source);
    defer std.testing.allocator.free(html);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"zig-math-composite\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"zig-math-html zig-math-inline\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<msup>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "language-math-macros") == null);
}

test "MathML remains the default backend" {
    const html = try renderAlloc(std.testing.allocator, "Inline $x$.\n");
    defer std.testing.allocator.free(html);
    try std.testing.expect(std.mem.indexOf(u8, html, "<math class=\"zig-math\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "zig-math-composite") == null);
}

test "invalid or repeated document settings remain visible and atomic" {
    const cases = [_][]const u8{
        \\~~~markdown-viewer
        \\math-block-alignment = left
        \\~~~
        \\~~~math
        \\x
        \\~~~
        ,
        \\~~~markdown-viewer
        \\math-block-alignment = start
        \\~~~
        \\~~~markdown-viewer
        \\math-block-alignment = center
        \\~~~
        \\~~~math
        \\x
        \\~~~
        ,
    };
    for (cases) |source| {
        const html = try renderAlloc(std.testing.allocator, source);
        defer std.testing.allocator.free(html);
        try std.testing.expect(std.mem.indexOf(u8, html, "language-markdown-viewer") != null);
        try std.testing.expect(std.mem.indexOf(
            u8,
            html,
            "<div class=\"zig-math-display zig-math-display-center\"><math",
        ) != null);
    }
}

test "oversized document settings remain visible and use defaults" {
    var padding: [max_document_settings_bytes]u8 = undefined;
    @memset(&padding, ' ');
    const source = try std.fmt.allocPrint(
        std.testing.allocator,
        "~~~markdown-viewer\nmath-block-alignment = start{s}\n~~~\n~~~math\nx\n~~~\n",
        .{padding[0..]},
    );
    defer std.testing.allocator.free(source);
    const html = try renderAlloc(std.testing.allocator, source);
    defer std.testing.allocator.free(html);
    try std.testing.expect(std.mem.indexOf(u8, html, "language-markdown-viewer") != null);
    try std.testing.expect(std.mem.indexOf(
        u8,
        html,
        "<div class=\"zig-math-display zig-math-display-center\"><math",
    ) != null);
}

test "math source contributes to heading anchors" {
    const html = try renderAlloc(std.testing.allocator, "# Energy $E=mc^2$\n");
    defer std.testing.allocator.free(html);
    try std.testing.expect(std.mem.indexOf(u8, html, "id=\"energy-emc2\"") != null);
}

test "generates compatible unique heading anchors" {
    const html = try renderAlloc(std.testing.allocator,
        \\# 2.1 Core Directories and Purposes
        \\# Café *déjà*
        \\# Café déjà
        \\# !!!
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(
        u8,
        html,
        "<h1 id=\"21-core-directories-and-purposes\"><a class=\"zig-md-heading-anchor\" href=\"#21-core-directories-and-purposes\"",
    ) != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "id=\"cafe-deja\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "id=\"cafe-deja-2\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "id=\"section\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "aria-label=\"Link to Café déjà\"") != null);
}

test "percent-encodes Unicode heading fragments" {
    const html = try renderAlloc(std.testing.allocator, "# 東京\n");
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "id=\"東京\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "href=\"#%E6%9D%B1%E4%BA%AC\"") != null);
}

test "classifies non-Latin heading slugs with generated Unicode data" {
    const html = try renderAlloc(std.testing.allocator,
        \\# ПРИВЕТ
        \\# مرحبا، ١٢٣ 😀
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "id=\"привет\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "id=\"مرحبا-١٢٣\"") != null);
}

test "adds a class only to task list items" {
    const html = try renderAlloc(std.testing.allocator,
        \\- [x] done
        \\- plain
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "<li class=\"zig-md-task-item\">") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<li>plain</li>") != null);
}

test "escapes code block language and source" {
    const html = try renderAlloc(std.testing.allocator, "```x&amp;\n<a>\n```\n");
    defer std.testing.allocator.free(html);
    try std.testing.expect(std.mem.indexOf(u8, html, "language-x&amp;amp") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "&lt;a&gt;") != null);
}

test "renders a complete highlighted source file without Markdown parsing" {
    const html = try renderSourceAlloc(
        std.testing.allocator,
        "zig",
        "const fence = \"```\";\n<script>\n",
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.startsWith(u8, html, "<pre data-language=\"zig\">"));
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-keyword\">const</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "```") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "&lt;") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "&gt;") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<script>") == null);
}

test "source rendering safely falls back for an unknown language" {
    const html = try renderSourceAlloc(std.testing.allocator, "unknown&amp;", "<tag>\n");
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "data-language=\"unknown&amp;amp;\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "&lt;tag&gt;") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "syntax-") == null);
}

test "native standalone mode escapes raw HTML and unsafe URLs" {
    const html = try renderAllocOptions(std.testing.allocator,
        \\<script>alert('raw')</script>
        \\
        \\[unsafe](javascript:alert(1))
        \\[encoded unsafe](javascript&colon;alert(1))
        \\![unsafe image](data:text/html,boom)
        \\
        \\[safe](https://ziglang.org/)
    , .{
        .escape_raw_html = true,
        .safe_urls = true,
    });
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "&lt;script&gt;") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "<script>") == null);
    try std.testing.expect(std.mem.indexOf(u8, html, "javascript:") == null);
    try std.testing.expect(std.mem.indexOf(u8, html, "javascript&colon;") == null);
    try std.testing.expect(std.mem.indexOf(u8, html, "data:text/html") == null);
    try std.testing.expect(std.mem.indexOf(u8, html, "href=\"https://ziglang.org/\"") != null);
}

test "highlights verified core, optional, and aliased fenced languages" {
    const html = try renderAlloc(std.testing.allocator,
        \\```js
        \\const answer = 42;
        \\```
        \\```html
        \\<main class="page">Hello</main>
        \\```
        \\```css
        \\.page { color: red; }
        \\```
        \\```ziggy
        \\answer = 42
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-js\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "syntax-keyword") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "syntax-tag") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "syntax-property") != null);
}

test "highlights promoted GDScript Nushell AWK and Typst fences" {
    const html = try renderAlloc(std.testing.allocator,
        \\```gdscript
        \\class_name Player
        \\func move(direction: Vector2):
        \\    return direction.normalized()
        \\```
        \\```nu
        \\def main [input: path] { open $input | lines }
        \\```
        \\```awk
        \\$1 ~ /^[0-9]+$/ { print normalize($1 / 2) }
        \\```
        \\```typst
        \\#let badge(body) = box()[#body]
        \\= Report <report>
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-gdscript\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-type\">Player</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-nu\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">input</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-awk\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-string\">/^[0-9]+$/</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-typst\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-label\">&lt;report&gt;</span>") != null);
}

test "highlights promoted Elixir Julia Haskell and Perl fences" {
    const html = try renderAlloc(std.testing.allocator,
        \\```elixir
        \\defmodule Demo.Worker do
        \\  def run(input), do: Regex.match?(~r/foo/, input)
        \\end
        \\```
        \\```julia
        \\module Geometry
        \\function area(circle::Circle)
        \\    @assert circle.radius > 0
        \\end
        \\end
        \\```
        \\```haskell
        \\module Demo.Shapes where
        \\data Shape = Circle Double
        \\area shape = 1
        \\```
        \\```perl
        \\package Demo::Worker;
        \\sub run ($input) { my $pattern = qr/foo/; say $input; }
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-elixir\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">Demo</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-julia\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "syntax-attribute syntax-macro\">@assert</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-haskell\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-constructor\">Circle</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-perl\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "syntax-parameter syntax-variable\">$input</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "syntax-special syntax-string\">qr</span>") != null);
}

test "highlights promoted OCaml and F# fences" {
    const html = try renderAlloc(std.testing.allocator,
        \\```ocaml
        \\module Geometry = struct
        \\  type shape = Circle of float
        \\  let area radius = radius *. radius
        \\end
        \\```
        \\```fsharp
        \\namespace Demo.Geometry
        \\type Shape = Circle of radius: float
        \\let area shape = shape
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-ocaml\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">Geometry</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">area</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-fsharp\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">Demo</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">Geometry</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-property\">radius</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">shape</span>") != null);
}

test "highlights promoted Gleam structural roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```gleam
        \\import gleam/result
        \\import gleam/string as text
        \\pub fn render(person: Person) -> String {
        \\  let Person(name, enabled) = person
        \\  use suffix <- result.try(Ok("!"))
        \\  let updated = Person(..person, enabled: False)
        \\  <<name:utf8>> |> text.append(suffix)
        \\}
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-gleam\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">result</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">text</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">render</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">suffix</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-constructor\">Person</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-property\">enabled</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-attribute\">utf8</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">append</span>") != null);
}

test "highlights promoted D structural roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```d
        \\module demo.render;
        \\struct Item {
        \\  string name;
        \\  int total(int delta) { return delta; }
        \\}
        \\Item make_item(string name) { return Item(name); }
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-d\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">render</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-type\">Item</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-property\">name</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">total</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">delta</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-constructor\">Item</span>") != null);
}

test "highlights promoted V structural roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```v
        \\module main
        \\import time
        \\struct Item { value string }
        \\fn (item Item) total(delta int) int { return item.value.len + delta }
        \\fn make_item(name string) Item { return Item{ value: name } }
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-v\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">main</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">time</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-type\">Item</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-property\">value</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">total</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">delta</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-constructor\">Item</span>") != null);
}

test "highlights promoted Odin structural roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```odin
        \\package main
        \\Item :: struct { value: string }
        \\total :: proc(item: Item, delta: int) -> int { return item.value.len + delta }
        \\make_item :: proc(name: string) -> Item { return Item{value = name} }
        \\answer :: 42
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-odin\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">main</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-type\">Item</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-property\">value</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">total</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">delta</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-constructor\">Item</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-constant\">answer</span>") != null);
}

test "highlights promoted C3 structural roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```c3
        \\module demo::render;
        \\import std::io;
        \\struct Item { String value; int count; }
        \\fn int total(Item item, int delta) { return item.count + delta; }
        \\fn Item make_item(String name) { io::printfn(name); return { .value = name }; }
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-c3\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">render</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-type\">Item</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-property\">value</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">total</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">delta</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">printfn</span>") != null);
}

test "highlights promoted Elm structural roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```elm
        \\module Demo.Profile exposing (Profile, Status(..), render)
        \\import Html as H
        \\type alias Profile = { name : String, enabled : Bool }
        \\type Status = Ready | Failed String
        \\render : Profile -> String
        \\render profile = H.text profile.name
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-elm\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">Demo</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">Profile</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-type\">Profile</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-property\">name</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-constructor\">Ready</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">render</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">profile</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">H</span>") != null);
}

test "highlights promoted PureScript structural roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```purescript
        \\module Demo.Profile where
        \\import Data.Maybe as M
        \\type Profile = { name :: String, enabled :: Boolean }
        \\data Status = Ready | Failed String
        \\newtype User = User { name :: String }
        \\render :: Profile -> String
        \\render profile = M.fromMaybe "unknown" (Just profile.name)
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-purescript\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">Demo</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-type\">Profile</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-property\">name</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-constructor\">Ready</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-constructor\">User</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">render</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">profile</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">M</span>") != null);
}

test "highlights promoted SystemVerilog structural roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```systemverilog
        \\`define DEFAULT_WIDTH 8
        \\package demo_pkg;
        \\  typedef enum logic [1:0] { IDLE, RUN } state_t;
        \\endpackage
        \\module demo #(parameter int WIDTH = `DEFAULT_WIDTH) (input logic clk);
        \\  import demo_pkg::*;
        \\  state_t state;
        \\  function int add(input int lhs, input int rhs); return lhs + rhs; endfunction
        \\  assign ready = state.valid;
        \\  initial $display("ready", ready);
        \\endmodule
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-systemverilog\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-macro\">`define</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">demo_pkg</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-type\">demo</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-constant\">WIDTH</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">clk</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-type\">state_t</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">add</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-property\">valid</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">$display</span>") != null);
}

test "highlights promoted Common Lisp structural roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```commonlisp
        \\(defpackage demo (:use :cl))
        \\(defclass person () ((name :initarg :name)))
        \\(defun greet (person &optional prefix) (format nil "~a" person))
        \\(defmacro withperson ((name value) &body body) `(let ((,name ,value)) ,@body))
        \\(let ((message "ready")) (greet message))
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-commonlisp\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">demo</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-type\">person</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-property\">name</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">greet</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">person</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-macro\">withperson</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-variable\">message</span>") != null);
}

test "highlights promoted Scheme structural roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```scheme
        \\(define-library (demo core)
        \\  (import (scheme base))
        \\  (begin
        \\    (define-record-type person (makeperson name) person? (name personname))
        \\    (define (greet person) (let ((message "ready")) message))
        \\    (define-syntax whenready (syntax-rules () ((_ body) body)))))
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-scheme\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">demo</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-type\">person</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-property\">name</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">greet</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">person</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-variable\">message</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-macro\">whenready</span>") != null);
}

test "highlights promoted Nim structural roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```nim
        \\import std/strformat
        \\type
        \\  Person* = object
        \\    name*: string
        \\const Limit* = 42
        \\proc render*(person: Person, prefix: string): string {.inline.} = prefix & person.name
        \\proc makePerson(name: string): Person = Person(name: name)
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-nim\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">std</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-type\">Person</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-property\">name</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-constant\">Limit</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">render</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">person</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-constructor\">Person</span>") != null);
}

test "highlights verified Assembly and NASM lexical roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```asm
        \\.macro save reg
        \\  push \\reg
        \\.endm
        \\.globl start
        \\start:
        \\  mov $42, %rax
        \\  call render
        \\```
        \\```nasm
        \\%define COUNT 42
        \\section .text
        \\global start
        \\start:
        \\  mov rax, COUNT
        \\  jmp .done
        \\.done:
        \\  ret
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-asm\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-macro\">.macro</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-type\">%rax</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-label\">render</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-nasm\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-macro\">%define</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-macro\">COUNT</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-label\">.done</span>") != null);
}

test "highlights promoted OpenSCAD structural roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```openscad
        \\module rounded_box(size = [1, 2, 3], radius = 1) {
        \\  translate([0, 0, radius]) cube(size = size, center = true);
        \\}
        \\function doubled(value) = value * 2;
        \\steps = [for (item = [0:2]) doubled(item)];
        \\let (offset = 2) rounded_box(radius = offset);
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-openscad\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">rounded_box</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">size</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">cube</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-property\">center</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">doubled</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-variable\">item</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-variable\">offset</span>") != null);
}

test "highlights promoted Hare structural roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```hare
        \\use fmt;
        \\type coords = struct { x: int, y: int };
        \\def DEFAULT_LIMIT: size = 5;
        \\fn translate(point: coords, dx: int) coords = {
        \\  return coords { x = point.x + dx, y = point.y };
        \\};
        \\export fn main() void = {
        \\  const origin = coords { x = 1, y = 2 };
        \\  fmt::printfln("{}", translate(origin, DEFAULT_LIMIT))!;
        \\};
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-hare\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">fmt</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-type\">coords</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-property\">x</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-constant\">DEFAULT_LIMIT</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">translate</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">point</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-constructor\">coords</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-variable\">origin</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">printfln</span>") != null);
}

test "highlights promoted Nickel structural roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```nickel
        \\let make_item = fun name enabled => {
        \\  name | String = name,
        \\  nested.count = 42,
        \\  message = "hello %{name}",
        \\} in let item = make_item "demo" true in item.name
        \\```
    );
    defer std.testing.allocator.free(html);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-nickel\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">make_item</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">name</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-property\">count</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "syntax-embedded syntax-string\">%{name}</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-variable\">item</span>") != null);
}

test "highlights promoted Agda structural roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```agda
        \\module Demo.Core where
        \\open import Data.Nat
        \\data Item : Set where
        \\  item : Item
        \\record Point : Set where
        \\  field
        \\    x : Set
        \\select : Item → Item
        \\select value = value
        \\```
    );
    defer std.testing.allocator.free(html);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-agda\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">Demo</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">Core</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">Data</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">Nat</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-type\">Item</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-constructor\">item</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-property\">x</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">select</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">value</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "→") != null);
}

test "highlights promoted Vimscript structural roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```vim
        \\vim9script
        \\import autoload './util.vim' as util
        \\def Render(name: string): string
        \\  const message = util.Format(name)
        \\  return message
        \\enddef
        \\function! s:Legacy(value)
        \\  let l:item = a:value
        \\  return s:Render(l:item)
        \\endfunction
        \\command! -nargs=1 Show call s:Render(<args>)
        \\```
    );
    defer std.testing.allocator.free(html);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-vim\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">util</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">Render</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">name</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-variable\">message</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">Format</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">Legacy</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-variable\">item</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-macro\">Show</span>") != null);
}

test "highlights promoted Uxntal lexical roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```uxntal
        \\|0100
        \\%emit-byte ( value -- ) { #18 DEO }
        \\@main
        \\  &loop
        \\  #2a #01 ADD2k
        \\  ,&loop JCN
        \\  ;Screen/width DEI2
        \\  "hello
        \\  BRK
        \\( outer ( nested ) comment )
        \\```
    );
    defer std.testing.allocator.free(html);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-uxntal\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-number\">|0100</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-macro\">%emit-byte</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-label\">@main</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-keyword\">ADD2k</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-label\">;Screen/width</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-string\">&quot;hello</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-comment\">( outer ( nested ) comment )</span>") != null);
}

test "highlights verified comment-tag roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```comment
        \\TODO(alice): preserve source for #123
        \\NOTE: see https://example.test/docs
        \\FIXME: escape <unsafe>& bytes
        \\```
    );
    defer std.testing.allocator.free(html);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-comment\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-special\">TODO</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-constant\">alice</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-number\">#123</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "syntax-markup-link") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "https://example.test/docs") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "&lt;unsafe&gt;&amp;") != null);
}

test "highlights verified DTD declaration roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```dtd
        \\<!ELEMENT note (to,from,heading,body)>
        \\<!ATTLIST note id ID #REQUIRED status (draft|final) "draft">
        \\<!ENTITY % shared "INCLUDE">
        \\%shared;
        \\<!ENTITY writer "Oleg &amp; Co.">
        \\<!NOTATION gif SYSTEM "image/gif">
        \\<![IGNORE[ <!ELEMENT ignored ANY> ]]>
        \\<!-- comment -->
        \\<?audit source?>
        \\```
    );
    defer std.testing.allocator.free(html);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-dtd\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-keyword\">ELEMENT</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-tag\">note</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-attribute\">id</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-type\">ID</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-constant\">draft</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "syntax-escape") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-comment\">&lt;![</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "syntax-comment syntax-keyword\">IGNORE</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-special\">&lt;?audit source?&gt;</span>") != null);
}

test "highlights structural CMake roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```cmake
        \\#[=[ structural example ]=]
        \\function(build_target source)
        \\  set(NAME "$ENV{HOME}")
        \\  add_executable(app ${source})
        \\  set_property(TARGET app PROPERTY CXX_STANDARD 23)
        \\  target_compile_definitions(app PRIVATE "$<$<CONFIG:Debug>:DEBUG_BUILD>")
        \\endfunction()
        \\macro(enable_warnings target)
        \\endmacro()
        \\```
    );
    defer std.testing.allocator.free(html);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-cmake\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">build_target</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">source</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-macro\">enable_warnings</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-variable\">NAME</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "syntax-variable\">$ENV{HOME}</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-type\">app</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-property\">CXX_STANDARD</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "syntax-embedded") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "syntax-comment\">#[=[ structural example ]=]</span>") != null);
}

test "highlights Fortran free and fixed form lexical syntax" {
    const html = try renderAlloc(std.testing.allocator,
        \\```fortran
        \\C fixed-form comment
        \\  100 CONTINUE
        \\     1 VALUE = Z'2A' + 1.25_real64
        \\name = 'don''t'
        \\if (.TRUE. .and. VALUE >= 0) VALUE = VALUE &
        \\  & + 1
        \\```
    );
    defer std.testing.allocator.free(html);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"language-fortran\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "syntax-comment\">C fixed-form comment</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-label\">100</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-number\">Z&#39;2A&#39;</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-number\">1.25_real64</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "syntax-escape syntax-string\">&#39;&#39;</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-boolean\">.TRUE.</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-operator\">.and.</span>") != null);
}

test "highlights structural Fortran roles" {
    const html = try renderAlloc(std.testing.allocator,
        \\```fortran
        \\module Geometry
        \\  use, intrinsic :: iso_fortran_env
        \\  type, extends(shape) :: Circle
        \\    real :: radius
        \\  contains
        \\    procedure :: area => circle_area
        \\  end type Circle
        \\contains
        \\  pure function circle_area(self, scale) result(total)
        \\    type(Circle), intent(in) :: self
        \\    total = self%radius * scale
        \\    call report(total)
        \\  end function circle_area
        \\end module Geometry
        \\```
    );
    defer std.testing.allocator.free(html);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">Geometry</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-namespace\">iso_fortran_env</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-type\">shape</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-type\">Circle</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-property\">radius</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-property\">area</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">circle_area</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">self</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-parameter\">scale</span>") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "class=\"syntax-function\">report</span>") != null);
}

test "unknown fenced languages remain safely escaped" {
    const html = try renderAlloc(std.testing.allocator,
        \\```unknown-language
        \\<script>alert("no")</script>
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "&lt;script&gt;") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "syntax-") == null);
}

test "experimental and unsupported dialect fences remain plain" {
    const html = try renderAlloc(std.testing.allocator,
        \\```jsx
        \\const node = <main />;
        \\```
    );
    defer std.testing.allocator.free(html);

    try std.testing.expect(std.mem.indexOf(u8, html, "language-jsx") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "&lt;main /&gt;") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "syntax-") == null);
}

test "ordered heading metadata contains duplicate IDs and UTF-8 source spans" {
    const result = try renderDocumentAlloc(std.testing.allocator, "# Hello\n\n## Hello\n\n### 世\n");
    defer std.testing.allocator.free(result);
    const html_length = std.mem.readInt(u32, result[4..8], .little);
    const parsed = try std.json.parseFromSlice(std.json.Value, std.testing.allocator, result[12 + html_length ..], .{});
    defer parsed.deinit();
    const items = parsed.value.array.items;
    try std.testing.expectEqual(@as(usize, 3), items.len);
    try std.testing.expectEqualStrings("hello-2", items[1].object.get("id").?.string);
    try std.testing.expectEqual(@as(i64, 9), items[1].object.get("start").?.integer);
    try std.testing.expectEqualStrings("世", items[2].object.get("label").?.string);
}

test "mermaid sequence and flowchart rendering" {
    const markdown_doc =
        \\# Architecture
        \\
        \\```mermaid
        \\sequenceDiagram
        \\  Client->>Server: Request Data
        \\  Server-->>Client: Return JSON
        \\```
        \\
        \\```mermaid
        \\graph TD
        \\  Input[Read Input] --> Process{Validate}
        \\  Process -->|Pass| Output([Success])
        \\```
    ;

    const html = try renderAlloc(std.testing.allocator, markdown_doc);
    defer std.testing.allocator.free(html);

    // Sequence diagram rendered
    try std.testing.expect(std.mem.indexOf(u8, html, "<div class=\"zig-diagram-container\">") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "Request Data") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "Return JSON") != null);

    // Flowchart rendered
    try std.testing.expect(std.mem.indexOf(u8, html, "Read Input") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "Validate") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "Success") != null);
}

test "invalid mermaid falls back to syntax-highlighted code block" {
    const invalid_mermaid =
        \\```mermaid
        \\this is completely invalid mermaid syntax 12345
        \\```
    ;

    const html = try renderAlloc(std.testing.allocator, invalid_mermaid);
    defer std.testing.allocator.free(html);

    // Should fall back to pre/code block without throwing an error
    try std.testing.expect(std.mem.indexOf(u8, html, "<pre data-language=\"mermaid\">") != null);
    try std.testing.expect(std.mem.indexOf(u8, html, "this is completely invalid mermaid syntax 12345") != null);
}

test {
    _ = diagrams;
}
