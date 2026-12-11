const std = @import("std");
const Range = @import("editor_occurrences.zig").Range;
pub const Snapshot = struct {
    source: []u8,
    endings: []u8,
    anchor: usize,
    focus: usize,
    selections: []Range,
    fn size(item: Snapshot) usize {
        return item.source.len + item.endings.len + item.selections.len * @sizeOf(Range);
    }
    fn deinit(item: Snapshot, allocator: std.mem.Allocator) void {
        allocator.free(item.source);
        allocator.free(item.endings);
        allocator.free(item.selections);
    }
};
pub const History = struct {
    undo_items: std.ArrayList(Snapshot) = .empty,
    redo_items: std.ArrayList(Snapshot) = .empty,
    bytes: usize = 0,
    pub const max_bytes = 16 * 1024 * 1024;
    pub const max_entries = 200;

    fn clearList(self: *History, allocator: std.mem.Allocator, list: *std.ArrayList(Snapshot)) void {
        for (list.items) |item| {
            self.bytes -= item.size();
            item.deinit(allocator);
        }
        list.clearRetainingCapacity();
    }
    pub fn deinit(self: *History, allocator: std.mem.Allocator) void {
        self.clearList(allocator, &self.undo_items);
        self.clearList(allocator, &self.redo_items);
        self.undo_items.deinit(allocator);
        self.redo_items.deinit(allocator);
        self.* = .{};
    }
    pub fn record(self: *History, allocator: std.mem.Allocator, source: []const u8, endings: []const u8, anchor: usize, focus: usize, selections: []const Range) !void {
        if (source.len + endings.len + selections.len * @sizeOf(Range) > max_bytes) {
            self.deinit(allocator);
            return;
        }
        const copy = try allocator.dupe(u8, source);
        errdefer allocator.free(copy);
        const ending_copy = try allocator.dupe(u8, endings);
        errdefer allocator.free(ending_copy);
        const ranges = try allocator.dupe(Range, selections);
        errdefer allocator.free(ranges);
        try self.undo_items.ensureUnusedCapacity(allocator, 1);
        self.clearList(allocator, &self.redo_items);
        self.undo_items.appendAssumeCapacity(.{ .source = copy, .endings = ending_copy, .anchor = anchor, .focus = focus, .selections = ranges });
        self.bytes += copy.len + ending_copy.len + ranges.len * @sizeOf(Range);
        while (self.bytes > max_bytes or self.undo_items.items.len > max_entries) {
            const oldest = self.undo_items.orderedRemove(0);
            self.bytes -= oldest.size();
            oldest.deinit(allocator);
        }
    }
    pub fn restore(self: *History, allocator: std.mem.Allocator, redo: bool, source: []const u8, endings: []const u8, anchor: usize, focus: usize, selections: []const Range) !?Snapshot {
        const from = if (redo) &self.redo_items else &self.undo_items;
        const to = if (redo) &self.undo_items else &self.redo_items;
        if (from.items.len == 0) return null;
        // An oversized current document cannot be retained for redo.
        if (source.len + endings.len + selections.len * @sizeOf(Range) > max_bytes) {
            self.deinit(allocator);
            return null;
        }
        const copy = try allocator.dupe(u8, source);
        errdefer allocator.free(copy);
        const ending_copy = try allocator.dupe(u8, endings);
        errdefer allocator.free(ending_copy);
        const ranges = try allocator.dupe(Range, selections);
        errdefer allocator.free(ranges);
        try to.ensureUnusedCapacity(allocator, 1);
        const result = from.pop().?;
        self.bytes -= result.size();
        to.appendAssumeCapacity(.{ .source = copy, .endings = ending_copy, .anchor = anchor, .focus = focus, .selections = ranges });
        self.bytes += copy.len + ending_copy.len + ranges.len * @sizeOf(Range);
        while (self.bytes > max_bytes and from.items.len > 0) {
            const oldest = from.orderedRemove(0);
            self.bytes -= oldest.size();
            oldest.deinit(allocator);
        }
        while (self.bytes > max_bytes and to.items.len > 1) {
            const oldest = to.orderedRemove(0);
            self.bytes -= oldest.size();
            oldest.deinit(allocator);
        }
        return result;
    }
};
