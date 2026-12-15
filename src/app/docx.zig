const std = @import("std");
const archive = @import("archive.zig");

const content_types =
    \\<?xml version="1.0" encoding="UTF-8"?>
    \\<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    \\  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    \\  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
    \\  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
    \\  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
    \\</Types>
;
const relationships =
    \\<?xml version="1.0" encoding="UTF-8"?>
    \\<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
    \\  <Relationship Id="rDocument" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
    \\</Relationships>
;

const tree = @import("docx_tree.zig");
const Grid = @import("docx_table.zig");
const Node = tree.Node;
const Writer = std.Io.Writer;
const Allocator = std.mem.Allocator;
const Error = Writer.Error || Allocator.Error || error{ DocxTooLarge, CannotMerge };
pub const max_bytes = 128 * 1024 * 1024;

const word = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const ns = " xmlns:w=\"" ++ word ++ "\" xmlns:r=\"" ++ rel ++ "\">";
const font = "<w:rFonts w:ascii=\"Courier New\" w:hAnsi=\"Courier New\"/>";

fn styles(out: *Writer) !void {
    try out.writeAll("<w:styles" ++ ns ++
        \\<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
    );
    for ([_]u8{ 36, 30, 26, 24, 22, 22 }, 0..) |size, i| {
        try out.print(
            \\<w:style w:type="paragraph" w:styleId="Heading{d}"><w:name w:val="heading {d}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="180" w:after="80"/><w:outlineLvl w:val="{d}"/></w:pPr><w:rPr><w:b/><w:sz w:val="{d}"/></w:rPr></w:style>
        , .{ i + 1, i + 1, i, size });
    }
    try out.writeAll(
        \\<w:style w:type="paragraph" w:styleId="CodeBlock"><w:name w:val="Code Block"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr>
    ++ font ++ "</w:rPr></w:style></w:styles>");
}

fn numbering(out: *Writer) !void {
    try out.writeAll("<w:numbering" ++ ns);
    for ([_][]const u8{ "bullet", "decimal" }, 0..) |format, id| {
        try out.print("<w:abstractNum w:abstractNumId=\"{d}\"><w:multiLevelType w:val=\"multilevel\"/>", .{id});
        for (0..9) |level| {
            try out.print("<w:lvl w:ilvl=\"{d}\"><w:start w:val=\"1\"/><w:numFmt w:val=\"{s}\"/><w:lvlText w:val=\"", .{ level, format });
            if (id == 0) try out.writeAll("•") else try out.print("%{d}.", .{level + 1});
            try out.print("\"/><w:lvlJc w:val=\"left\"/><w:pPr><w:ind w:left=\"{d}\" w:hanging=\"240\"/></w:pPr></w:lvl>", .{360 * (level + 1)});
        }
        try out.writeAll("</w:abstractNum>");
    }
}

// Frames contain valid UTF-8. Escape markup and replace XML 1.0 noncharacters.
fn xml(out: *Writer, bytes: []const u8) Error!void {
    var i: usize = 0;
    while (i < bytes.len) : (i += 1) {
        if (out.end > max_bytes) return error.DocxTooLarge;
        switch (bytes[i]) {
            '&' => try out.writeAll("&amp;"),
            '<' => try out.writeAll("&lt;"),
            '>' => try out.writeAll("&gt;"),
            '"' => try out.writeAll("&quot;"),
            0...8, 11, 12, 14...31 => try out.writeAll("�"),
            0xef => if (i + 2 < bytes.len and bytes[i + 1] == 0xbf and bytes[i + 2] >= 0xbe) {
                try out.writeAll("�");
                i += 2;
            } else try out.writeByte(bytes[i]),
            else => try out.writeByte(bytes[i]),
        }
    }
}

const Context = struct {
    depth: usize = 0,
    quote: usize = 0,
    bold: bool = false,
    alignment: []const u8 = "",
    item: ?*Item = null,
    const Item = struct { num: usize, level: usize, pending: bool = true };
};

const Document = struct {
    allocator: Allocator,
    body: *Writer,
    nums: *Writer,
    rels: *Writer,
    bookmarks: tree.Bookmarks = .empty,
    pending: std.ArrayList(u32) = .empty,
    links: std.StringHashMapUnmanaged(u32) = .empty,
    list_count: usize = 0,

    fn anchor(self: *Document, id: u32) Error!void {
        try self.body.print("<w:bookmarkStart w:id=\"{d}\" w:name=\"Anchor_{d}\"/><w:bookmarkEnd w:id=\"{d}\"/>", .{ id, id, id });
    }

    fn queue(self: *Document, node: *Node) Error!void {
        if (node.bookmark) |id| {
            try self.pending.append(self.allocator, id);
            node.bookmark = null;
        }
    }

    const Link = struct { node: ?*Node = null, id: u32 = 0, internal: bool = false };
    fn link(self: *Document, node: *Node) Error!Link {
        if (node.url.len == 0) return .{};
        if (node.tag == .A) {
            if (self.bookmarks.get(node.text)) |id| return .{ .node = node, .id = id, .internal = true };
        } else if (std.mem.startsWith(u8, node.url, "data:")) return .{};
        const entry = try self.links.getOrPut(self.allocator, node.url);
        if (!entry.found_existing) {
            entry.value_ptr.* = self.links.count();
            try self.rels.print("<Relationship Id=\"link{d}\" Type=\"" ++ rel ++ "/hyperlink\" Target=\"", .{entry.value_ptr.*});
            try xml(self.rels, node.url);
            try self.rels.writeAll("\" TargetMode=\"External\"/>");
        }
        return .{ .node = node, .id = entry.value_ptr.* };
    }

    fn paragraph(self: *Document, context: Context, style: []const u8) Error!void {
        const out = self.body;
        if (out.end > max_bytes) return error.DocxTooLarge;
        try out.writeAll("<w:p>");
        const item = context.item;
        const numbered = item != null and item.?.pending;
        if (numbered or style.len > 0 or context.depth + context.quote > 0 or context.alignment.len > 0) {
            try out.writeAll("<w:pPr>");
            if (style.len > 0) try out.print("<w:pStyle w:val=\"{s}\"/>", .{style});
            if (numbered) {
                try out.print("<w:numPr><w:ilvl w:val=\"{d}\"/><w:numId w:val=\"{d}\"/></w:numPr>", .{ item.?.level, item.?.num });
                item.?.pending = false;
            } else if (context.depth + context.quote > 0) {
                try out.print("<w:ind w:left=\"{d}\"/>", .{360 * (context.depth + context.quote)});
            }
            if (context.alignment.len > 0) try out.print("<w:jc w:val=\"{s}\"/>", .{context.alignment});
            try out.writeAll("</w:pPr>");
        }
        for (self.pending.items) |id| try self.anchor(id);
        self.pending.clearRetainingCapacity();
    }

    fn empty(self: *Document, context: Context) Error!void {
        try self.paragraph(context, "");
        try self.body.writeAll("</w:p>");
    }

    fn list(self: *Document, node: *Node, context: Context) Error!void {
        const ordered = node.tag == .OL;
        const level = @min(8, context.depth);
        var start: i64 = node.number orelse 1;
        if (node.flag and node.number == null) {
            start = 0;
            var child = node.first;
            while (child) |li| : (child = li.next) {
                if (li.tag == .LI) start += 1;
            }
        }
        var num: usize = 0;
        var child = node.first;
        while (child) |li| : (child = li.next) {
            if (li.tag != .LI) continue;
            if (num == 0 or (ordered and (node.flag or li.number != null))) {
                if (ordered and li.number != null) start = li.number.?;
                self.list_count += 1;
                num = self.list_count;
                try self.nums.print(
                    \\<w:num w:numId="{d}"><w:abstractNumId w:val="{d}"/><w:lvlOverride w:ilvl="{d}"><w:startOverride w:val="{d}"/></w:lvlOverride></w:num>
                , .{ num, @intFromBool(ordered), level, start });
            }
            var item: Context.Item = .{ .num = num, .level = level };
            var nested = context;
            nested.depth += 1;
            nested.item = &item;
            try self.queue(li);
            try self.blocks(li.first, nested);
            if (item.pending) try self.empty(nested);
            if (node.flag) start -= 1 else start += 1;
        }
    }

    fn table(self: *Document, node: *Node, context: Context) Error!void {
        var first = node.first orelse return;
        if (first.tag == .CAPTION) {
            try self.queue(first);
            try self.blocks(first.first, context);
            first = first.next orelse return;
        }
        const grid = try self.allocator.create(Grid);
        grid.measure(first);
        if (grid.columns == 0) return;
        const out = self.body;
        try out.writeAll("<w:tbl><w:tblPr><w:tblW w:w=\"0\" w:type=\"auto\"/><w:tblBorders>");
        for ([_][]const u8{ "top", "left", "bottom", "right", "insideH", "insideV" }) |side| {
            try out.print("<w:{s} w:val=\"single\" w:sz=\"4\" w:color=\"BFC5CA\"/>", .{side});
        }
        try out.writeAll("</w:tblBorders></w:tblPr><w:tblGrid>");
        for (0..grid.columns) |_| try out.print("<w:gridCol w:w=\"{d}\"/>", .{9000 / grid.columns});
        try out.writeAll("</w:tblGrid>");
        while (try grid.next()) |row| {
            if (out.end > max_bytes) return error.DocxTooLarge;
            try self.queue(row);
            try out.writeAll("<w:tr>");
            if (grid.header) try out.writeAll("<w:trPr><w:tblHeader/></w:trPr>");
            var col: usize = 0;
            while (col < grid.columns) {
                const slot = grid.slots[col];
                col += slot.width;
                try out.writeAll("<w:tc>");
                if (slot.width > 1 or slot.merge != .none) {
                    try out.writeAll("<w:tcPr>");
                    if (slot.width > 1) try out.print("<w:gridSpan w:val=\"{d}\"/>", .{slot.width});
                    if (slot.merge != .none) try out.print("<w:vMerge w:val=\"{s}\"/>", .{@tagName(slot.merge)});
                    try out.writeAll("</w:tcPr>");
                }
                const before = out.end;
                if (slot.cell) |cell| {
                    var nested = context;
                    nested.bold = cell.tag == .TH;
                    nested.item = null;
                    nested.alignment = cell.text;
                    try self.queue(cell);
                    try self.blocks(cell.first, nested);
                }
                if (before == out.end or std.mem.endsWith(u8, out.buffered(), "</w:tbl>")) try out.writeAll("<w:p/>");
                try out.writeAll("</w:tc>");
            }
            try out.writeAll("</w:tr>");
        }
        try out.writeAll("</w:tbl>");
    }

    fn blocks(self: *Document, first: ?*Node, context: Context) Error!void {
        var runs: Runs = .{ .doc = self, .context = context };
        var cursor = first;
        while (cursor) |node| : (cursor = node.next) {
            if (!node.tag.block()) {
                try runs.visit(node, .{ .bold = context.bold }, .{});
                continue;
            }
            try runs.flush();
            try self.queue(node);
            switch (node.tag) {
                .P, .H1, .H2, .H3, .H4, .H5, .H6 => {
                    const style: []const u8 = switch (node.tag) {
                        .H1 => "Heading1",
                        .H2 => "Heading2",
                        .H3 => "Heading3",
                        .H4 => "Heading4",
                        .H5 => "Heading5",
                        .H6 => "Heading6",
                        else => "",
                    };
                    try runs.begin(style);
                    try runs.children(node.first, .{ .bold = context.bold }, .{});
                    try runs.flush();
                },
                .PRE => {
                    try runs.begin("CodeBlock");
                    // The fence renderer supplies one terminating newline.
                    var text = node.text;
                    if (std.mem.endsWith(u8, text, "\r\n")) {
                        text = text[0 .. text.len - 2];
                    } else if (std.mem.endsWith(u8, text, "\n") or std.mem.endsWith(u8, text, "\r")) {
                        text = text[0 .. text.len - 1];
                    }
                    try runs.text(text, .{ .literal = true }, .{});
                    try runs.flush();
                },
                .OL, .UL, .TABLE => {
                    if (context.item) |item| if (item.pending) try self.empty(context);
                    if (node.tag == .TABLE) try self.table(node, context) else try self.list(node, context);
                },
                else => {
                    var nested = context;
                    if (node.tag == .BLOCKQUOTE) nested.quote += 1;
                    try self.blocks(node.first, nested);
                },
            }
        }
        try runs.flush();
    }
};

const Marks = struct {
    bold: bool = false,
    italic: bool = false,
    strike: bool = false,
    code: bool = false,
    underline: bool = false,
    literal: bool = false,
    vertical: enum { normal, superscript, subscript } = .normal,
    fn write(self: Marks, out: *Writer, linked: bool) Error!void {
        if (!linked and !self.bold and !self.italic and !self.strike and !self.code and !self.underline and self.vertical == .normal) return;
        try out.writeAll("<w:rPr>");
        if (self.code) try out.writeAll(font);
        if (self.bold) try out.writeAll("<w:b/>");
        if (self.italic) try out.writeAll("<w:i/>");
        if (self.strike) try out.writeAll("<w:strike/>");
        if (linked) try out.writeAll("<w:color w:val=\"0563C1\"/>");
        if (self.underline or linked) try out.writeAll("<w:u w:val=\"single\"/>");
        if (self.vertical != .normal) try out.print("<w:vertAlign w:val=\"{s}\"/>", .{@tagName(self.vertical)});
        try out.writeAll("</w:rPr>");
    }
};

// Adjacent inline nodes share one paragraph, a whitespace state and one
// hyperlink until the source anchor changes. Empty wrappers emit no runs.
const Runs = struct {
    doc: *Document,
    context: Context,
    started: bool = false,
    space: bool = true,
    current: Document.Link = .{},

    fn begin(self: *Runs, style: []const u8) Error!void {
        if (!self.started) try self.doc.paragraph(self.context, style);
        self.started = true;
    }
    fn flush(self: *Runs) Error!void {
        if (!self.started) return;
        try self.change(.{});
        try self.doc.body.writeAll("</w:p>");
        self.started = false;
        self.space = true;
    }
    fn change(self: *Runs, link: Document.Link) Error!void {
        if (link.node == self.current.node) return;
        const out = self.doc.body;
        if (self.current.node != null) try out.writeAll("</w:hyperlink>");
        if (link.node != null) {
            if (link.internal) try out.print("<w:hyperlink w:anchor=\"Anchor_{d}\">", .{link.id}) else try out.print("<w:hyperlink r:id=\"link{d}\">", .{link.id});
        }
        self.current = link;
    }
    fn children(self: *Runs, first: ?*Node, marks: Marks, link: Document.Link) Error!void {
        var cursor = first;
        while (cursor) |child| : (cursor = child.next) try self.visit(child, marks, link);
    }
    fn visit(self: *Runs, node: *Node, inherited: Marks, parent_link: Document.Link) Error!void {
        var marks = inherited;
        var link = parent_link;
        if (node.bookmark) |id| {
            try self.begin("");
            try self.change(.{});
            try self.doc.anchor(id);
        }
        switch (node.tag) {
            .text, .INPUT => return self.text(node.text, marks, link),
            .BR => {
                marks.literal = true;
                return self.text("\n", marks, link);
            },
            .IMG => {
                const url = if (std.mem.startsWith(u8, node.url, "data:")) "" else node.url;
                if (link.node == null) link = try self.doc.link(node);
                var label = if (node.text.len > 0) node.text else url;
                if (self.space and std.mem.startsWith(u8, label, " ")) label = label[1..];
                marks.literal = true;
                return self.text(label, marks, link);
            },
            .STRONG, .B => marks.bold = true,
            .EM, .I => marks.italic = true,
            .DEL, .S, .STRIKE => marks.strike = true,
            .CODE, .KBD, .SAMP => {
                marks.code = true;
                marks.literal = true;
            },
            .U => marks.underline = true,
            .SUP => marks.vertical = .superscript,
            .SUB => marks.vertical = .subscript,
            .A => link = try self.doc.link(node),
            else => {},
        }
        try self.children(node.first, marks, link);
    }
    fn text(self: *Runs, raw: []const u8, marks: Marks, link: Document.Link) Error!void {
        const whitespace = " \t\n\x0c\r";
        const bytes = if (!marks.literal and self.space) std.mem.trimStart(u8, raw, whitespace) else raw;
        if (bytes.len == 0) return;
        try self.begin("");
        try self.change(link);
        const out = self.doc.body;
        try out.writeAll("<w:r>");
        try marks.write(out, link.node != null);
        const open = "<w:t xml:space=\"preserve\">";
        if (!marks.literal) {
            try out.writeAll(open);
            var rest = bytes;
            while (std.mem.indexOfAny(u8, rest, whitespace)) |space| {
                try xml(out, rest[0..space]);
                try out.writeByte(' ');
                rest = std.mem.trimStart(u8, rest[space..], whitespace);
            }
            try xml(out, rest);
            try out.writeAll("</w:t>");
            self.space = rest.len == 0;
        } else {
            var rest = bytes;
            while (rest.len > 0) {
                if (out.end > max_bytes) return error.DocxTooLarge;
                const n = std.mem.indexOfAny(u8, rest, "\r\n\t") orelse rest.len;
                if (n > 0) {
                    try out.writeAll(open);
                    try xml(out, rest[0..n]);
                    try out.writeAll("</w:t>");
                }
                if (n == rest.len) break;
                try out.writeAll(if (rest[n] == '\t') "<w:tab/>" else "<w:br/>");
                rest = rest[n + @as(usize, if (std.mem.startsWith(u8, rest[n..], "\r\n")) 2 else 1) ..];
            }
            self.space = bytes[bytes.len - 1] == '\n' or bytes[bytes.len - 1] == ' ';
        }
        try out.writeAll("</w:r>");
    }
};

pub fn package(allocator: Allocator, frame: []const u8) ![]u8 {
    if (frame.len > max_bytes) return error.DocxTooLarge;
    var arena = std.heap.ArenaAllocator.init(allocator);
    defer arena.deinit();
    var body: Writer.Allocating = .init(allocator);
    defer body.deinit();
    var rels: Writer.Allocating = .init(allocator);
    defer rels.deinit();
    var nums: Writer.Allocating = .init(allocator);
    defer nums.deinit();
    var style: Writer.Allocating = .init(allocator);
    defer style.deinit();
    var doc: Document = .{ .allocator = arena.allocator(), .body = &body.writer, .rels = &rels.writer, .nums = &nums.writer };
    const nodes = try tree.parse(doc.allocator, frame, &doc.bookmarks);
    try styles(&style.writer);
    try numbering(doc.nums);
    try doc.rels.writeAll("<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">" ++
        "<Relationship Id=\"styles\" Type=\"" ++ rel ++ "/styles\" Target=\"styles.xml\"/>" ++
        "<Relationship Id=\"numbering\" Type=\"" ++ rel ++ "/numbering\" Target=\"numbering.xml\"/>");
    try doc.body.writeAll("<w:document" ++ ns ++ "<w:body>");
    const start = doc.body.end;
    try doc.blocks(nodes, .{});
    if (doc.pending.items.len > 0) try doc.empty(.{});
    if (doc.body.end == start) try doc.body.writeAll("<w:p/>");
    try doc.body.writeAll("<w:sectPr/></w:body></w:document>");
    try doc.rels.writeAll("</Relationships>");
    try doc.nums.writeAll("</w:numbering>");
    if (body.written().len + rels.written().len + nums.written().len + style.written().len + 16 > max_bytes) return error.DocxTooLarge;
    var files = [_]archive.InputFile{
        .{ .name = "[Content_Types].xml", .data = content_types },
        .{ .name = "_rels/.rels", .data = relationships },
        .{ .name = "word/_rels/document.xml.rels", .data = rels.written() },
        .{ .name = "word/document.xml", .data = body.written() },
        .{ .name = "word/numbering.xml", .data = nums.written() },
        .{ .name = "word/styles.xml", .data = style.written() },
    };
    return archive.buildArchive(allocator, &files);
}

test "editable Word XML honors whitespace and mixed styles" {
    const zip = try package(std.testing.allocator, "W1\x00P\x00\x00#\x00 A  \nB\x00STRONG\x00\x00#\x00 & C\x00\x00\x00");
    defer std.testing.allocator.free(zip);
    try std.testing.expect(std.mem.indexOf(u8, zip, "A B</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t xml:space=\"preserve\"> &amp; C") != null);
}

test "Word snapshots reject malformed fields and bound tree depth" {
    for ([_][]const u8{
        "",                                           "W1",                                     "W1\x00\x00",                        "W1\x00P\x00\x00", "W1\x00#\x00\xff\x00",
        "W1\x00TR\x00\x000\x00#\x00bad cell\x00\x00", "W1\x00TD\x00\x000\x001\x00left\x00\x00", "W1\x00OL\x00\x00oops\x001\x00\x00",
    }) |bad| {
        try std.testing.expectError(error.InvalidDocxFrame, package(std.testing.allocator, bad));
    }
    var deep: [3 + 258 * 4]u8 = @splat(0);
    @memcpy(deep[0..2], "W1");
    for (0..258) |i| deep[3 + i * 3] = 'B';
    try std.testing.expectError(error.InvalidDocxFrame, package(std.testing.allocator, &deep));
}

test "Word links resolve forward references and escape external targets" {
    const zip = try package(std.testing.allocator, "W1\x00A\x00\x00https://example.org/#n\x00n\x00#\x00jump\x00\x00" ++
        "A\x00\x00https://example.org/?a&b\x00\x00#\x00\x01<\u{ffff}\x00\x00" ++
        "P\x00n\x00#\x00destination\x00\x00");
    defer std.testing.allocator.free(zip);
    try std.testing.expect(std.mem.indexOf(u8, zip, "<w:hyperlink w:anchor=\"Anchor_0\">") != null);
    try std.testing.expect(std.mem.indexOf(u8, zip, "Target=\"https://example.org/?a&amp;b\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, zip, "�&lt;�") != null);
    try std.testing.expectEqual(1, std.mem.count(u8, zip, "TargetMode=\"External\""));
}

test "Word tables discard overlapping spans but retain cell text" {
    const zip = try package(std.testing.allocator, "W1\x00TABLE\x00\x00TR\x00\x001\x00" ++
        "TD\x00\x001\x001\x00\x00#\x00one\x00\x00" ++
        "TD\x00\x001\x002\x00\x00#\x00two\x00\x00\x00" ++
        "TR\x00\x000\x00TD\x00\x002\x001\x00\x00#\x00three\x00\x00\x00\x00");
    defer std.testing.allocator.free(zip);
    try std.testing.expectEqual(2, std.mem.count(u8, zip, "<w:tr>"));
    try std.testing.expectEqual(3, std.mem.count(u8, zip, "<w:t "));
    try std.testing.expect(std.mem.indexOf(u8, zip, "<w:vMerge") == null);
    try std.testing.expect(std.mem.indexOf(u8, zip, "<w:gridSpan") == null);
}
