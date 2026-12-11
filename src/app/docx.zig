const std = @import("std");
const archive = @import("archive.zig");

const content_types =
    \\<?xml version="1.0" encoding="UTF-8"?>
    \\<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    \\  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    \\  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
    \\  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
    \\  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
    \\</Types>
;
const relationships =
    \\<?xml version="1.0" encoding="UTF-8"?>
    \\<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
    \\  <Relationship Id="rDocument" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
    \\</Relationships>
;

pub fn package(allocator: std.mem.Allocator, frame: []const u8) ![]u8 {
    var files = [_]archive.InputFile{
        .{ .name = "[Content_Types].xml", .data = content_types },
        .{ .name = "_rels/.rels", .data = relationships },
        .{ .name = "word/_rels/document.xml.rels", .data = "" },
        .{ .name = "word/document.xml", .data = "" },
        .{ .name = "word/numbering.xml", .data = "" },
        .{ .name = "word/styles.xml", .data = "" },
    };
    var tail = frame;
    for (files[2..]) |*file| {
        if (tail.len < 4) return error.InvalidDocxFrame;
        const length = std.mem.readInt(u32, tail[0..4], .little);
        tail = tail[4..];
        if (length > tail.len) return error.InvalidDocxFrame;
        file.data = tail[0..length];
        tail = tail[length..];
    }
    if (tail.len != 0) return error.InvalidDocxFrame;
    return archive.buildArchive(allocator, &files);
}
