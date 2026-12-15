//! Word has at most 63 grid columns. Measure once, then emit with the same
//! bounded grid. An overlapping or wider table falls back to consecutive
//! chunks of authored cells, retaining editable content in reading order.
const Node = @import("docx_tree.zig").Node;
pub const limit = 63;
const Span = struct { width: usize = 0, remaining: u16 = 0 };
const Slot = struct {
    cell: ?*Node = null,
    width: usize = 1,
    merge: enum { none, restart, @"continue" } = .none,
};
const Grid = @This();
active: [limit]Span = @splat(.{}),
slots: [limit]Slot = @splat(.{}),
columns: usize = 0,
fallback: bool = false,
header: bool = false,
row: ?*Node = null,
remainder: ?*Node = null,

pub fn measure(grid: *Grid, first: *Node) void {
    grid.* = .{ .row = first };
    while (true) {
        const row = grid.next() catch {
            grid.fallback = true;
            grid.columns = 0;
            grid.row = first;
            continue;
        };
        if (row == null) break;
    }
    grid.row = first;
    @memset(&grid.active, .{});
}

pub fn next(grid: *Grid) error{CannotMerge}!?*Node {
    while (grid.row) |row| {
        @memset(&grid.slots, .{});
        var columns: usize = 0;
        if (row.flag) @memset(&grid.active, .{});
        if (!grid.fallback) {
            for (&grid.active, 0..) |*span, col| {
                if (span.width == 0) continue;
                grid.slots[col] = .{ .width = span.width, .merge = .@"continue" };
                columns = col + span.width;
                // rowSpan=0 extends until the end of this row group.
                if (span.remaining > 0) {
                    span.remaining -= 1;
                    if (span.remaining == 0) span.width = 0;
                }
            }
        }
        var cursor = grid.remainder orelse row.first;
        grid.remainder = null;
        var column: usize = 0;
        var all_headers = true;
        var has_cells = false;
        while (cursor) |cell| : (cursor = cell.next) {
            if (grid.fallback and column == limit) {
                grid.remainder = cell;
                break;
            }
            while (column < limit and grid.slots[column].merge == .@"continue") column += grid.slots[column].width;
            const width: usize = if (grid.fallback) 1 else cell.width;
            if (column + width > limit) return error.CannotMerge;
            for (grid.slots[column..][0..width]) |s| if (s.merge != .none) return error.CannotMerge;
            const merge = !grid.fallback and cell.height != 1 and row.next != null and !row.next.?.flag;
            if (merge) grid.active[column] = .{ .width = width, .remaining = cell.height -| 1 };
            grid.slots[column] = .{ .cell = cell, .width = width, .merge = if (merge) .restart else .none };
            has_cells = true;
            all_headers = all_headers and cell.tag == .TH;
            column += width;
            columns = @max(columns, column);
        }
        if (grid.remainder == null) grid.row = row.next;
        if (columns == 0) continue;
        grid.header = has_cells and all_headers;
        grid.columns = @max(grid.columns, columns);
        return row;
    }
    return null;
}
