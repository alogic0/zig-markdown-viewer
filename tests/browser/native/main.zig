//! Keep one zig-cdp socket alive for the viewer's multi-target integration
//! tests. Commands arrive only on stdin from the parent fixture runner.
//! The CLI handles ordinary page actions. The library also supports printing,
//! extension workers, nested sessions and media emulation.
const std = @import("std");
const cdp = @import("cdp");

const Request = struct {
    method: []const u8,
    params: []const u8,
    session: ?[]const u8,
};

fn onEvent(_: *anyopaque, _: *cdp.WsSession, message: []const u8) !void {
    // Chrome sends unrequested target and frame notifications on this socket.
    // Only pages with Runtime enabled send exception events.
    if (std.mem.indexOf(u8, message, "\"Runtime.exceptionThrown\"") != null) {
        std.debug.print("Uncaught exception in browser: {s}\n", .{message});
        return error.BrowserException;
    }
}

pub fn main(init: std.process.Init) !void {
    const alloc = init.gpa;
    const args = try init.minimal.args.toSlice(init.arena.allocator());
    if (args.len != 2) return error.ExpectedBrowserPort;
    const port = try std.fmt.parseInt(u16, args[1], 10);
    const client = cdp.CdpClient.init(alloc, init.io, port);
    var socket = try client.connectBrowser();
    defer socket.close();
    socket.event_handler = onEvent;
    socket.event_context = &socket;
    const buffer = try alloc.alloc(u8, 8 * 1024 * 1024);
    defer alloc.free(buffer);
    var input = std.Io.File.stdin().readerStreaming(init.io, buffer);
    var output_buffer: [8192]u8 = undefined;
    var output = std.Io.File.stdout().writer(init.io, &output_buffer);
    while (try input.interface.takeDelimiter('\n')) |line| {
        const request = try std.json.parseFromSlice(Request, alloc, line, .{});
        defer request.deinit();
        const cmd = request.value;
        socket.deadline_ms = @as(i64, @intCast(std.Io.Clock.awake.now(init.io).toMilliseconds())) + 60000;
        const reply = try socket.callSession(cmd.session, cmd.method, cmd.params);
        defer alloc.free(reply);
        try output.interface.print("{d}\n", .{reply.len});
        try output.interface.writeAll(reply);
        try output.interface.flush();
    }
}
