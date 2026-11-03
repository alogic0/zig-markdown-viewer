const std = @import("std");
pub const math = @import("math_policy.zig");
pub const diagram = @import("diagram_policy.zig");
const eq = std.mem.eql;
pub const Url = struct { valid: bool = false, protocol: []const u8 = "", href: []const u8 = "", crossOrigin: bool = false };
pub const Node = struct {
    parent: i32 = -1,
    kind: u8 = 1,
    name: []const u8 = "",
    namespace: []const u8 = "",
    attributes: []const math.Attribute = &.{},
    text: []const u8 = "",
    url: Url = .{},
    inputType: []const u8 = "",
    disabled: bool = false,
    fn element(n: Node, root: bool) math.Element {
        return .{ .name = n.name, .namespace = n.namespace, .attributes = n.attributes, .root = root };
    }
    fn diagramElement(n: Node, root: bool) diagram.Element {
        return .{ .name = n.name, .namespace = n.namespace, .attributes = n.attributes, .root = root };
    }
    fn has(n: Node, token: []const u8) bool {
        var it = std.mem.tokenizeAny(u8, math.attr(n.attributes, "class"), " \t\r\n\x0c");
        while (it.next()) |v| {
            if (eq(u8, v, token)) return true;
        }
        return false;
    }
};
const Info = struct {
    first: ?usize = null,
    last: ?usize = null,
    next: ?usize = null,
    count: usize = 0,
    elements: usize = 0,
    depth: u16 = 0,
    math_desc: bool = true,
    math_root: bool = false,
    visual_desc: bool = false,
    visual_root: bool = false,
    composite: bool = false,
    diagram_desc: bool = true,
    diagram_root: bool = false,
    diagram_prefix: ?[]const u8 = null,
    diagram_ids: u8 = 0,
    diagram_refs: u8 = 0,
    diagram_scope: bool = true,
    removed: bool = false,
    in_composite: bool = false,
    in_diagram: bool = false,
};
const Change = struct { name: []const u8, value: ?[]const u8 = null };
const Mutation = struct { id: usize, remove: bool = false, attributes: []const Change = &.{} };
pub const Input = struct { nodes: []const Node = &.{}, mode: enum { sanitize, math_tree, visual_tree } = .sanitize };
fn in(value: []const u8, options: []const []const u8) bool {
    for (options) |option| {
        if (eq(u8, value, option)) return true;
    }
    return false;
}
fn textAlign(style: []const u8) bool {
    var value = std.mem.trim(u8, style, " \t\r\n\x0c");
    if (std.mem.endsWith(u8, value, ";")) value = std.mem.trimEnd(u8, value[0 .. value.len - 1], " \t\r\n\x0c");
    const colon = std.mem.indexOfScalar(u8, value, ':') orelse return false;
    if (!std.ascii.eqlIgnoreCase(std.mem.trim(u8, value[0..colon], " \t\r\n\x0c"), "text-align")) return false;
    const alignment = std.mem.trim(u8, value[colon + 1 ..], " \t\r\n\x0c");
    return std.ascii.eqlIgnoreCase(alignment, "left") or std.ascii.eqlIgnoreCase(alignment, "center") or std.ascii.eqlIgnoreCase(alignment, "right");
}
fn raster(raw: []const u8) bool {
    const semicolon = std.mem.indexOfScalar(u8, raw, ';') orelse return false;
    const prefix = raw[0..semicolon];
    for ([_][]const u8{ "data:image/png", "data:image/gif", "data:image/jpg", "data:image/jpeg", "data:image/webp" }) |v| {
        if (std.ascii.eqlIgnoreCase(prefix, v)) return true;
    }
    return false;
}
pub fn validate(allocator: std.mem.Allocator, input: Input) ![]u8 {
    const nodes = input.nodes;
    if (nodes.len > 100000) return error.TooLarge;
    var arena = std.heap.ArenaAllocator.init(allocator);
    defer arena.deinit();
    const a = arena.allocator();
    const infos = try a.alloc(Info, nodes.len);
    @memset(infos, .{});
    for (nodes, 0..) |node, i| {
        if (node.attributes.len > 256 or node.parent < -1 or node.parent >= @as(i64, @intCast(i))) return error.InvalidTree;
        if (node.parent >= 0) {
            const parent: usize = @intCast(node.parent);
            if (nodes[parent].kind != 1) return error.InvalidTree;
            infos[i].depth = infos[parent].depth + 1;
            if (infos[i].depth > 256) return error.TooDeep;
            if (infos[parent].last) |last| infos[last].next = i else infos[parent].first = i;
            infos[parent].last = i;
            infos[parent].count += 1;
            if (node.kind == 1) infos[parent].elements += 1;
        }
    }
    var index = nodes.len;
    while (index > 0) {
        index -= 1;
        const n = nodes[index];
        const info = &infos[index];
        if (n.kind != 1) continue;
        var all_math = true;
        var all_visual = true;
        var all_diagram = true;
        var children = info.first;
        while (children) |child| : (children = infos[child].next) {
            all_math = all_math and infos[child].math_desc;
            all_visual = all_visual and nodes[child].kind == 1 and infos[child].visual_desc;
            all_diagram = all_diagram and (infos[child].diagram_desc or nodes[child].kind == 3);
            const c = infos[child];
            info.diagram_scope = info.diagram_scope and c.diagram_scope and (info.diagram_ids & c.diagram_ids) == 0;
            if (c.diagram_prefix) |prefix| {
                if (info.diagram_prefix) |previous| {
                    if (!eq(u8, prefix, previous)) info.diagram_scope = false;
                } else info.diagram_prefix = prefix;
            }
            info.diagram_ids |= c.diagram_ids;
            info.diagram_refs |= c.diagram_refs;
        }
        info.math_desc = all_math and math.mathElement(n.element(false));
        info.math_root = all_math and math.mathElement(n.element(true));
        const id = diagram.marker(diagram.attr(n.attributes, "id"));
        const ref = diagram.reference(diagram.attr(n.attributes, "marker-end"));
        for ([_]?diagram.Marker{ id, ref }, 0..) |candidate, kind| if (candidate) |value| {
            if (info.diagram_prefix) |prefix| {
                if (!eq(u8, prefix, value.prefix)) info.diagram_scope = false;
            } else info.diagram_prefix = value.prefix;
            if (kind == 0) {
                if ((info.diagram_ids & value.mask) != 0) info.diagram_scope = false;
                info.diagram_ids |= value.mask;
            } else info.diagram_refs |= value.mask;
        };
        const metadata_text = !in(n.name, &.{ "title", "desc" }) or info.elements == 0;
        info.diagram_desc = all_diagram and info.diagram_scope and metadata_text and diagram.svgElement(n.diagramElement(false));
        info.diagram_root = all_diagram and info.diagram_scope and metadata_text and (info.diagram_refs & ~info.diagram_ids) == 0 and diagram.svgElement(n.diagramElement(true));
        var shape = all_visual;
        if (n.has("zig-math-glyph")) {
            shape = info.count > 0;
            children = info.first;
            while (children) |child| : (children = infos[child].next) shape = shape and nodes[child].kind == 3 and math.glyph(nodes[child].text);
        }
        if (n.has("zig-math-kern") or n.has("zig-math-rule") or n.has("zig-math-anchor")) shape = shape and info.count == 0;
        if (n.has("zig-math-shift") or n.has("zig-math-position") or n.has("zig-math-hbox") or n.has("zig-math-scope")) shape = shape and info.elements == 1;
        if (n.has("zig-math-hbox")) shape = shape and info.first != null and nodes[info.first.?].has("zig-math-hlist");
        if (n.has("zig-math-hlist")) shape = shape and info.first != null and nodes[info.first.?].has("zig-math-anchor");
        if (n.has("zig-math-baseline")) shape = shape and info.elements == 2 and info.first != null and nodes[info.first.?].has("zig-math-anchor");
        info.visual_desc = shape and math.visualElement(n.element(false));
        info.visual_root = shape and info.elements == 1 and math.visualElement(n.element(true));
        if (eq(u8, n.name, "span") and eq(u8, n.namespace, math.html_ns) and n.attributes.len == 1 and eq(u8, math.attr(n.attributes, "class"), "zig-math-composite") and info.count == 2 and info.elements == 2) {
            const visual = info.first.?;
            const semantic = infos[visual].next.?;
            info.composite = infos[visual].visual_root and infos[semantic].math_root and nodes[visual].has(if (eq(u8, math.attr(nodes[semantic].attributes, "display"), "block")) "zig-math-display" else "zig-math-inline");
        }
    }
    if (input.mode != .sanitize) {
        const valid = nodes.len != 0 and (if (input.mode == .math_tree) infos[0].math_root else infos[0].composite);
        return std.json.Stringify.valueAlloc(allocator, valid, .{});
    }
    // Local fragment references use the document's ID table even inside an
    // SVG. Reject every root in a collision so source order cannot let forged
    // raw markup capture another diagram's markers.
    var namespaces: std.StringHashMapUnmanaged(usize) = .empty;
    for (infos, 0..) |*info, i| {
        if (!info.diagram_root) continue;
        if (info.diagram_prefix) |prefix| {
            const entry = try namespaces.getOrPut(a, prefix);
            if (entry.found_existing) {
                infos[entry.value_ptr.*].diagram_root = false;
                info.diagram_root = false;
            } else entry.value_ptr.* = i;
        }
    }
    var mutations: std.ArrayList(Mutation) = .empty;
    for (nodes, infos, 0..) |node, *info, i| {
        if (node.parent >= 0) {
            const parent = infos[@intCast(node.parent)];
            if (parent.removed) {
                info.removed = true;
                continue;
            }
            info.in_composite = parent.in_composite or parent.composite;
            info.in_diagram = parent.in_diagram or parent.diagram_root;
        }
        if (node.kind != 1) continue;
        if ((node.has("zig-math-composite") and !info.composite) or (eq(u8, node.name, "math") and !info.math_root) or
            (!info.in_diagram and !info.diagram_root and in(node.name, &.{ "script", "style", "iframe", "frame", "frameset", "object", "embed", "applet", "base", "meta", "link", "form", "svg", "audio", "video", "source", "track" })) or
            (info.in_diagram and !diagram.svgElement(node.diagramElement(false))) or
            (eq(u8, node.name, "svg") and !info.diagram_root and !info.in_diagram) or
            (eq(u8, node.namespace, math.html_ns) and eq(u8, node.name, "input") and !(eq(u8, node.inputType, "checkbox") and node.disabled)))
        {
            info.removed = true;
            try mutations.append(a, .{ .id = i, .remove = true });
            continue;
        }
        var changes: std.ArrayList(Change) = .empty;
        if (!info.in_diagram and !info.diagram_root) {
            for (node.attributes) |pair| {
                const name = pair[0];
                // HTML parsing canonicalizes ordinary attribute names. Foreign names
                // are compared case-insensitively for event-handler removal below.
                const lower = try std.ascii.allocLowerString(a, name);
                if ((eq(u8, lower, "id") and std.mem.startsWith(u8, pair[1], diagram.id_prefix)) or std.mem.startsWith(u8, lower, "on") or in(lower, &.{ "srcdoc", "formaction", "xlink:href", "srcset", "ping", "autofocus", "contenteditable" }) or
                    (eq(u8, lower, "style") and !(info.in_composite and math.visualElement(node.element(node.has("zig-math-html")))) and !textAlign(pair[1]))) try changes.append(a, .{ .name = name });
            }
        }
        const link = eq(u8, node.namespace, math.html_ns) and eq(u8, node.name, "a");
        const image = eq(u8, node.namespace, math.html_ns) and eq(u8, node.name, "img");
        if (link or image) {
            const name = if (link) "href" else "src";
            const raw = math.attr(node.attributes, name);
            if (raw.len != 0 and !(link and raw[0] == '#')) {
                const safe = node.url.valid and (in(node.url.protocol, &.{ "http:", "https:", "file:" }) or (link and in(node.url.protocol, &.{ "mailto:", "tel:" })) or (image and raster(raw)));
                if (!safe) try changes.append(a, .{ .name = name }) else {
                    if (!std.mem.startsWith(u8, raw, "data:")) try changes.append(a, .{ .name = name, .value = node.url.href });
                    if (link and node.url.crossOrigin) {
                        try changes.append(a, .{ .name = "target", .value = "_blank" });
                        try changes.append(a, .{ .name = "rel", .value = "noopener noreferrer" });
                    }
                }
            }
        }
        if (changes.items.len != 0) try mutations.append(a, .{ .id = i, .attributes = changes.items });
    }
    return std.json.Stringify.valueAlloc(allocator, mutations.items, .{});
}
test "hostile trees are removed and dangerous links lose their URL" {
    const result = try validate(std.testing.allocator, .{ .nodes = &.{
        .{ .name = "script", .namespace = math.html_ns },
        .{ .name = "a", .namespace = math.html_ns, .attributes = &.{ .{ "href", "javascript:x" }, .{ "onclick", "x" } }, .url = .{ .valid = true, .protocol = "javascript:" } },
    } });
    defer std.testing.allocator.free(result);
    try std.testing.expect(std.mem.indexOf(u8, result, "\"remove\":true") != null);
    try std.testing.expect(std.mem.indexOf(u8, result, "\"name\":\"href\",\"value\":null") != null);
}
test "invalid parent references fail closed" {
    try std.testing.expectError(error.InvalidTree, validate(std.testing.allocator, .{ .nodes = &.{.{ .parent = 0 }} }));
}

test "separate SVG roots cannot share a document marker namespace" {
    const a = std.testing.allocator;
    const result = try validate(a, .{ .nodes = &.{
        .{ .name = "svg", .namespace = diagram.svg_ns, .attributes = &.{.{ "class", "zig-diagram-svg" }} },
        .{ .parent = 0, .name = "defs", .namespace = diagram.svg_ns },
        .{ .parent = 1, .name = "marker", .namespace = diagram.svg_ns, .attributes = &.{.{ "id", "zig-md-diagram:1-arrow" }} },
        .{ .name = "svg", .namespace = diagram.svg_ns, .attributes = &.{.{ "class", "zig-diagram-svg" }} },
        .{ .parent = 3, .name = "defs", .namespace = diagram.svg_ns },
        .{ .parent = 4, .name = "marker", .namespace = diagram.svg_ns, .attributes = &.{.{ "id", "zig-md-diagram:1-arrow" }} },
        .{ .name = "svg", .namespace = diagram.svg_ns, .attributes = &.{.{ "class", "zig-diagram-svg" }} },
        .{ .parent = 6, .name = "defs", .namespace = diagram.svg_ns },
        .{ .parent = 7, .name = "marker", .namespace = diagram.svg_ns, .attributes = &.{.{ "id", "zig-md-diagram:1-arrow" }} },
        .{ .name = "svg", .namespace = diagram.svg_ns, .attributes = &.{.{ "class", "zig-diagram-svg" }} },
        .{ .parent = 9, .name = "defs", .namespace = diagram.svg_ns },
        .{ .parent = 10, .name = "marker", .namespace = diagram.svg_ns, .attributes = &.{.{ "id", "zig-md-diagram:2-arrow" }} },
    } });
    defer a.free(result);
    const changes = try std.json.parseFromSlice([]const Mutation, a, result, .{});
    defer changes.deinit();
    try std.testing.expectEqual(@as(usize, 3), changes.value.len);
    for (changes.value, [_]usize{ 0, 3, 6 }) |change, id| {
        try std.testing.expectEqual(id, change.id);
        try std.testing.expect(change.remove);
    }
}
