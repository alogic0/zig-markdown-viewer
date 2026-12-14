// The CDP library pins a different compiler from the viewer. Isolate it
// here so browser tooling never becomes a dependency of the extension.
const std = @import("std");

pub fn build(b: *std.Build) void {
    const options = .{ .target = b.graph.host, .optimize = std.builtin.OptimizeMode.safe };
    const dep = b.dependency("zig_cdp", options);
    b.installArtifact(dep.artifact("zig-cdp"));
    const driver = b.addExecutable(.{
        .name = "viewer-test-cdp",
        .root_module = b.createModule(.{
            .root_source_file = b.path("main.zig"),
            .target = options.target,
            .optimize = options.optimize,
            .imports = &.{.{ .name = "cdp", .module = dep.module("cdp") }},
        }),
    });
    b.installArtifact(driver);
    const website = b.addExecutable(.{
        .name = "website",
        .root_module = b.createModule(.{
            .root_source_file = b.path("website.zig"),
            .target = options.target,
            .optimize = options.optimize,
            .imports = &.{
                .{ .name = "cdp", .module = dep.module("cdp") },
                .{ .name = "http_fixture", .module = b.dependency("http_fixture", options).module("http_fixture") },
            },
        }),
    });
    b.installArtifact(website);
}
