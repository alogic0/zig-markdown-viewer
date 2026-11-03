//! Fixed-vocabulary inert SVG policy for the reviewed diagram engine output.
const std = @import("std");
pub const svg_ns = "http://www.w3.org/2000/svg";
pub const id_prefix = "zig-md-diagram:";
pub const Attribute = [2][]const u8;
pub const Element = struct { name: []const u8, namespace: []const u8 = "", attributes: []const Attribute = &.{}, root: bool = false };
fn eq(a: []const u8, b: []const u8) bool {
    return std.mem.eql(u8, a, b);
}
fn one(value: []const u8, values: []const []const u8) bool {
    for (values) |v| if (eq(value, v)) return true;
    return false;
}
pub fn attr(attributes: []const Attribute, name: []const u8) []const u8 {
    for (attributes) |a| if (eq(a[0], name)) return a[1];
    return "";
}
pub const Marker = struct { prefix: []const u8, mask: u8 };
pub fn marker(value: []const u8) ?Marker {
    if (!std.mem.startsWith(u8, value, id_prefix)) return null;
    const dash = std.mem.indexOfScalarPos(u8, value, id_prefix.len, '-') orelse return null;
    const ordinal = value[id_prefix.len..dash];
    if (ordinal.len == 0 or ordinal[0] == '0') return null;
    _ = std.fmt.parseInt(u32, ordinal, 10) catch return null;
    for (ordinal) |c| if (!std.ascii.isDigit(c)) return null;
    for ([_][]const u8{ "arrow", "arrow-open", "cross", "circle" }, 0..) |name, i| if (eq(value[dash + 1 ..], name)) return .{ .prefix = value[0 .. dash + 1], .mask = @as(u8, 1) << @intCast(i) };
    return null;
}
pub fn reference(value: []const u8) ?Marker {
    if (!std.mem.startsWith(u8, value, "url(#") or !std.mem.endsWith(u8, value, ")")) return null;
    return marker(value[5 .. value.len - 1]);
}
fn number(value: []const u8, positive: bool) bool {
    const parsed = std.fmt.parseFloat(f64, value) catch return false;
    return std.math.isFinite(parsed) and (!positive or parsed >= 0);
}
fn numbers(value: []const u8, nonnegative: bool, exact: ?usize) bool {
    var it = std.mem.tokenizeAny(u8, value, " ,\t\r\n");
    var count: usize = 0;
    while (it.next()) |v| {
        if (!number(v, nonnegative)) return false;
        count += 1;
    }
    return if (exact) |n| count == n else count != 0;
}
fn path(value: []const u8) bool {
    if (value.len == 0) return false;
    var cursor: usize = 0;
    while (cursor < value.len) {
        const c = value[cursor];
        if (std.ascii.isWhitespace(c) or c == ',' or std.mem.indexOfScalar(u8, "MmLlHhVvCcSsQqTtAaZz", c) != null) {
            cursor += 1;
            continue;
        }
        const start = cursor;
        while (cursor < value.len and (std.ascii.isDigit(value[cursor]) or std.mem.indexOfScalar(u8, ".+-eE", value[cursor]) != null)) cursor += 1;
        if (cursor == start or !number(value[start..cursor], false)) return false;
    }
    return true;
}
fn paint(value: []const u8) bool {
    if (one(value, &.{ "none", "currentColor" })) return true;
    if ((value.len != 4 and value.len != 7) or value[0] != '#') return false;
    for (value[1..]) |c| if (!std.ascii.isHex(c)) return false;
    return true;
}
fn class(value: []const u8) bool {
    var parts = std.mem.tokenizeAny(u8, value, " \t\r\n");
    var count: usize = 0;
    while (parts.next()) |part| {
        if (!std.mem.startsWith(u8, part, "zig-diagram-")) return false;
        for (part) |c| if (!(std.ascii.isAlphanumeric(c) or c == '-')) return false;
        count += 1;
    }
    return count > 0;
}
pub fn svgElement(e: Element) bool {
    if (!eq(e.namespace, svg_ns) or !one(e.name, &.{ "svg", "defs", "marker", "g", "rect", "circle", "polygon", "line", "path", "text", "tspan", "title", "desc" })) return false;
    if (e.root) {
        if (!eq(e.name, "svg") or !eq(attr(e.attributes, "class"), "zig-diagram-svg")) return false;
    } else if (eq(e.name, "svg")) return false;
    for (e.attributes, 0..) |a, i| {
        for (e.attributes[0..i]) |old| if (eq(old[0], a[0])) return false;
        const n = a[0];
        const v = a[1];
        const valid = if (eq(n, "xmlns")) e.root and eq(v, svg_ns) else if (eq(n, "class")) class(v) else if (eq(n, "id")) eq(e.name, "marker") and marker(v) != null else if (eq(n, "marker-end")) one(e.name, &.{ "path", "line" }) and reference(v) != null else if (eq(n, "role")) e.root and eq(v, "img") else if (eq(n, "aria-label")) e.root and v.len > 0 else if (eq(n, "viewBox")) numbers(v, false, 4) else if (eq(n, "points")) blk: {
            var it = std.mem.tokenizeAny(u8, v, " ,\t\r\n");
            var count: usize = 0;
            while (it.next()) |_| count += 1;
            break :blk count >= 6 and count % 2 == 0 and numbers(v, false, null);
        } else if (eq(n, "d")) path(v) else if (one(n, &.{ "fill", "stroke" })) paint(v) else if (eq(n, "text-anchor")) one(v, &.{ "start", "middle", "end" }) else if (eq(n, "orient")) one(v, &.{ "auto", "auto-start-reverse" }) else if (eq(n, "stroke-dasharray")) numbers(v, true, null) else if (eq(n, "dy") and std.mem.endsWith(u8, v, "em")) number(v[0 .. v.len - 2], false) else if (one(n, &.{ "width", "height", "markerWidth", "markerHeight", "stroke-width", "rx", "ry", "r" })) number(v, true) else if (one(n, &.{ "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "refX", "refY", "dy" })) number(v, false) else false;
        if (!valid) return false;
    }
    return true;
}

test "diagram policy requires SVG namespaces exact roots and inert finite values" {
    try std.testing.expect(svgElement(.{ .name = "svg", .namespace = svg_ns, .root = true, .attributes = &.{ .{ "class", "zig-diagram-svg" }, .{ "viewBox", "0 0 100 100" } } }));
    try std.testing.expect(!svgElement(.{ .name = "svg", .namespace = "http://www.w3.org/1999/xhtml", .root = true, .attributes = &.{.{ "class", "zig-diagram-svg" }} }));
    try std.testing.expect(!svgElement(.{ .name = "svg", .namespace = svg_ns, .root = true, .attributes = &.{.{ "class", "not-zig-diagram-svg" }} }));
    for ([_]Attribute{ .{ "onload", "run()" }, .{ "fill", "url(https://external.invalid/paint)" }, .{ "href", "javascript:run()" }, .{ "width", "NaN" }, .{ "width", "-1" }, .{ "style", "filter:url(https://external.invalid)" } }) |a| try std.testing.expect(!svgElement(.{ .name = "rect", .namespace = svg_ns, .attributes = &.{a} }));
    try std.testing.expect(svgElement(.{ .name = "path", .namespace = svg_ns, .attributes = &.{ .{ "d", "M 0 0 C -1.5 2 3 4 5 6" }, .{ "marker-end", "url(#zig-md-diagram:2-arrow)" } } }));
    try std.testing.expect(!svgElement(.{ .name = "path", .namespace = svg_ns, .attributes = &.{.{ "d", "M 0 0 L 1e999 0" }} }));
    try std.testing.expect(!svgElement(.{ .name = "path", .namespace = svg_ns, .attributes = &.{.{ "marker-end", "url(https://external.invalid/arrow)" }} }));
}
