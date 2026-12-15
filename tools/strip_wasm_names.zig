const std = @import("std");
const wasm_tools = @import("wasm_tools");

const Error = error{
    InvalidHeader,
    InvalidSection,
    IntegerOverflow,
};

pub fn main(init: std.process.Init) !void {
    const args = try init.minimal.args.toSlice(init.arena.allocator());
    if (args.len != 3) return fatal(init, "usage: strip-wasm-metadata INPUT OUTPUT", .{});

    const input = std.Io.Dir.cwd().readFileAlloc(
        init.io,
        args[1],
        init.gpa,
        .limited(64 * 1024 * 1024),
    ) catch |err| return fatal(init, "cannot read '{s}': {s}", .{ args[1], @errorName(err) });
    defer init.gpa.free(input);

    const output = stripMetadataSections(init.gpa, input) catch |err| {
        return fatal(init, "cannot process '{s}': {s}", .{ args[1], @errorName(err) });
    };
    defer init.gpa.free(output);

    var file = std.Io.Dir.cwd().createFile(init.io, args[2], .{}) catch |err| {
        return fatal(init, "cannot create '{s}': {s}", .{ args[2], @errorName(err) });
    };
    defer file.close(init.io);
    file.writeStreamingAll(init.io, output) catch |err| {
        return fatal(init, "cannot write '{s}': {s}", .{ args[2], @errorName(err) });
    };
}

fn stripMetadataSections(allocator: std.mem.Allocator, input: []const u8) (Error || std.Io.Writer.Error || std.mem.Allocator.Error)![]u8 {
    var sections = wasm_tools.Sections.init(input) catch return error.InvalidHeader;
    var output: std.Io.Writer.Allocating = .init(allocator);
    defer output.deinit();
    try output.writer.writeAll(input[0..8]);

    while (sections.next() catch |err| switch (err) {
        error.InvalidLeb => return error.IntegerOverflow,
        else => return error.InvalidSection,
    }) |section| {
        // Viewer strips function names as well as the DWARF sections removed by wasm_tools.strip.
        if (section.id == 0 and (std.mem.eql(u8, section.name, "name") or
            std.mem.startsWith(u8, section.name, ".debug_"))) continue;
        try output.writer.writeAll(input[section.header_start..section.payload_end]);
    }
    return output.toOwnedSlice();
}

fn fatal(init: std.process.Init, comptime format: []const u8, args: anytype) noreturn {
    var stderr_buffer: [512]u8 = undefined;
    var stderr_writer = std.Io.File.stderr().writer(init.io, &stderr_buffer);
    stderr_writer.interface.print("strip-wasm-metadata: " ++ format ++ "\n", args) catch {};
    stderr_writer.interface.flush() catch {};
    std.process.exit(1);
}

test "removes name and DWARF custom sections" {
    const input =
        "\x00asm\x01\x00\x00\x00" ++
        "\x00\x05\x04name" ++
        "\x00\x0c\x0b.debug_info" ++
        "\x00\x0a\x09producers" ++
        "\x01\x01\x00";
    const expected =
        "\x00asm\x01\x00\x00\x00" ++
        "\x00\x0a\x09producers" ++
        "\x01\x01\x00";
    const output = try stripMetadataSections(std.testing.allocator, input);
    defer std.testing.allocator.free(output);
    try std.testing.expectEqualSlices(u8, expected, output);
}

test "already stripped modules retain similar names and padded section sizes byte for byte" {
    const input =
        "\x00asm\x01\x00\x00\x00" ++
        "\x00\x86\x00\x05names" ++
        "\x00\x07\x06.debug" ++
        "\x01\x81\x00\x00";
    const output = try stripMetadataSections(std.testing.allocator, input);
    defer std.testing.allocator.free(output);
    try std.testing.expectEqualSlices(u8, input, output);
}

test "rejects malformed modules" {
    const header = "\x00asm\x01\x00\x00\x00";
    try std.testing.expectError(error.InvalidHeader, stripMetadataSections(std.testing.allocator, "not wasm"));
    for ([_][]const u8{
        header ++ "\x00\x05\x04na", // truncated section
        header ++ "\x00\x03\x04na\x01\x01\x00", // custom name exceeds its section
        header ++ "\x00\x02\x01\xff", // invalid UTF-8 name
    }) |input| {
        try std.testing.expectError(error.InvalidSection, stripMetadataSections(std.testing.allocator, input));
    }
    try std.testing.expectError(
        error.IntegerOverflow,
        stripMetadataSections(std.testing.allocator, header ++ "\x01\x80\x80\x80\x80\x10"),
    );
}
