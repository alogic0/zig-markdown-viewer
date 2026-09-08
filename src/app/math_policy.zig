const std = @import("std");
pub const html_ns = "http://www.w3.org/1999/xhtml";
pub const math_ns = "http://www.w3.org/1998/Math/MathML";
pub const Attribute = [2][]const u8;
pub const Element = struct { name: []const u8, namespace: []const u8, attributes: []const Attribute = &.{}, root: bool = false };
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
    for (attributes, 0..) |pair, i| for (attributes[0..i]) |previous| {
        if (eq(pair[0], previous[0])) return false;
    };
    return true;
}
pub fn mathElement(e: Element) bool {
    const a = e.attributes;
    if (!eq(e.namespace, math_ns) or !one(e.name, &.{ "math", "mrow", "mi", "mn", "mo", "mtext", "mspace", "mfrac", "msqrt", "mroot", "msub", "msup", "msubsup", "munder", "mover", "munderover", "mstyle", "mtable", "mtr", "mtd" }) or !unique(a)) return false;
    if (e.root) return eq(e.name, "math") and a.len == 2 and eq(attr(a, "class"), "zig-math") and one(attr(a, "display"), &.{ "inline", "block" });
    if (eq(e.name, "mspace")) return a.len == 1 and one(attr(a, "width"), &.{ "-0.1667em", "0.1667em", "0.2222em", "0.2778em", "0.3333em", "1em", "2em" });
    if (eq(e.name, "mstyle")) {
        if (a.len == 1) return one(attr(a, "mathsize"), &.{ "0.5em", "0.7em", "0.8em", "0.85em", "1em", "1.2em", "1.44em", "1.73em", "2.07em", "2.49em" }) or one(attr(a, "mathcolor"), &.{ "black", "white", "red", "green", "blue", "cyan", "magenta", "yellow", "gray", "orange", "purple", "brown" });
        if (a.len != 2) return false;
        return (eq(attr(a, "displaystyle"), "true") and eq(attr(a, "scriptlevel"), "0")) or (eq(attr(a, "displaystyle"), "false") and one(attr(a, "scriptlevel"), &.{ "0", "1", "2" }));
    }
    if (a.len == 0) return true;
    if (a.len != 1) return false;
    if (eq(e.name, "mtd")) return one(attr(a, "columnalign"), &.{ "right", "left" });
    if (eq(e.name, "mtable")) {
        var tokens = std.mem.splitScalar(u8, attr(a, "columnlines"), ' ');
        var count: usize = 0;
        var solid = false;
        while (tokens.next()) |token| {
            count += 1;
            if (!one(token, &.{ "solid", "none" }) or count > 63) return false;
            solid = solid or eq(token, "solid");
        }
        return solid;
    }
    if (eq(e.name, "mi")) return eq(attr(a, "mathvariant"), "normal");
    if (eq(e.name, "mfrac")) return one(attr(a, "displaystyle"), &.{ "true", "false" }) or eq(attr(a, "linethickness"), "0");
    if (eq(e.name, "mover")) return eq(attr(a, "accent"), "true");
    if (eq(e.name, "munder")) return eq(attr(a, "accentunder"), "true");
    if (eq(e.name, "mo")) return eq(attr(a, "stretchy"), "true");
    return false;
}
const classes = [_][]const u8{
    "zig-math-html",
    "zig-math-inline",
    "zig-math-display",
    "zig-math-list",
    "zig-math-hbox",
    "zig-math-hlist",
    "zig-math-vlist",
    "zig-math-glyph",
    "zig-math-kern",
    "zig-math-rule",
    "zig-math-overlap",
    "zig-math-shift",
    "zig-math-position",
    "zig-math-anchor",
    "zig-math-baseline",
    "zig-math-delimiter",
    "zig-math-delimiter-vertical",
    "zig-math-delimiter-horizontal",
    "zig-math-assembled",
    "zig-math-scope",
    "zig-math-text",
    "zig-math-alpha-roman",
    "zig-math-alpha-bold",
    "zig-math-alpha-italic",
    "zig-math-alpha-sans_serif",
    "zig-math-alpha-monospace",
    "zig-math-alpha-double_struck",
    "zig-math-alpha-script",
    "zig-math-alpha-fraktur",
    "zig-math-style-display",
    "zig-math-style-text",
    "zig-math-style-script",
    "zig-math-style-script_script",
    "zig-math-size-tiny",
    "zig-math-size-script",
    "zig-math-size-footnote",
    "zig-math-size-small",
    "zig-math-size-normal",
    "zig-math-size-large",
    "zig-math-size-large_2",
    "zig-math-size-large_3",
    "zig-math-size-huge",
    "zig-math-size-huge_2",
    "zig-math-color-black",
    "zig-math-color-white",
    "zig-math-color-red",
    "zig-math-color-green",
    "zig-math-color-blue",
    "zig-math-color-cyan",
    "zig-math-color-magenta",
    "zig-math-color-yellow",
    "zig-math-color-gray",
    "zig-math-color-orange",
    "zig-math-color-purple",
    "zig-math-color-brown",
};
const Tokens = struct {
    values: [64][]const u8 = undefined,
    len: usize = 0,
    fn has(self: Tokens, name: []const u8) bool {
        return one(name, self.values[0..self.len]);
    }
    fn add(self: *Tokens, name: []const u8) bool {
        if (self.len == self.values.len or self.has(name)) return false;
        self.values[self.len] = name;
        self.len += 1;
        return true;
    }
    fn keys(self: Tokens, names: []const []const u8) bool {
        if (self.len != names.len) return false;
        for (names) |name| {
            if (!self.has(name)) return false;
        }
        return true;
    }
};
fn dimension(value: []const u8) bool {
    if (!std.mem.endsWith(u8, value, "em")) return false;
    var number = value[0 .. value.len - 2];
    if (std.mem.startsWith(u8, number, "-")) number = number[1..];
    var pieces = std.mem.splitScalar(u8, number, '.');
    const integer = pieces.next().?;
    if (integer.len == 0 or (integer.len > 1 and integer[0] == '0')) return false;
    for (integer) |c| {
        if (!std.ascii.isDigit(c)) return false;
    }
    if (pieces.next()) |fraction| {
        if (fraction.len == 0 or fraction.len > 6 or pieces.next() != null) return false;
        for (fraction) |c| {
            if (!std.ascii.isDigit(c)) return false;
        }
    }
    return true;
}
pub fn visualElement(e: Element) bool {
    if (!eq(e.name, "span") or !eq(e.namespace, html_ns) or !unique(e.attributes)) return false;
    var tokens: Tokens = .{};
    var it = std.mem.splitScalar(u8, attr(e.attributes, "class"), ' ');
    while (it.next()) |token| {
        if (!one(token, &classes) or !tokens.add(token)) return false;
    }
    const a = e.attributes;
    if (e.root) return a.len == 2 and eq(attr(a, "aria-hidden"), "true") and tokens.len == 2 and tokens.has("zig-math-html") and (tokens.has("zig-math-inline") != tokens.has("zig-math-display"));
    for (a) |pair| {
        if (!one(pair[0], &.{ "class", "style" })) return false;
    }
    if (a.len == 1) {
        if (!tokens.has("zig-math-scope") or tokens.len != 2) return false;
        for (tokens.values[0..tokens.len]) |token| {
            if (eq(token, "zig-math-text") or std.mem.startsWith(u8, token, "zig-math-alpha-") or std.mem.startsWith(u8, token, "zig-math-style-") or std.mem.startsWith(u8, token, "zig-math-size-") or std.mem.startsWith(u8, token, "zig-math-color-")) return true;
        }
        return false;
    }
    var style: Tokens = .{};
    var text = attr(a, "style");
    if (std.mem.endsWith(u8, text, ";")) text = text[0 .. text.len - 1];
    var declarations = std.mem.splitScalar(u8, text, ';');
    while (declarations.next()) |declaration| {
        const colon = std.mem.indexOfScalar(u8, declaration, ':') orelse return false;
        const key = declaration[0..colon];
        if (!one(key, &.{ "width", "height", "vertical-align", "font-size", "left", "top" }) or !style.add(key) or !dimension(declaration[colon + 1 ..])) return false;
    }
    if (tokens.has("zig-math-kern")) return tokens.len == 1 and style.keys(&.{"width"});
    if (tokens.has("zig-math-position")) return tokens.len == 1 and (style.keys(&.{"top"}) or style.keys(&.{ "left", "top" }));
    if (tokens.has("zig-math-anchor")) return tokens.len == 1 and style.keys(&.{"height"});
    if (tokens.has("zig-math-baseline")) return tokens.len == 1 and style.keys(&.{ "width", "height" });
    if (tokens.has("zig-math-glyph")) return tokens.len == 1 and style.keys(&.{ "font-size", "width", "height", "vertical-align" });
    if (!style.keys(&.{ "width", "height", "vertical-align" })) return false;
    if (tokens.has("zig-math-delimiter")) return (tokens.has("zig-math-delimiter-vertical") != tokens.has("zig-math-delimiter-horizontal")) and tokens.len == @as(usize, if (tokens.has("zig-math-assembled")) 3 else 2);
    if (tokens.has("zig-math-list")) return tokens.len == 2 and (tokens.has("zig-math-hlist") or tokens.has("zig-math-vlist") or tokens.has("zig-math-overlap"));
    return tokens.len == 1 and (tokens.has("zig-math-shift") or tokens.has("zig-math-hbox") or tokens.has("zig-math-rule"));
}
pub fn glyph(value: []const u8) bool {
    if (value.len == 0) return false;
    const view = std.unicode.Utf8View.init(value) catch return false;
    var it = view.iterator();
    const ranges = [_][2]u21{ .{ 0x0020, 0x007e }, .{ 0x00a0, 0x017f }, .{ 0x0300, 0x03ff }, .{ 0x2000, 0x206f }, .{ 0x2070, 0x209f }, .{ 0x20d0, 0x20ff }, .{ 0x2100, 0x214f }, .{ 0x2190, 0x23ff }, .{ 0x25a0, 0x25ff }, .{ 0x27c0, 0x27ef }, .{ 0x2980, 0x2aff }, .{ 0x1d400, 0x1d7ff }, .{ 0xf0000, 0xffffd } };
    while (it.nextCodepoint()) |cp| {
        var valid = false;
        for (ranges) |range| {
            if (cp >= range[0] and cp <= range[1]) {
                valid = true;
                break;
            }
        }
        if (!valid) return false;
    }
    return true;
}
test "canonical math policy rejects injected attributes and dimensions" {
    try std.testing.expect(mathElement(.{ .name = "mi", .namespace = math_ns }));
    try std.testing.expect(!mathElement(.{ .name = "mi", .namespace = math_ns, .attributes = &.{.{ "onclick", "x" }} }));
    try std.testing.expect(dimension("-0.123456em"));
    try std.testing.expect(!dimension("01em"));
    try std.testing.expect(!dimension("1.1234567em"));
    try std.testing.expect(glyph("𝑥+α"));
    try std.testing.expect(!glyph("🐱"));
}
