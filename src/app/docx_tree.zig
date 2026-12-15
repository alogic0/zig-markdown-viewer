//! W1 is a preorder snapshot of inert DOM nodes. UTF-8 fields are separated
//! by NUL. A text node is '#' and its data. Elements carry tag, ID, the
//! tag-specific browser properties below, then children and an empty field.
//! The final empty field closes the fragment. No native layout crosses Wasm.
const std = @import("std");
const eql = std.mem.eql;
const Allocator = std.mem.Allocator;
const Error = error{InvalidDocxFrame} || Allocator.Error;

pub const Tag = enum {
    other,
    text,
    P,
    H1,
    H2,
    H3,
    H4,
    H5,
    H6,
    PRE,
    BLOCKQUOTE,
    OL,
    UL,
    TABLE,
    DIV,
    MAIN,
    HEADER,
    FOOTER,
    NAV,
    ASIDE,
    SECTION,
    ARTICLE,
    ADDRESS,
    DETAILS,
    SUMMARY,
    HR,
    DL,
    DT,
    DD,
    FIGURE,
    FIGCAPTION,
    LI,
    CAPTION,
    TR,
    TH,
    TD,
    BR,
    IMG,
    INPUT,
    STRONG,
    B,
    EM,
    I,
    DEL,
    S,
    STRIKE,
    CODE,
    KBD,
    SAMP,
    U,
    SUP,
    SUB,
    A,

    pub fn block(self: Tag) bool {
        return switch (self) {
            .P, .H1, .H2, .H3, .H4, .H5, .H6, .PRE, .BLOCKQUOTE, .OL, .UL, .TABLE, .DIV, .MAIN, .HEADER, .FOOTER, .NAV, .ASIDE, .SECTION, .ARTICLE, .ADDRESS, .DETAILS, .SUMMARY, .HR, .DL, .DT, .DD, .FIGURE, .FIGCAPTION => true,
            else => false,
        };
    }
};

pub const Node = struct {
    tag: Tag,
    next: ?*Node = null,
    first: ?*Node = null,
    bookmark: ?u32 = null,
    text: []const u8 = "",
    url: []const u8 = "",
    number: ?i32 = null,
    flag: bool = false, // reversed list, or the first row in a table section
    width: u16 = 1,
    height: u16 = 1,
};

pub const Bookmarks = std.StringHashMapUnmanaged(u32);

pub fn parse(allocator: Allocator, frame: []const u8, bookmarks: *Bookmarks) Error!?*Node {
    if (!std.unicode.utf8ValidateSlice(frame)) return error.InvalidDocxFrame;
    var reader: Reader = .{ .allocator = allocator, .bookmarks = bookmarks, .fields = std.mem.splitScalar(u8, frame, 0) };
    if (!eql(u8, try reader.field(), "W1")) return error.InvalidDocxFrame;
    const nodes = try reader.children(0);
    if (reader.fields.next() != null) return error.InvalidDocxFrame;
    return nodes;
}

const Reader = struct {
    allocator: Allocator,
    bookmarks: *Bookmarks,
    fields: std.mem.SplitIterator(u8, .scalar),
    count: usize = 0,

    fn field(self: *Reader) Error![]const u8 {
        return self.fields.next() orelse error.InvalidDocxFrame;
    }
    fn flag(self: *Reader) Error!bool {
        const value = try self.field();
        if (eql(u8, value, "0")) return false;
        if (eql(u8, value, "1")) return true;
        return error.InvalidDocxFrame;
    }
    fn children(self: *Reader, depth: usize) Error!?*Node {
        var first: ?*Node = null;
        var dest = &first;
        while (true) {
            const name = try self.field();
            if (name.len == 0) return first;
            self.count += 1;
            if (self.count > 100000 or depth > 256) return error.InvalidDocxFrame;
            const node = try self.allocator.create(Node);
            dest.* = node;
            dest = &node.next;
            if (eql(u8, name, "#")) {
                node.* = .{ .tag = .text, .text = try self.field() };
                continue;
            }
            // Ignore foreign, case-sensitive element names such as SVG text.
            node.* = .{ .tag = if (std.ascii.isUpper(name[0])) std.meta.stringToEnum(Tag, name) orelse .other else .other };
            const id = try self.field();
            if (id.len > 0) {
                const result = try self.bookmarks.getOrPut(self.allocator, id);
                if (!result.found_existing) {
                    node.bookmark = self.bookmarks.count() - 1;
                    result.value_ptr.* = node.bookmark.?;
                }
            }
            switch (node.tag) {
                .A, .IMG => {
                    node.url = try self.field();
                    node.text = try self.field();
                },
                .PRE => node.text = try self.field(),
                .INPUT => {
                    const checked = try self.field();
                    node.text = if (eql(u8, checked, "1")) "☑" else if (eql(u8, checked, "0")) "☐" else if (checked.len == 0) "" else return error.InvalidDocxFrame;
                },
                .OL, .LI => {
                    const number = try self.field();
                    if (number.len > 0) node.number = std.fmt.parseInt(i32, number, 10) catch return error.InvalidDocxFrame;
                    if (node.tag == .OL) node.flag = try self.flag();
                },
                .TR => node.flag = try self.flag(),
                .TD, .TH => {
                    node.width = std.fmt.parseInt(u16, try self.field(), 10) catch return error.InvalidDocxFrame;
                    node.height = std.fmt.parseInt(u16, try self.field(), 10) catch return error.InvalidDocxFrame;
                    if (node.width == 0) return error.InvalidDocxFrame;
                    const alignment = try self.field();
                    if (eql(u8, alignment, "left") or eql(u8, alignment, "center") or eql(u8, alignment, "right")) node.text = alignment;
                },
                else => {},
            }
            node.first = try self.children(depth + 1);
            switch (node.tag) {
                .TABLE, .TR => {
                    var child = node.first;
                    while (child) |c| : (child = c.next) {
                        if (node.tag == .TR) {
                            if (c.tag != .TD and c.tag != .TH) return error.InvalidDocxFrame;
                        } else if (c.tag != .TR and !(c.tag == .CAPTION and c == node.first)) return error.InvalidDocxFrame;
                    }
                },
                .PRE, .BR, .INPUT, .IMG => if (node.first != null) return error.InvalidDocxFrame,
                else => {},
            }
        }
    }
};
