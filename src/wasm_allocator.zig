//! Preserve Zig 0.17 BrkAllocator size classes when shrinking owned output.
const std = @import("std");

// BrkAllocator.resize's big-allocation branch can accept a shrink into a
// small slot. A later free then puts a whole page into the small-slot list,
// so repeated 32 KiB boundary crossings keep growing Wasm linear memory.
// Refuse that transition; callers allocate/copy/free through the usual path.
const largest_small = 32 * 1024 - @sizeOf(usize);

pub const allocator: std.mem.Allocator = .{ .ptr = undefined, .vtable = &.{
    .alloc = alloc,
    .resize = resize,
    .remap = remap,
    .free = free,
} };

fn alloc(_: *anyopaque, len: usize, alignment: std.mem.Alignment, ra: usize) ?[*]u8 {
    return std.heap.wasm_allocator.rawAlloc(len, alignment, ra);
}
fn resize(_: *anyopaque, memory: []u8, alignment: std.mem.Alignment, len: usize, ra: usize) bool {
    if (memory.len > largest_small and len <= largest_small) return false;
    return std.heap.wasm_allocator.rawResize(memory, alignment, len, ra);
}
fn remap(_: *anyopaque, memory: []u8, alignment: std.mem.Alignment, len: usize, ra: usize) ?[*]u8 {
    if (memory.len > largest_small and len <= largest_small) return null;
    return std.heap.wasm_allocator.rawRemap(memory, alignment, len, ra);
}
fn free(_: *anyopaque, memory: []u8, alignment: std.mem.Alignment, ra: usize) void {
    std.heap.wasm_allocator.rawFree(memory, alignment, ra);
}
