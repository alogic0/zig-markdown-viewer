const std = @import("std");
const app = @import("root.zig");
const allocator = std.heap.wasm_allocator;
const max_input = 8 * 1024 * 1024;
// Only the compact, sanitized Word tree can use this allocation, never JSON.
const max_docx_input = @import("docx.zig").max_bytes;
var input: []u8 = &.{};
var output: []u8 = &.{};
var status: u32 = 0;

export fn appVersion() u32 {
    return 2;
}
export fn appStatus() u32 {
    return status;
}
export fn appOutputLength() u32 {
    return @intCast(output.len);
}
export fn appRelease() void {
    allocator.free(input);
    allocator.free(output);
    input = &.{};
    output = &.{};
}
export fn appAllocate(length: u32) u32 {
    return allocate(length, max_input);
}
export fn appAllocateDocx(length: u32) u32 {
    return allocate(length, max_docx_input);
}
fn allocate(length: u32, limit: u32) u32 {
    appRelease();
    status = 0;
    if (length > limit) {
        status = 1;
        return 0;
    }
    input = allocator.alloc(u8, length) catch {
        status = 2;
        return 0;
    };
    return @intCast(@intFromPtr(input.ptr));
}
export fn appDispatch(operation: u32, length: u32) u32 {
    allocator.free(output);
    output = &.{};
    status = 0;
    if (length > input.len or (operation != 18 and length > max_input)) {
        status = 1;
        return 0;
    }
    if (operation == 18) {
        output = @import("docx.zig").package(allocator, input[0..length]) catch {
            status = 4;
            return 0;
        };
        return @intCast(@intFromPtr(output.ptr));
    }
    const parsed = std.json.parseFromSlice(std.json.Value, allocator, input[0..length], .{ .max_value_len = max_input }) catch {
        status = 3;
        return 0;
    };
    defer parsed.deinit();
    const dispatch = if (@import("app_options").website) app.dispatchDocument else app.dispatch;
    output = dispatch(allocator, operation, parsed.value) catch {
        status = 4;
        return 0;
    };
    return @intCast(@intFromPtr(output.ptr));
}
