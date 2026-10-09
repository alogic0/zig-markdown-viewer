//! SVG Sanitization Policy for diagrams.
//! Enforces strict tag and attribute allowlists, forbidding active content (scripts, event handlers, foreignObject).
const std = @import("std");

pub const svg_ns = "http://www.w3.org/2000/svg";
pub const Attribute = [2][]const u8;
pub const Element = struct {
    name: []const u8,
    namespace: []const u8 = "",
    attributes: []const Attribute = &.{},
    root: bool = false,
};

fn eq(a: []const u8, b: []const u8) bool {
    return std.mem.eql(u8, a, b);
}

fn one(value: []const u8, options: []const []const u8) bool {
    for (options) |option| {
        if (eq(value, option)) return true;
    }
    return false;
}

pub fn attr(attributes: []const Attribute, name: []const u8) []const u8 {
    for (attributes) |pair| {
        if (eq(pair[0], name)) return pair[1];
    }
    return "";
}

fn unique(attributes: []const Attribute) bool {
    for (attributes, 0..) |pair, i| {
        for (attributes[0..i]) |previous| {
            if (eq(pair[0], previous[0])) return false;
        }
    }
    return true;
}

pub fn svgElement(e: Element) bool {
    const a = e.attributes;
    if (!one(e.name, &.{
        "svg",
        "defs",
        "marker",
        "g",
        "rect",
        "circle",
        "polygon",
        "line",
        "path",
        "text",
        "tspan",
    }) or !unique(a)) return false;

    // Root <svg> element must have class zig-diagram-svg
    if (e.root) {
        if (!eq(e.name, "svg")) return false;
        const class_name = attr(a, "class");
        if (std.mem.indexOf(u8, class_name, "zig-diagram-svg") == null) return false;
    }

    // Verify all attributes against strict allowlist
    for (a) |pair| {
        const name = pair[0];
        // Forbid all event handlers (onclick, onload, etc.)
        if (std.mem.startsWith(u8, name, "on")) return false;

        // Forbid href / xlink:href / data / javascript URIs
        if (eq(name, "href") or eq(name, "xlink:href") or eq(name, "src")) return false;

        if (!one(name, &.{
            "xmlns",
            "class",
            "viewBox",
            "width",
            "height",
            "id",
            "refX",
            "refY",
            "markerWidth",
            "markerHeight",
            "orient",
            "fill",
            "stroke",
            "stroke-width",
            "x",
            "y",
            "x1",
            "y1",
            "x2",
            "y2",
            "rx",
            "ry",
            "cx",
            "cy",
            "r",
            "points",
            "d",
            "text-anchor",
            "stroke-dasharray",
            "marker-end",
            "dy",
        })) return false;
    }

    return true;
}

test "svgElement allows valid diagram elements" {
    try std.testing.expect(svgElement(.{
        .name = "svg",
        .root = true,
        .attributes = &.{
            .{ "xmlns", "http://www.w3.org/2000/svg" },
            .{ "class", "zig-diagram-svg" },
            .{ "viewBox", "0 0 100 100" },
        },
    }));

    try std.testing.expect(svgElement(.{
        .name = "rect",
        .root = false,
        .attributes = &.{
            .{ "x", "10" },
            .{ "y", "10" },
            .{ "width", "50" },
            .{ "height", "30" },
            .{ "class", "zig-diagram-node-box" },
        },
    }));
}

test "svgElement rejects malicious or active tags" {
    // Rejects script
    try std.testing.expect(!svgElement(.{
        .name = "script",
        .root = false,
        .attributes = &.{},
    }));

    // Rejects foreignObject
    try std.testing.expect(!svgElement(.{
        .name = "foreignObject",
        .root = false,
        .attributes = &.{},
    }));

    // Rejects onload
    try std.testing.expect(!svgElement(.{
        .name = "svg",
        .root = true,
        .attributes = &.{
            .{ "class", "zig-diagram-svg" },
            .{ "onload", "alert(1)" },
        },
    }));
}
