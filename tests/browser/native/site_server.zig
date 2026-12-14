//! Serve only a snapshot of the generated Pages tree on IPv4 loopback.
const std = @import("std");
const fixture = @import("http_fixture");

const mime = std.StaticStringMap([]const u8).initComptime(.{
    .{ ".html", "text/html; charset=utf-8" },
    .{ ".css", "text/css; charset=utf-8" },
    .{ ".js", "text/javascript; charset=utf-8" },
    .{ ".wasm", "application/wasm" },
    .{ ".woff2", "font/woff2" },
    .{ ".svg", "image/svg+xml" },
    .{ ".webp", "image/webp" },
    .{ ".png", "image/png" },
    .{ ".txt", "text/plain; charset=utf-8" },
});

const Assets = std.StringHashMapUnmanaged([]const u8);
const max_asset = 16 * 1024 * 1024;

fn serve(context: *anyopaque, input: fixture.Input) !void {
    const files: *const Assets = @ptrCast(@alignCast(context));
    const path = std.mem.sliceTo(input.request.target, '?');
    const name = if (std.mem.eql(u8, path, "/")) "/index.html" else path;
    const bytes = files.get(name) orelse return input.response.send(.{ .status = .not_found, .body = "Not found" });
    const content_type = mime.get(std.fs.path.extension(name)) orelse "text/plain; charset=utf-8";
    try input.response.send(.{
        .body = bytes,
        .headers = &.{.{ .name = "Content-Type", .value = content_type }},
    });
}

pub fn init(process: std.process.Init, port: u16) !fixture.Server {
    const arena = process.arena.allocator();
    const files = try arena.create(Assets);
    files.* = .empty;
    var dir = std.Io.Dir.cwd().openDir(process.io, "zig-out/site", .{ .iterate = true }) catch |err| {
        std.debug.print("Build the website with ./tools/build_site.sh first.\n", .{});
        return err;
    };
    defer dir.close(process.io);
    var walker = try dir.walk(process.gpa);
    defer walker.deinit();
    while (try walker.next(process.io)) |entry| {
        if (entry.kind != .file or entry.basename[0] == '.') continue;
        const body = try entry.dir.readFileAlloc(process.io, entry.basename, arena, .limited(max_asset));
        try files.put(arena, try arena.print("/{s}", .{entry.path}), body);
    }
    if (!files.contains("/index.html")) return error.MissingSiteIndex;
    return fixture.Server.init(process.gpa, process.io, .{
        .address = try std.Io.net.IpAddress.parse("127.0.0.1", port),
        .handler = .{ .context = files, .handle = serve },
        .limits = .{ .max_connections = 32, .max_header_bytes = 16384, .max_request_body_bytes = 0, .max_response_bytes = max_asset },
        .deadlines = .{ .handshake_ms = 1000, .request_head_ms = 10000, .request_total_ms = 20000, .write_ms = 10000 },
        .connection_policy = .close_after_response,
    });
}
