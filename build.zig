const std = @import("std");

const release_version = "0.46.2";

pub fn build(b: *std.Build) void {
    // A native consumer only needs the renderer and its dependencies.
    if (b.pkg_hash.len != 0) {
        const target = b.standardTargetOptions(.{});
        const optimize = b.standardOptimizeOption(.{});
        _ = addNativeRenderer(b, rendererCoreModule(b, target, optimize, "", ""));
        return;
    }

    const optimize = b.standardOptimizeOption(.{
        .preferred_optimize_mode = .ReleaseSmall,
    });
    const wasm_target = b.resolveTargetQuery(.{
        .cpu_arch = .wasm32,
        .os_tag = .freestanding,
    });
    const strip_module = b.createModule(.{
        .root_source_file = b.path("tools/strip_wasm_names.zig"),
        .target = b.graph.host,
        .optimize = .debug,
    });
    strip_module.addImport("wasm_tools", b.dependency("wasm_tools", .{
        .target = b.graph.host,
        .optimize = .debug,
    }).module("wasm_tools"));
    const strip_wasm_names = b.addExecutable(.{
        .name = "strip-wasm-metadata",
        .root_module = strip_module,
    });
    const syntax_exclusions = b.option(
        []const u8,
        "size-analysis-exclude-backends",
        "Comma-separated native syntax backends omitted only for code-size analysis",
    ) orelse "";
    const syntax_inclusions = b.option(
        []const u8,
        "size-analysis-include-backends",
        "Comma-separated experimental syntax backends linked only for code-size analysis",
    ) orelse "";
    const check_wasm_size = b.option(
        bool,
        "check-wasm-size",
        "Compare the test renderer with the checked-in pinned-dependency size baseline",
    ) orelse true;
    const logo_formula = b.option(
        []const u8,
        "logo-formula",
        "Inline math formula rendered into the extension logo",
    ) orelse "$M^{\\,z}$";
    const logo_background = b.option(
        []const u8,
        "logo-background",
        "Six-digit hex background color for the extension logo",
    ) orelse "#2563eb";
    const logo_foreground = b.option(
        []const u8,
        "logo-foreground",
        "Six-digit hex foreground color for the extension logo",
    ) orelse "#f8fafc";

    const formula_logo_generator = b.addExecutable(.{
        .name = "generate-formula-logo",
        .root_module = formulaLogoModule(b, b.graph.host, .safe),
    });
    const run_formula_logo_generator = b.addRunArtifact(formula_logo_generator);
    run_formula_logo_generator.addArgs(&.{ logo_formula, logo_background, logo_foreground });
    const generated_formula_logo = run_formula_logo_generator.addOutputFileArg("favicon.svg");

    const logo_sizes = [_]u16{ 16, 32, 48, 128 };
    var generated_formula_logo_pngs: [logo_sizes.len]std.Build.LazyPath = undefined;
    var previous_rasterize_formula_logo: ?*std.Build.Step = null;
    for (logo_sizes, 0..) |size, index| {
        const rasterize_formula_logo = b.addSystemCommand(&.{"sh"});
        if (previous_rasterize_formula_logo) |previous| {
            rasterize_formula_logo.step.dependOn(previous);
        }
        rasterize_formula_logo.addFileArg(b.path("tools/rasterize_formula_logo.sh"));
        rasterize_formula_logo.addFileArg(generated_formula_logo);
        rasterize_formula_logo.addArg(b.fmt("{d}", .{size}));
        generated_formula_logo_pngs[index] = rasterize_formula_logo.addOutputFileArg(
            b.fmt("icon{d}.png", .{size}),
        );
        previous_rasterize_formula_logo = &rasterize_formula_logo.step;
    }

    const update_formula_logo = b.addUpdateSourceFiles();
    update_formula_logo.addCopyFileToSource(generated_formula_logo, "extension/icons/favicon.svg");
    for (logo_sizes, generated_formula_logo_pngs) |size, generated_png| {
        update_formula_logo.addCopyFileToSource(
            generated_png,
            b.fmt("extension/icons/icon{d}.png", .{size}),
        );
    }
    const update_formula_logo_step = b.step(
        "update-logo",
        "Render and rasterize the configured math formula logo into extension/icons",
    );
    update_formula_logo_step.dependOn(&update_formula_logo.step);

    const renderer = addWasmRenderer(b, strip_wasm_names, "renderer", wasm_target, optimize, syntax_inclusions, syntax_exclusions);
    const checked_renderer = if (optimize == .small)
        renderer
    else
        addWasmRenderer(b, strip_wasm_names, "renderer", wasm_target, .small, syntax_inclusions, syntax_exclusions);
    const baseline_renderer = if (syntax_inclusions.len == 0 and syntax_exclusions.len == 0)
        checked_renderer
    else
        addWasmRenderer(b, strip_wasm_names, "renderer", wasm_target, .small, "", "");

    const assets_module = b.createModule(.{
        .root_source_file = b.path("viewer_assets.zig"),
        .target = b.graph.host,
        .optimize = optimize,
    });
    const app_core = b.createModule(.{
        .root_source_file = b.path("src/app/root.zig"),
        .target = b.graph.host,
        .optimize = .debug,
        .imports = &.{.{ .name = "viewer_assets", .module = assets_module }},
    });
    const app_binary = addApplicationWasm(b, strip_wasm_names, assets_module, wasm_target, .extension);
    const site_app = addApplicationWasm(b, strip_wasm_names, assets_module, wasm_target, .website);
    const site_engine = b.step("site-engine", "Build the renderer and document-only application for the playground");
    site_engine.dependOn(&b.addInstallFile(site_app, "site-engine/app.wasm").step);
    site_engine.dependOn(&b.addInstallFile(checked_renderer, "site-engine/renderer.wasm").step);
    const staged_assets = b.addWriteFiles();
    _ = staged_assets.addCopyDirectory(b.path("extension"), "", .{});
    _ = staged_assets.addCopyFile(b.path("docs/examples/moving-average.md"), "moving-average.md");
    _ = staged_assets.addCopyFile(app_binary, "app.wasm");
    _ = staged_assets.addCopyFile(b.path("docs/UNICODE_LICENSE.md"), "licenses/unicode.txt");
    const extension_assets = staged_assets.getDirectory();

    b.installDirectory(.{
        .source_dir = extension_assets,
        .install_dir = .prefix,
        .install_subdir = "extension",
    });
    const install_renderer = b.addInstallFile(
        checked_renderer,
        "extension/renderer.wasm",
    );
    b.getInstallStep().dependOn(&install_renderer.step);

    const run_chromium_math_e2e = b.addSystemCommand(&.{"sh"});
    run_chromium_math_e2e.addFileArg(b.path("tools/run_chromium_math_e2e.sh"));
    run_chromium_math_e2e.addDirectoryArg(extension_assets);
    run_chromium_math_e2e.addFileArg(checked_renderer);
    run_chromium_math_e2e.addFileArg(b.path("tests/browser/visual-math-e2e.html"));
    const chromium_math_e2e_step = b.step(
        "chromium-math-e2e",
        "Run the visual-math Wasm, sanitizer, font, geometry, and export test in Chromium",
    );
    chromium_math_e2e_step.dependOn(&run_chromium_math_e2e.step);

    const run_browser_benchmark = b.addSystemCommand(&.{"sh"});
    run_browser_benchmark.addFileArg(b.path("tools/run_chromium_migration_benchmark.sh"));
    run_browser_benchmark.addDirectoryArg(extension_assets);
    run_browser_benchmark.addFileArg(checked_renderer);
    run_browser_benchmark.addFileArg(b.path("tests/browser/migration-benchmark.html"));
    run_browser_benchmark.addFileArg(b.path("tools/benchmark_fixtures.js"));
    run_browser_benchmark.addArg("zig-out/migration-browser-benchmark.json");
    b.step("chromium-migration-benchmark", "Measure application startup and validated render/search pipeline in Chromium").dependOn(&run_browser_benchmark.step);

    const run_chromium_source_e2e = b.addSystemCommand(&.{ "python3", "-B" });
    run_chromium_source_e2e.addFileArg(b.path("tests/browser/navigation.py"));
    run_chromium_source_e2e.addDirectoryArg(extension_assets);
    run_chromium_source_e2e.addFileArg(checked_renderer);
    run_chromium_source_e2e.addFileArg(b.path("tests/browser/source-sample.zig"));
    run_chromium_source_e2e.addFileArg(b.path("tests/browser/source-sample.html"));
    const chromium_source_e2e_step = b.step(
        "chromium-source-e2e",
        "Verify Markdown response handling and local source navigation in Chromium",
    );
    chromium_source_e2e_step.dependOn(&run_chromium_source_e2e.step);

    const run_print = b.addSystemCommand(&.{ "python3", "-B" });
    run_print.addFileArg(b.path("tests/browser/printing.py"));
    run_print.addDirectoryArg(extension_assets);
    run_print.addFileArg(checked_renderer);
    run_print.addArg("zig-out/print");
    run_print.has_side_effects = true;
    b.step("chromium-print-e2e", "Verify live and exported PDF pagination with Chromium and pdftotext").dependOn(&run_print.step);

    const run_chromium_editor_e2e = b.addSystemCommand(&.{"sh"});
    run_chromium_editor_e2e.addFileArg(b.path("tools/run_chromium_editor_e2e.sh"));
    run_chromium_editor_e2e.addDirectoryArg(extension_assets);
    run_chromium_editor_e2e.addFileArg(checked_renderer);
    run_chromium_editor_e2e.addFileArg(b.path("tests/browser/editor-scroll-e2e.js"));
    run_chromium_editor_e2e.addFileArg(b.path("tests/fixtures/demo.md"));
    const chromium_editor_e2e_step = b.step(
        "chromium-editor-e2e",
        "Verify editor scrolling, search, and substitution in Chromium",
    );
    chromium_editor_e2e_step.dependOn(&run_chromium_editor_e2e.step);

    const run_diagrams = b.addSystemCommand(&.{ "python3", "-B" });
    run_diagrams.addFileArg(b.path("tests/browser/diagrams.py"));
    run_diagrams.addDirectoryArg(extension_assets);
    run_diagrams.addFileArg(checked_renderer);
    run_diagrams.addFileArg(b.path("tests/browser/diagrams-e2e.html"));
    run_diagrams.addFileArg(b.path("tests/fixtures/diagrams.md"));
    run_diagrams.has_side_effects = true;
    b.step("chromium-diagrams-e2e", "Verify diagrams through WASM, SVG policy, browser geometry and standalone export").dependOn(&run_diagrams.step);

    const size_checker = b.addExecutable(.{
        .name = "check-wasm-size",
        .root_module = b.createModule(.{
            .root_source_file = b.path("tools/check_wasm_size.zig"),
            .target = b.graph.host,
            .optimize = .debug,
        }),
    });
    const run_size_checker = b.addRunArtifact(size_checker);
    run_size_checker.addFileArg(baseline_renderer);
    run_size_checker.addFileArg(b.path("tools/renderer_wasm_size.txt"));
    const size_step = b.step("check-wasm-size", "Compare the release-small renderer Wasm size with its checked-in baseline");
    size_step.dependOn(&run_size_checker.step);

    const write_size_baseline = b.addRunArtifact(size_checker);
    write_size_baseline.addArg("--write");
    write_size_baseline.addFileArg(baseline_renderer);
    const generated_size_baseline = write_size_baseline.captureStdOut(.{});
    const update_size_baseline = b.addUpdateSourceFiles();
    update_size_baseline.addCopyFileToSource(generated_size_baseline, "tools/renderer_wasm_size.txt");
    update_size_baseline.step.dependOn(&write_size_baseline.step);
    const update_size_step = b.step(
        "update-wasm-size-baseline",
        "Update the checked-in renderer Wasm size after reviewing an intentional change",
    );
    update_size_step.dependOn(&update_size_baseline.step);

    const archive_writer = b.createModule(.{ .root_source_file = b.path("src/app/archive.zig") });
    const extension_packager = b.addExecutable(.{
        .name = "package-extension",
        .root_module = b.createModule(.{
            .root_source_file = b.path("tools/package_extension.zig"),
            .imports = &.{.{ .name = "archive_writer", .module = archive_writer }},
            .target = b.graph.host,
            .optimize = .safe,
        }),
    });
    const run_extension_packager = b.addRunArtifact(extension_packager);
    // The packager discovers extension assets recursively, so it must run even
    // when the build graph cannot enumerate a directory's changed children.
    run_extension_packager.has_side_effects = true;
    run_extension_packager.addArg(release_version);
    run_extension_packager.addDirectoryArg(extension_assets);
    run_extension_packager.addFileArg(checked_renderer);
    const extension_archive = run_extension_packager.addOutputFileArg(b.fmt(
        "zig-markdown-viewer-{s}.zip",
        .{release_version},
    ));
    const install_extension_archive = b.addInstallFile(
        extension_archive,
        b.fmt("dist/zig-markdown-viewer-{s}.zip", .{release_version}),
    );
    const package_extension_step = b.step(
        "package-extension",
        "Build a deterministic, validated Chrome extension ZIP",
    );
    package_extension_step.dependOn(&install_extension_archive.step);

    const size_report_backends = b.option(
        []const u8,
        "size-report-backends",
        "Comma-separated core backends included in the Wasm contribution report",
    ) orelse "php,objc,nix,fish,gdscript,nu,awk,typst,elixir,julia,haskell,perl,ocaml,fsharp";
    const size_report_groups = b.option(
        []const u8,
        "size-report-groups",
        "Semicolon-separated LABEL=BACKEND+BACKEND groups included in the Wasm contribution report",
    ) orelse "";
    const report_tool = b.addExecutable(.{
        .name = "report-wasm-sizes",
        .root_module = b.createModule(.{
            .root_source_file = b.path("tools/report_wasm_sizes.zig"),
            .target = b.graph.host,
            .optimize = .debug,
        }),
    });
    const run_size_report = b.addRunArtifact(report_tool);
    const report_baseline = addWasmRenderer(b, strip_wasm_names, "renderer", wasm_target, .small, syntax_inclusions, "");
    run_size_report.addFileArg(report_baseline);
    var backend_names = std.mem.splitScalar(u8, size_report_backends, ',');
    while (backend_names.next()) |raw_name| {
        const name = std.mem.trim(u8, raw_name, " \t");
        if (name.len == 0) continue;
        const variant = addWasmRenderer(
            b,
            strip_wasm_names,
            "renderer",
            wasm_target,
            .small,
            syntax_inclusions,
            name,
        );
        run_size_report.addArg(name);
        run_size_report.addFileArg(variant);
    }
    var backend_groups = std.mem.splitScalar(u8, size_report_groups, ';');
    while (backend_groups.next()) |raw_group| {
        const group = std.mem.trim(u8, raw_group, " \t");
        if (group.len == 0) continue;
        const separator = std.mem.indexOfScalar(u8, group, '=') orelse
            std.process.fatal("invalid size report group '{s}': expected LABEL=BACKEND+BACKEND", .{group});
        const label = std.mem.trim(u8, group[0..separator], " \t");
        const members = std.mem.trim(u8, group[separator + 1 ..], " \t");
        if (label.len == 0 or members.len == 0)
            std.process.fatal("invalid size report group '{s}': label and backends must not be empty", .{group});
        const exclusions = b.allocator.dupe(u8, members) catch @panic("out of memory");
        for (exclusions) |*byte| if (byte.* == '+') {
            byte.* = ',';
        };
        const variant = addWasmRenderer(
            b,
            strip_wasm_names,
            "renderer",
            wasm_target,
            .small,
            syntax_inclusions,
            exclusions,
        );
        run_size_report.addArg(label);
        run_size_report.addFileArg(variant);
    }
    const size_report_step = b.step("wasm-size-report", "Measure marginal Wasm bytes for selected syntax backends and groups");
    size_report_step.dependOn(&run_size_report.step);

    const renderer_core = rendererCoreModule(b, b.graph.host, optimize, syntax_inclusions, syntax_exclusions);
    const native_renderer = addNativeRenderer(b, renderer_core);
    const render_html_root = b.createModule(.{
        .root_source_file = b.path("tools/render_html.zig"),
        .target = b.graph.host,
        .optimize = optimize,
        .imports = &.{
            .{ .name = "renderer_core", .module = renderer_core },
            .{ .name = "viewer_assets", .module = assets_module },
            .{ .name = "app_core", .module = app_core },
        },
    });
    const render_html = b.addExecutable(.{
        .name = "zig-md-render",
        .root_module = render_html_root,
    });
    b.installArtifact(render_html);

    const run_render_html = b.addRunArtifact(render_html);
    run_render_html.addPassthruArgs();
    const render_html_step = b.step("render-html", "Render Markdown as standalone HTML");
    render_html_step.dependOn(&run_render_html.step);

    const tests = b.addTest(.{ .root_module = rendererCoreModule(b, b.graph.host, .debug, syntax_inclusions, syntax_exclusions) });
    const test_step = b.step("test", "Run renderer tests");
    test_step.dependOn(&b.addRunArtifact(tests).step);
    const consumer = b.addTest(.{ .root_module = b.createModule(.{
        .root_source_file = b.path("tests/native_renderer.zig"),
        .target = b.graph.host,
        .optimize = optimize,
        .imports = &.{.{ .name = "renderer", .module = native_renderer }},
    }) });
    const check_renderer = b.addRunArtifact(consumer);
    b.step("test-renderer", "Check the public native renderer module").dependOn(&check_renderer.step);
    test_step.dependOn(&check_renderer.step);

    addSite(b, .{
        .app = site_app,
        .renderer = checked_renderer,
        .renderer_core = renderer_core,
        .app_core = app_core,
        .assets = assets_module,
        .test_step = test_step,
    });

    const native_test_optimize = b.option(
        std.builtin.OptimizeMode,
        "native-test-optimize",
        "Optimization mode for focused native editor tests",
    ) orelse .debug;
    const editor_tests = b.addTest(.{ .root_module = b.createModule(.{
        .root_source_file = b.path("src/editor.zig"),
        .target = b.graph.host,
        .optimize = native_test_optimize,
        .imports = &.{.{ .name = "regex", .module = b.dependency("regex", .{
            .target = b.graph.host,
            .optimize = native_test_optimize,
        }).module("regex") }},
    }) });
    b.step("test-editor", "Run native editor and shared regex integration tests")
        .dependOn(&b.addRunArtifact(editor_tests).step);
    const install_test_app = b.addInstallFile(app_binary, "extension/app.wasm");
    test_step.dependOn(&install_test_app.step);
    const app_tests = b.addTest(.{ .root_module = app_core });
    test_step.dependOn(&b.addRunArtifact(app_tests).step);
    const formula_logo_tests = b.addTest(.{
        .root_module = formulaLogoModule(b, b.graph.host, .debug),
    });
    test_step.dependOn(&b.addRunArtifact(formula_logo_tests).step);
    const install_test_renderer = b.addInstallFile(checked_renderer, "extension/renderer.wasm");
    test_step.dependOn(&install_test_renderer.step);
    for ([_]bool{ false, true }) |benchmark| {
        const run = b.addSystemCommand(&.{ "python3", "-B" });
        run.addFileArg(b.path("tests/browser/unit.py"));
        if (benchmark) run.addArg("--benchmark");
        run.step.dependOn(&install_test_renderer.step);
        run.step.dependOn(&install_test_app.step);
        const step = if (benchmark)
            b.step("benchmark-wasm", "Benchmark Wasm in Chromium through zig-cdp")
        else
            b.step("chromium-unit", "Run browser JavaScript and Wasm tests through zig-cdp");
        step.dependOn(&run.step);
    }
    if (check_wasm_size) test_step.dependOn(&run_size_checker.step);
    const strip_wasm_names_tests = b.addTest(.{ .root_module = strip_module });
    test_step.dependOn(&b.addRunArtifact(strip_wasm_names_tests).step);
    const size_checker_tests = b.addTest(.{
        .root_module = b.createModule(.{
            .root_source_file = b.path("tools/check_wasm_size.zig"),
            .target = b.graph.host,
            .optimize = .debug,
        }),
    });
    test_step.dependOn(&b.addRunArtifact(size_checker_tests).step);

    const extension_packager_tests = b.addTest(.{
        .root_module = b.createModule(.{
            .root_source_file = b.path("tools/package_extension.zig"),
            .imports = &.{.{ .name = "archive_writer", .module = archive_writer }},
            .target = b.graph.host,
            .optimize = .debug,
        }),
    });
    test_step.dependOn(&b.addRunArtifact(extension_packager_tests).step);

    const pin_dependencies_tests = b.addTest(.{
        .root_module = b.createModule(.{
            .root_source_file = b.path("tools/pin_dependencies.zig"),
            .target = b.graph.host,
            .optimize = .debug,
        }),
    });
    test_step.dependOn(&b.addRunArtifact(pin_dependencies_tests).step);

    const package_version_tests = b.addTest(.{
        .root_module = b.createModule(.{
            .root_source_file = b.path("tools/package_version.zig"),
            .target = b.graph.host,
            .optimize = native_test_optimize,
        }),
    });
    const version_integrity = b.addSystemCommand(&.{ "sha256sum", "--check", "--quiet", "tools/vendor/package_version.SHA256SUMS" });
    version_integrity.setCwd(b.path("."));
    const run_version_tests = b.addRunArtifact(package_version_tests);
    run_version_tests.setCwd(b.path("."));
    run_version_tests.step.dependOn(&version_integrity.step);
    b.step("test-package-version", "Verify shared version source and configured release fields").dependOn(&run_version_tests.step);
    test_step.dependOn(&run_version_tests.step);

    const render_html_tests_root = b.createModule(.{
        .root_source_file = b.path("tools/render_html.zig"),
        .target = b.graph.host,
        .optimize = .debug,
        .imports = &.{
            .{ .name = "renderer_core", .module = rendererCoreModule(b, b.graph.host, .debug, syntax_inclusions, syntax_exclusions) },
            .{ .name = "viewer_assets", .module = assets_module },
            .{ .name = "app_core", .module = app_core },
        },
    });
    const render_html_tests = b.addTest(.{ .root_module = render_html_tests_root });
    test_step.dependOn(&b.addRunArtifact(render_html_tests).step);

    const unicode_generator = b.addExecutable(.{
        .name = "generate-unicode-slug-data",
        .root_module = b.createModule(.{
            .root_source_file = b.path("tools/gen_unicode_slug_data.zig"),
            .target = b.graph.host,
            .optimize = .debug,
        }),
    });
    const run_unicode_generator = b.addRunArtifact(unicode_generator);
    run_unicode_generator.setCwd(b.path("."));
    const unicode_step = b.step("generate-unicode", "Regenerate focused Unicode slug tables");
    unicode_step.dependOn(&run_unicode_generator.step);

    const grapheme_generator = b.addExecutable(.{
        .name = "gen_editor_graphemes",
        .root_module = b.createModule(.{
            .root_source_file = b.path("tools/gen_editor_graphemes.zig"),
            .target = b.graph.host,
        }),
    });
    const run_grapheme_generator = b.addRunArtifact(grapheme_generator);
    run_grapheme_generator.setCwd(b.path("."));
    run_grapheme_generator.addPassthruArgs();
    b.step("generate-editor-graphemes", "Regenerate editor grapheme tables from a Unicode 16.0 UCD directory")
        .dependOn(&run_grapheme_generator.step);
}

fn addSite(b: *std.Build, input: struct {
    app: std.Build.LazyPath,
    renderer: std.Build.LazyPath,
    renderer_core: *std.Build.Module,
    app_core: *std.Build.Module,
    assets: *std.Build.Module,
    test_step: *std.Build.Step,
}) void {
    const gui = @import("zg_gui");
    const host = b.dependency("zg_gui", .{ .@"static-only" = true, .target = b.graph.host });
    const index = b.createModule(.{
        .root_source_file = b.path("tools/generate_site_index.zig"),
        .target = b.graph.host,
        .optimize = .debug,
        .imports = &.{.{ .name = "zg_gui", .module = host.module("zg_gui") }},
    });
    gui.addTemplate(b, .{ .dependency = host, .owner = index, .name = "example_button", .source = b.path("site/example-button.gui.html") });
    gui.addTemplate(b, .{ .dependency = host, .owner = index, .name = "example_editor", .source = b.path("site/example-editor.gui.html") });
    input.test_step.dependOn(&b.addRunArtifact(b.addTest(.{ .root_module = index })).step);
    const generate = b.addRunArtifact(b.addExecutable(.{ .name = "generate-site-index", .root_module = index }));
    const page = generate.addOutputFileArg("index.html");
    generate.addFileArg(b.path("site/index.html"));
    inline for (.{ "field-notes", "math", "diagrams", "code" }) |name|
        generate.addFileArg(b.path("site/examples/" ++ name ++ ".md"));

    const documents = b.addRunArtifact(b.addExecutable(.{
        .name = "generate-site-documents",
        .root_module = b.createModule(.{
            .root_source_file = b.path("tools/generate_site_documents.zig"),
            .target = b.graph.host,
            .optimize = .debug,
            .imports = &.{
                .{ .name = "renderer_core", .module = input.renderer_core },
                .{ .name = "viewer_assets", .module = input.assets },
                .{ .name = "app_core", .module = input.app_core },
            },
        }),
    }));
    documents.addFileArg(b.path("PRIVACY.md"));
    documents.addFileArg(b.path("LICENSE"));
    const privacy = documents.addOutputFileArg("privacy.html");
    const license = documents.addOutputFileArg("license.html");
    const math_css = documents.addOutputFileArg("math.css");
    const tree = gui.addStaticSite(b, .{
        .dependency = host,
        .pages = &.{.{ .path = "index.html", .source = page }},
        .assets = &.{
            .{ .path = "site.css", .source = b.path("site/site.css") },
            .{ .path = "playground.js", .source = b.path("site/playground.js") },
            .{ .path = "fonts/inter.woff2", .source = b.path("site/fonts/inter.woff2") },
            .{ .path = "fonts/plex-mono.woff2", .source = b.path("site/fonts/plex-mono.woff2") },
            .{ .path = "engine/app.wasm", .source = input.app },
            .{ .path = "engine/renderer.wasm", .source = input.renderer },
            .{ .path = "engine/content.css", .source = b.path("extension/css/content.css") },
            .{ .path = "engine/math.css", .source = math_css },
            .{ .path = "engine/fonts/ZigMathSTIX.woff2", .source = b.path("extension/css/fonts/ZigMathSTIX.woff2") },
            .{ .path = "engine/app.js", .source = b.path("extension/js/app.js") },
            .{ .path = "engine/wasm.js", .source = b.path("extension/js/wasm.js") },
            .{ .path = "engine/sanitizer.js", .source = b.path("extension/js/sanitizer.js") },
            .{ .path = "engine/standalone.js", .source = b.path("extension/js/standalone.js") },
            .{ .path = "engine/docx.js", .source = b.path("extension/js/docx.js") },
        },
        .files = &.{
            .{ .path = "privacy.html", .source = privacy },
            .{ .path = "license.html", .source = license },
            .{ .path = ".nojekyll", .source = b.addWriteFiles().add("empty", "") },
            .{ .path = "orbit-atlas.webp", .source = b.path("site/orbit-atlas.webp") },
            .{ .path = "icons/favicon.svg", .source = b.path("extension/icons/favicon.svg") },
            .{ .path = "icons/icon32.png", .source = b.path("extension/icons/icon32.png") },
            .{ .path = "icons/icon128.png", .source = b.path("extension/icons/icon128.png") },
            .{ .path = "licenses/inter-LICENSE.txt", .source = b.path("site/fonts/inter-LICENSE.txt") },
            .{ .path = "licenses/plex-mono-LICENSE.txt", .source = b.path("site/fonts/plex-mono-LICENSE.txt") },
            .{ .path = "licenses/OFL.txt", .source = b.path("extension/css/fonts/OFL.txt") },
            .{ .path = "licenses/LICENSE", .source = b.path("LICENSE") },
            .{ .path = "licenses/unicode.txt", .source = b.path("docs/UNICODE_LICENSE.md") },
            .{ .path = "licenses/scripty.txt", .source = b.path("extension/licenses/scripty.txt") },
            .{ .path = "licenses/zig-html-tokenizer.txt", .source = b.path("extension/licenses/zig-html-tokenizer.txt") },
            .{ .path = "licenses/zig-mermaid-viewer.txt", .source = b.path("extension/licenses/zig-mermaid-viewer.txt") },
            .{ .path = "licenses/zig-regex.txt", .source = b.path("extension/licenses/zig-regex.txt") },
            .{ .path = "licenses/ziggy.txt", .source = b.path("extension/licenses/ziggy.txt") },
        },
    });
    const at_prefix = b.option(bool, "site-at-prefix", "Put the website at the installation prefix") orelse false;
    b.step("site", "Build the static website with its document-only engine").dependOn(&b.addInstallDirectory(.{
        .source_dir = tree,
        .install_dir = .prefix,
        .install_subdir = if (at_prefix) "" else "site",
    }).step);
}

fn formulaLogoModule(
    b: *std.Build,
    target: std.Build.ResolvedTarget,
    optimize: std.builtin.OptimizeMode,
) *std.Build.Module {
    const math_typesetter = b.dependency("math_typesetter", .{
        .target = target,
        .optimize = optimize,
    }).module("math_typesetter");
    return b.createModule(.{
        .root_source_file = b.path("tools/generate_formula_logo.zig"),
        .target = target,
        .optimize = optimize,
        .imports = &.{.{ .name = "math_typesetter", .module = math_typesetter }},
    });
}

fn addApplicationWasm(
    b: *std.Build,
    strip_wasm_names: *std.Build.Step.Compile,
    assets: *std.Build.Module,
    target: std.Build.ResolvedTarget,
    client: enum { extension, website },
) std.Build.LazyPath {
    const options = b.addOptions();
    options.addOption(bool, "website", client == .website);
    const module = b.createModule(.{
        .root_source_file = b.path("src/app/wasm.zig"),
        .target = target,
        .optimize = .small,
        .single_threaded = true,
        .strip = true,
    });
    module.addImport("viewer_assets", assets);
    module.addOptions("app_options", options);
    module.export_symbol_names = &.{ "appVersion", "appStatus", "appOutputLength", "appRelease", "appAllocate", "appAllocateDocx", "appDispatch" };
    const wasm = b.addExecutable(.{ .name = "app", .root_module = module });
    wasm.entry = .disabled;
    const strip = b.addRunArtifact(strip_wasm_names);
    strip.addFileArg(wasm.getEmittedBin());
    return strip.addOutputFileArg("app.wasm");
}

fn addWasmRenderer(
    b: *std.Build,
    strip_wasm_names: *std.Build.Step.Compile,
    name: []const u8,
    target: std.Build.ResolvedTarget,
    optimize: std.builtin.OptimizeMode,
    syntax_inclusions: []const u8,
    syntax_exclusions: []const u8,
) std.Build.LazyPath {
    const markdown = b.dependency("markdown_parser", .{
        .target = target,
        .optimize = optimize,
    }).module("markdown");
    const math_typesetter = b.dependency("math_typesetter", .{
        .target = target,
        .optimize = optimize,
    }).module("math_typesetter");
    const mermaid_viewer = b.dependency("mermaid_viewer", .{
        .target = target,
        .optimize = optimize,
    }).module("mermaid_viewer");
    const native_syntax = nativeSyntaxDependency(b, target, optimize, syntax_inclusions, syntax_exclusions);
    const regex = b.dependency("regex", .{
        .target = target,
        .optimize = optimize,
    }).module("regex");
    const renderer_module = b.createModule(.{
        .root_source_file = b.path("src/renderer.zig"),
        .target = target,
        .optimize = optimize,
        .single_threaded = true,
        .strip = optimize != .debug,
        .imports = rendererImports(b, markdown, math_typesetter, mermaid_viewer, native_syntax, regex),
    });
    renderer_module.export_symbol_names = &.{
        "allocateSource",
        "renderMarkdown",
        "renderMarkdownDocument",
        "renderTextExportHtml",
        "renderSource",
        "editorSetSource",
        "editorSetSelection",
        "editorOccurrenceAction",
        "editorOccurrenceCount",
        "editorMove",
        "editorMoveNamed",
        "editorSelectionStart",
        "editorSelectionEnd",
        "editorSearch",
        "editorSearchMatchCount",
        "editorSearchSnapshot",
        "editorSearchMatchStart",
        "editorSearchMatchEnd",
        "editorSearchActiveIndex",
        "editorSearchTruncated",
        "editorSearchMove",
        "editorClearSearch",
        "editorSubstitute",
        "editorSourcePointer",
        "editorSourceLength",
        "editorDocumentAction",
        "editorLineForOffset",
        "editorLineStart",
        "editorHeadings",
        "editorInput",
        "editorTimedInput",
        "editorTextCommand",
        "editorRender",
        "renderedLength",
        "errorCode",
        "releaseSource",
        "releaseOutput",
        "releaseEditor",
    };
    const renderer = b.addExecutable(.{
        .name = name,
        .root_module = renderer_module,
    });
    renderer.entry = .disabled;
    if (optimize == .debug) return renderer.getEmittedBin();

    const run_strip = b.addRunArtifact(strip_wasm_names);
    run_strip.addFileArg(renderer.getEmittedBin());
    return run_strip.addOutputFileArg(b.fmt("{s}.wasm", .{name}));
}

fn addNativeRenderer(b: *std.Build, core: *std.Build.Module) *std.Build.Module {
    const options = b.addOptions();
    options.addOption([]const u8, "version", release_version);
    const module = b.addModule("renderer", .{
        .root_source_file = b.path("src/native_renderer.zig"),
        .target = core.resolved_target.?,
        .optimize = core.optimize.?,
    });
    module.addImport("core", core);
    module.addOptions("renderer_build", options);
    return module;
}

fn rendererCoreModule(
    b: *std.Build,
    target: std.Build.ResolvedTarget,
    optimize: std.builtin.OptimizeMode,
    syntax_inclusions: []const u8,
    syntax_exclusions: []const u8,
) *std.Build.Module {
    return b.createModule(.{
        .root_source_file = b.path("src/renderer.zig"),
        .target = target,
        .optimize = optimize,
        .imports = rendererImports(
            b,
            b.dependency("markdown_parser", .{
                .target = target,
                .optimize = optimize,
            }).module("markdown"),
            b.dependency("math_typesetter", .{
                .target = target,
                .optimize = optimize,
            }).module("math_typesetter"),
            b.dependency("mermaid_viewer", .{
                .target = target,
                .optimize = optimize,
            }).module("mermaid_viewer"),
            nativeSyntaxDependency(b, target, optimize, syntax_inclusions, syntax_exclusions),
            b.dependency("regex", .{
                .target = target,
                .optimize = optimize,
            }).module("regex"),
        ),
    });
}

fn nativeSyntaxDependency(
    b: *std.Build,
    target: std.Build.ResolvedTarget,
    optimize: std.builtin.OptimizeMode,
    syntax_inclusions: []const u8,
    syntax_exclusions: []const u8,
) *std.Build.Dependency {
    return b.dependency("native_syntax", .{
        .target = target,
        .optimize = optimize,
        .@"backend-ziggy" = true,
        .@"backend-ziggy-schema" = true,
        .@"backend-scripty" = true,
        .@"backend-html" = true,
        .@"backend-xml" = true,
        .@"backend-css" = true,
        .@"backend-superhtml" = true,
        .@"backend-markdown" = true,
        .@"size-analysis-include-backends" = syntax_inclusions,
        .@"size-analysis-exclude-backends" = syntax_exclusions,
    });
}

fn rendererImports(
    b: *std.Build,
    markdown: *std.Build.Module,
    math_typesetter: *std.Build.Module,
    mermaid_viewer: *std.Build.Module,
    native_syntax: *std.Build.Dependency,
    regex: *std.Build.Module,
) []const std.Build.Module.Import {
    // Rendering and Markdown highlighting share the viewer's pinned parser.
    native_syntax.module("native_syntax_markdown").addImport("markdown", markdown);
    return b.allocator.dupe(std.Build.Module.Import, &.{
        .{ .name = "markdown", .module = markdown },
        .{ .name = "math_typesetter", .module = math_typesetter },
        .{ .name = "mermaid_viewer", .module = mermaid_viewer },
        .{ .name = "native_syntax", .module = native_syntax.module("native_syntax") },
        .{ .name = "native_syntax_registry", .module = native_syntax.module("native_syntax_registry") },
        .{ .name = "regex", .module = regex },
    }) catch @panic("out of memory");
}
