const std = @import("std");
pub const Document = struct { url: []const u8, title: []const u8, visitedAt: f64 };

fn field(value: std.json.Value, name: []const u8) std.json.Value {
    return if (value == .object) value.object.get(name) orelse .null else .null;
}
fn document(value: std.json.Value) ?Document {
    const url = field(value, "url");
    const title = field(value, "title");
    const time = field(value, "visitedAt");
    if (url != .string or title != .string or url.string.len > 16384 or title.string.len > 8192) return null;
    if (!std.mem.startsWith(u8, url.string, "file:") and !std.mem.startsWith(u8, url.string, "https:") and
        !std.mem.startsWith(u8, url.string, "http:")) return null;
    const timestamp: f64 = switch (time) {
        .integer => @floatFromInt(time.integer),
        .float => time.float,
        else => return null,
    };
    if (!std.math.isFinite(timestamp) or timestamp < 0) return null;
    return .{ .url = url.string, .title = title.string, .visitedAt = timestamp };
}
fn newer(_: void, a: Document, b: Document) bool {
    return a.visitedAt > b.visitedAt;
}

pub fn update(allocator: std.mem.Allocator, value: std.json.Value) ![]u8 {
    var documents: std.ArrayList(Document) = .empty;
    defer documents.deinit(allocator);
    if (document(field(value, "current"))) |current| {
        // A web query or fragment may carry private state. Dropping just that
        // part could reopen the wrong document. Leave existing entries alone.
        const local = std.mem.startsWith(u8, current.url, "file:");
        if (local or std.mem.indexOfAny(u8, current.url, "?#") == null)
            try documents.append(allocator, current);
    }
    const old = field(value, "documents");
    if (old == .array) for (old.array.items[0..@min(old.array.items.len, 1000)]) |item| {
        const candidate = document(item) orelse continue;
        var duplicate = false;
        for (documents.items) |existing| if (std.mem.eql(u8, existing.url, candidate.url)) {
            duplicate = true;
            break;
        };
        if (!duplicate) try documents.append(allocator, candidate);
    };
    std.sort.insertion(Document, documents.items, {}, newer);
    if (documents.items.len > 20) documents.shrinkRetainingCapacity(20);
    const query = field(value, "query");
    const keys = field(value, "keys");
    if (query == .string and query.string.len > 0 and keys == .array) {
        var count: usize = 0;
        for (documents.items) |item| {
            var matches = false;
            for (keys.array.items) |key| {
                const url = field(key, "url");
                const title_key = field(key, "titleKey");
                const url_key = field(key, "urlKey");
                if (url == .string and title_key == .string and url_key == .string and std.mem.eql(u8, url.string, item.url)) {
                    matches = std.mem.indexOf(u8, title_key.string, query.string) != null or
                        std.mem.indexOf(u8, url_key.string, query.string) != null;
                    break;
                }
            }
            if (matches) {
                documents.items[count] = item;
                count += 1;
            }
        }
        documents.shrinkRetainingCapacity(count);
    }
    return std.json.Stringify.valueAlloc(allocator, documents.items, .{});
}

test "recent updates ignore malformed entries and replace a duplicate URL" {
    const parsed = try std.json.parseFromSlice(std.json.Value, std.testing.allocator,
        \\{"current":{"url":"file:///a","title":"new","visitedAt":2},"documents":[null,{"url":"file:///a","title":"old","visitedAt":1},{"url":"javascript:x","title":"bad","visitedAt":3}]}
    , .{});
    defer parsed.deinit();
    const output = try update(std.testing.allocator, parsed.value);
    defer std.testing.allocator.free(output);
    try std.testing.expect(std.mem.indexOf(u8, output, "new") != null);
    try std.testing.expect(std.mem.indexOf(u8, output, "old") == null);
    try std.testing.expect(std.mem.indexOf(u8, output, "bad") == null);
}
