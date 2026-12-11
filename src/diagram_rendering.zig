//! Viewer-owned admission and document-local identities over the shared engine.
const std = @import("std");
const engine = @import("mermaid_viewer");
pub const max_source_bytes = 32 * 1024;
pub const scratch_bytes = 2 * 1024 * 1024;
pub const Options = struct { allocator: std.mem.Allocator, source: []const u8, ordinal: usize };
const marker_names = [_][]const u8{ "arrow", "arrow-open", "cross", "circle" };
fn marker(value: []const u8) bool {
    for (marker_names) |name| if (std.mem.eql(u8, name, value)) return true;
    return false;
}
/// Returned SVG belongs to input.allocator. Syntax/limit failures produce no
/// candidate output; the Markdown owner retains the original fenced code.
pub fn render(input: Options) ![]u8 {
    if (input.ordinal == 0 or input.ordinal > std.math.maxInt(u32)) return error.InvalidOrdinal;
    if (input.source.len > max_source_bytes) return error.LimitExceeded;
    const memory = try input.allocator.alloc(u8, scratch_bytes);
    defer input.allocator.free(memory);
    var fixed = std.heap.FixedBufferAllocator.init(memory);
    const trimmed = std.mem.trimStart(u8, input.source, " \t\r\n");
    if (std.mem.startsWith(u8, trimmed, "sequenceDiagram")) {
        // An incomplete arrow can match a shorter token in the shared parser,
        // leaving arrow punctuation as an implicit participant identifier.
        {
            var parsed = try engine.sequence_parser.parse(fixed.allocator(), trimmed);
            defer parsed.deinit(fixed.allocator());
            for (parsed.participants.items) |participant| {
                if (std.mem.trim(u8, participant.name, " \t\r\n").len == 0 or
                    std.mem.indexOfAny(u8, participant.name, "<>") != null) return error.InvalidSyntax;
            }
        }
        fixed.reset();
    }
    var scene = try engine.buildScene(.{ .allocator = fixed.allocator(), .source = input.source, .limits = .{ .max_source_bytes = max_source_bytes, .max_nodes = 128, .max_edges = 256 } });
    defer scene.deinit();
    const svg = try scene.renderSvg(input.allocator);
    defer input.allocator.free(svg);
    const opening = std.mem.indexOfScalar(u8, svg, '>') orelse return error.InvalidSvg;
    var output: std.Io.Writer.Allocating = .init(input.allocator);
    errdefer output.deinit();
    const description = if (std.mem.startsWith(u8, trimmed, "sequenceDiagram"))
        "Sequence diagram"
    else if (std.mem.startsWith(u8, trimmed, "classDiagram"))
        "Class diagram"
    else if (std.mem.startsWith(u8, trimmed, "stateDiagram-v2"))
        "State diagram"
    else if (std.mem.startsWith(u8, trimmed, "erDiagram"))
        "Entity relationship diagram"
    else
        "Flowchart diagram";
    try output.writer.writeAll(svg[0..opening]);
    try output.writer.print(" role=\"img\" aria-label=\"{s}\"><title>{s}</title><desc>", .{ description, description });
    try engine.svg.EscapeWriter.writeEscaped(&output.writer, input.source);
    try output.writer.writeAll("</desc>");
    // Rewrite only known generated attributes, never label/description text.
    // Colons distinguish this reserved namespace from generated heading slugs.
    var cursor = opening + 1;
    while (cursor < svg.len) {
        const tail = svg[cursor..];
        if (std.mem.startsWith(u8, tail, " id=\"")) {
            const end = std.mem.indexOfScalarPos(u8, tail, 5, '"') orelse return error.InvalidSvg;
            const value = tail[5..end];
            if (!marker(value)) return error.InvalidSvg;
            try output.writer.print(" id=\"zig-md-diagram:{d}-{s}\"", .{ input.ordinal, value });
            cursor += end + 1;
        } else if (std.mem.startsWith(u8, tail, " marker-end=\"url(#")) {
            const prefix = " marker-end=\"url(#";
            const end = std.mem.indexOfPos(u8, tail, prefix.len, ")\"") orelse return error.InvalidSvg;
            const value = tail[prefix.len..end];
            if (!marker(value)) return error.InvalidSvg;
            try output.writer.print(" marker-end=\"url(#zig-md-diagram:{d}-{s})\"", .{ input.ordinal, value });
            cursor += end + 2;
        } else {
            try output.writer.writeByte(svg[cursor]);
            cursor += 1;
        }
    }
    return output.toOwnedSlice();
}

test "diagram rendering owns source metadata and namespaces only marker attributes" {
    const source = "flowchart TD\n A[Literal url(#arrow)] --> A";
    const svg = try render(.{ .allocator = std.testing.allocator, .source = source, .ordinal = 7 });
    defer std.testing.allocator.free(svg);
    try std.testing.expect(std.mem.indexOf(u8, svg, "id=\"zig-md-diagram:7-arrow\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, svg, "marker-end=\"url(#zig-md-diagram:7-arrow)\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, svg, ">Literal url(#arrow)</text>") != null);
    try std.testing.expect(std.mem.indexOf(u8, svg, "<title>Flowchart diagram</title><desc>") != null);
}
test "diagram admission rejects empty unsupported over-limit and oversized graphs" {
    const a = std.testing.allocator;
    try std.testing.expectError(error.EmptyDiagram, render(.{ .allocator = a, .source = "flowchart TD", .ordinal = 1 }));
    try std.testing.expectError(error.InvalidSyntax, render(.{ .allocator = a, .source = "sequenceDiagram\n A->>", .ordinal = 1 }));
    try std.testing.expectError(error.EmptyDiagram, render(.{ .allocator = a, .source = "classDiagram", .ordinal = 1 }));
    try std.testing.expectError(error.EmptyDiagram, render(.{ .allocator = a, .source = "stateDiagram-v2", .ordinal = 1 }));
    try std.testing.expectError(error.EmptyDiagram, render(.{ .allocator = a, .source = "erDiagram", .ordinal = 1 }));
    try std.testing.expectError(error.UnsupportedDiagramType, render(.{ .allocator = a, .source = "gantt", .ordinal = 1 }));
    const large = try a.alloc(u8, max_source_bytes + 1);
    defer a.free(large);
    @memset(large, 'x');
    try std.testing.expectError(error.LimitExceeded, render(.{ .allocator = a, .source = large, .ordinal = 1 }));
    var source: std.Io.Writer.Allocating = .init(a);
    defer source.deinit();
    try source.writer.writeAll("flowchart TD\n");
    for (0..129) |i| try source.writer.print("N{d}[Node]\n", .{i});
    try std.testing.expectError(error.LimitExceeded, render(.{ .allocator = a, .source = source.written(), .ordinal = 1 }));
}

test "large diagram releases serialization and scratch allocations" {
    const a = std.testing.allocator;
    var source: std.Io.Writer.Allocating = .init(a);
    defer source.deinit();
    try source.writer.writeAll("flowchart TD\n");
    for (0..71) |i| try source.writer.print("N{d}[Node {d}] --> N{d}[Node {d}]\n", .{ i, i, i + 1, i + 1 });
    const svg = try render(.{ .allocator = a, .source = source.written(), .ordinal = 1 });
    defer a.free(svg);
    try std.testing.expect(std.mem.indexOf(u8, svg, ">Node 71</text>") != null);
}
