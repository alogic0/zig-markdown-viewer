const std = @import("std");
const Value = std.json.Value;
fn string(v: Value, key: []const u8) []const u8 {
    if (v != .object) return "";
    const item = v.object.get(key) orelse return "";
    return if (item == .string) item.string else "";
}
fn boolean(v: Value, key: []const u8) bool {
    if (v != .object) return false;
    const item = v.object.get(key) orelse return false;
    return item == .bool and item.bool;
}
fn number(v: Value, key: []const u8) i64 {
    if (v != .object) return 0;
    const item = v.object.get(key) orelse return 0;
    return if (item == .integer and item.integer >= 0 and item.integer <= std.math.maxInt(u32)) item.integer else 0;
}
fn eq(a: []const u8, b: []const u8) bool {
    return std.mem.eql(u8, a, b);
}
pub fn safeProtocol(protocol: []const u8) bool {
    return eq(protocol, "file:") or eq(protocol, "http:") or eq(protocol, "https:");
}
pub fn cleanName(allocator: std.mem.Allocator, raw: []const u8) ![]u8 {
    var out: std.Io.Writer.Allocating = .init(allocator);
    defer out.deinit();
    var invalid = false;
    for (raw) |byte| {
        if (std.mem.indexOfScalar(u8, "\\/:*?\"<>|", byte) != null) {
            if (!invalid) try out.writer.writeByte('-');
            invalid = true;
        } else {
            try out.writer.writeByte(byte);
            invalid = false;
        }
    }
    return allocator.dupe(u8, @import("text.zig").trim(out.written()));
}
pub fn ui(allocator: std.mem.Allocator, value: Value) ![]u8 {
    const event = string(value, "event");
    if (eq(event, "file")) {
        const raw = string(value, "name");
        const fallback = string(value, "fallback");
        const source_name = if (raw.len == 0) fallback else raw;
        const cleaned = try cleanName(allocator, source_name);
        defer allocator.free(cleaned);
        const protocol = string(value, "protocol");
        const path = string(value, "pathname");
        const separator = std.mem.lastIndexOfScalar(u8, path, '/');
        const parent = if (separator) |end| path[0..@max(1, end)] else "";
        const host = string(value, "hostname");
        const directory = if (!eq(protocol, "file:")) try allocator.dupe(u8, "") else try std.fmt.allocPrint(allocator, "{s}{s}{s}", .{ if (host.len == 0) "" else "//", host, parent });
        defer allocator.free(directory);
        return std.json.Stringify.valueAlloc(allocator, .{
            .sourceUrl = if (safeProtocol(protocol)) string(value, "href") else "",
            .local = eq(protocol, "file:"),
            .sourceName = source_name,
            .directoryPath = directory,
            .fileName = if (cleaned.len == 0) fallback else cleaned,
        }, .{});
    }
    if (eq(event, "editor")) {
        const dirty = boolean(value, "dirty");
        const handle = boolean(value, "handle");
        const local = boolean(value, "local");
        const status = if (dirty) "Unsaved changes" else if (handle) "Saved locally" else if (local) string(value, "directoryPath") else "Save As required";
        const title = try std.fmt.allocPrint(allocator, "{s}{s} · Markdown Editor", .{ if (dirty) "● " else "", string(value, "name") });
        defer allocator.free(title);
        return std.json.Stringify.valueAlloc(allocator, .{
            .status = status,
            .canSave = handle,
            .title = title,
            .saveEffect = if (handle) "write" else if (local) "original" else "saveAs",
            .openEffect = if (dirty) "confirm" else "open",
            .returnEffect = if (dirty) "confirm" else "close",
        }, .{});
    }
    if (eq(event, "search")) {
        const count = number(value, "count");
        const disabled = count == 0 or boolean(value, "invalid");
        const label = try (if (count == 0) allocator.dupe(u8, "No results") else std.fmt.allocPrint(allocator, "{d} of {d}{s}", .{ number(value, "active") + 1, count, if (boolean(value, "truncated")) "+" else "" }));
        defer allocator.free(label);
        return std.json.Stringify.valueAlloc(allocator, .{ .message = label, .disabled = disabled }, .{});
    }
    if (eq(event, "seed")) {
        const selection = string(value, "selection");
        const utf8 = std.unicode.Utf8View.init(selection) catch return error.InvalidRequest;
        var it = utf8.iterator();
        var length: usize = 0;
        while (it.nextCodepoint()) |cp| length += if (cp > 0xffff) @as(usize, 2) else 1;
        return std.json.Stringify.valueAlloc(allocator, if (length > 0 and length <= 256 and std.mem.indexOfScalar(u8, selection, '\n') == null) @as(?[]const u8, selection) else null, .{});
    }
    if (eq(event, "picker")) return allocator.dupe(u8, "{\"types\":[{\"description\":\"Markdown documents\",\"accept\":{\"text/markdown\":[\".md\",\".markdown\",\".mkd\",\".mdx\"],\"text/plain\":[\".txt\"]}}]}");
    if (eq(event, "output")) {
        const key = string(value, "key");
        const v = value.object.get("value") orelse return error.InvalidRequest;
        const n: f64 = switch (v) {
            .integer => @floatFromInt(v.integer),
            .float => v.float,
            else => return error.InvalidRequest,
        };
        const label = if (eq(key, "lineHeight")) try std.fmt.allocPrint(allocator, "{d:.2}", .{n}) else try std.fmt.allocPrint(allocator, "{d}px", .{n});
        defer allocator.free(label);
        return std.json.Stringify.valueAlloc(allocator, label, .{});
    }
    return error.UnknownEvent;
}
pub fn message(allocator: std.mem.Allocator, value: Value) ![]u8 {
    const action = string(value, "action");
    const effect: []const u8 = if (eq(action, "recentVisit")) "recent" else if (eq(action, "recentClear")) "clearRecent" else if (eq(action, "openEditor")) "openEditor" else if (eq(action, "closeEditor")) "closeEditor" else if (eq(action, "fetchMarkdown") or eq(action, "fetchSource")) "fetch" else return allocator.dupe(u8, "null");
    const supplied_url = string(value, "url");
    const url = if (eq(effect, "fetch") and supplied_url.len == 0) string(value, "senderUrl") else supplied_url;
    if (url.len > 65536) return error.InvalidRequest;
    const tab = if (value == .object) value.object.get("returnTabId") orelse .null else .null;
    const return_tab: ?i64 = if (tab == .integer and tab.integer >= 0 and tab.integer <= std.math.maxInt(i32)) tab.integer else null;
    return std.json.Stringify.valueAlloc(allocator, .{
        .effect = effect,
        .url = url,
        .returnTabId = return_tab,
        .current = if (value == .object) value.object.get("current") orelse .null else .null,
        .accept = if (eq(action, "fetchSource")) "text/plain,text/*;q=0.9,*/*;q=0.1" else "text/markdown,text/plain;q=0.9,*/*;q=0.1",
    }, .{});
}
test "save routes and unknown messages" {
    const parsed = try std.json.parseFromSlice(Value, std.testing.allocator, "{\"event\":\"editor\",\"local\":true}", .{});
    defer parsed.deinit();
    const result = try ui(std.testing.allocator, parsed.value);
    defer std.testing.allocator.free(result);
    try std.testing.expect(std.mem.indexOf(u8, result, "\"saveEffect\":\"original\"") != null);
    const unknown = try message(std.testing.allocator, .null);
    defer std.testing.allocator.free(unknown);
    try std.testing.expectEqualStrings("null", unknown);
}
