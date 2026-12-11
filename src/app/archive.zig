const std = @import("std");

const utf8_flag: u16 = 1 << 11;
const dos_epoch_date: u16 = 0x0021;

pub const InputFile = struct {
    name: []const u8,
    data: []const u8,
    local_header_offset: u32 = 0,
};

pub fn buildArchive(allocator: std.mem.Allocator, files: []InputFile) ![]u8 {
    var output: std.Io.Writer.Allocating = .init(allocator);
    defer output.deinit();
    const writer = &output.writer;

    for (files) |*file| {
        file.local_header_offset = std.math.cast(u32, output.written().len) orelse
            return error.ArchiveTooLarge;
        const size = std.math.cast(u32, file.data.len) orelse return error.FileTooLarge;
        const name_len = std.math.cast(u16, file.name.len) orelse return error.InvalidFileName;
        try writer.writeInt(u32, 0x04034b50, .little);
        try writer.writeInt(u16, 20, .little);
        try writer.writeInt(u16, utf8_flag, .little);
        try writer.writeInt(u16, 0, .little);
        try writer.writeInt(u16, 0, .little);
        try writer.writeInt(u16, dos_epoch_date, .little);
        try writer.writeInt(u32, std.hash.Crc32.hash(file.data), .little);
        try writer.writeInt(u32, size, .little);
        try writer.writeInt(u32, size, .little);
        try writer.writeInt(u16, name_len, .little);
        try writer.writeInt(u16, 0, .little);
        try writer.writeAll(file.name);
        try writer.writeAll(file.data);
    }

    const central_offset = std.math.cast(u32, output.written().len) orelse
        return error.ArchiveTooLarge;
    for (files) |file| {
        const size = std.math.cast(u32, file.data.len) orelse return error.FileTooLarge;
        const name_len = std.math.cast(u16, file.name.len) orelse return error.InvalidFileName;
        try writer.writeInt(u32, 0x02014b50, .little);
        try writer.writeInt(u16, 20, .little);
        try writer.writeInt(u16, 20, .little);
        try writer.writeInt(u16, utf8_flag, .little);
        try writer.writeInt(u16, 0, .little);
        try writer.writeInt(u16, 0, .little);
        try writer.writeInt(u16, dos_epoch_date, .little);
        try writer.writeInt(u32, std.hash.Crc32.hash(file.data), .little);
        try writer.writeInt(u32, size, .little);
        try writer.writeInt(u32, size, .little);
        try writer.writeInt(u16, name_len, .little);
        try writer.writeInt(u16, 0, .little);
        try writer.writeInt(u16, 0, .little);
        try writer.writeInt(u16, 0, .little);
        try writer.writeInt(u16, 0, .little);
        try writer.writeInt(u32, 0, .little);
        try writer.writeInt(u32, file.local_header_offset, .little);
        try writer.writeAll(file.name);
    }
    const central_size = std.math.cast(u32, output.written().len - central_offset) orelse
        return error.ArchiveTooLarge;
    const file_count = std.math.cast(u16, files.len) orelse return error.InvalidFileCount;
    try writer.writeInt(u32, 0x06054b50, .little);
    try writer.writeInt(u16, 0, .little);
    try writer.writeInt(u16, 0, .little);
    try writer.writeInt(u16, file_count, .little);
    try writer.writeInt(u16, file_count, .little);
    try writer.writeInt(u32, central_size, .little);
    try writer.writeInt(u32, central_offset, .little);
    try writer.writeInt(u16, 0, .little);
    return output.toOwnedSlice();
}
