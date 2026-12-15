//! Check the local Pages build or a deployed URL using an isolated zig-cdp browser.
const std = @import("std");
const cdp = @import("cdp");
const journey = cdp.journey;
const Page = journey.Page;
const server = @import("site_server.zig");

pub fn main(init: std.process.Init) !void {
    const arena = init.arena.allocator();
    const args = try init.minimal.args.toSlice(arena);
    const preview = args.len > 1 and std.mem.eql(u8, args[1], "--serve");
    if (args.len > 3 or (!preview and args.len > 2)) return error.ExpectedURLOrServePort;
    if (args.len == 2 and std.mem.eql(u8, args[1], "--help")) {
        std.debug.print("website [URL]          Test zig-out/site or a deployed URL\nwebsite --serve [PORT] Preview zig-out/site on loopback (default 8794)\n", .{});
        return;
    }
    if (!preview and args.len == 2) {
        const base = try arena.print("{s}/", .{std.mem.trimEnd(u8, args[1], "/")});
        return run(init, base);
    }

    const port: u16 = if (args.len == 3) try std.fmt.parseInt(u16, args[2], 10) else if (preview) 8794 else 0;
    var local = try server.init(init, port);
    defer local.deinit();
    try local.start();
    const base = try arena.print("http://127.0.0.1:{d}/", .{local.address().getPort()});
    if (preview) {
        std.debug.print("Preview at {s} (Ctrl+C to stop)\n", .{base});
        var stop: std.Io.Event = .unset;
        return stop.wait(init.io);
    }
    try run(init, base);
    local.stopAndJoin();
    if (local.snapshot().first_error) |err| return err;
}

fn run(init: std.process.Init, base: []const u8) !void {
    const uri = try std.Uri.parse(base);
    if (uri.host == null or uri.user != null or uri.query != null or uri.fragment != null or
        !(std.mem.eql(u8, uri.scheme, "http") or std.mem.eql(u8, uri.scheme, "https"))) return error.ExpectedSiteURL;
    const origin = try init.arena.allocator().print("{f}", .{uri.fmt(.{ .scheme = true, .authority = true })});
    const options: journey.Browser.Options = .{
        .executable = init.environ_map.get("CHROME_EXE"),
    };
    // A cold runner can exceed zig-cdp's ten-second startup limit. It cleans
    // up the timed-out process and profile before we try a fresh one.
    const browser = journey.Browser.startWithOptions(init.arena.allocator(), init.io, options) catch |err| retry: {
        if (err != error.BrowserLaunchTimeout) return err;
        std.debug.print("Browser launch timed out. Retrying once with a fresh profile.\n", .{});
        break :retry try journey.Browser.startWithOptions(init.arena.allocator(), init.io, options);
    };
    defer browser.stop();
    const page = try browser.page(&.{origin});
    defer page.close();
    var diagnostics: cdp.agent.Diagnostics = .{};
    var input = try cdp.agent.Page.init(page.a, page.io, &page.socket, 90000, &diagnostics);
    defer input.deinit();

    try page.goto(try page.a.print("{s}?utm_source=ziggit", .{base}));
    try page.wait(ready);
    try check(page, "document.documentElement.style.scrollBehavior='auto'; Promise.all([document.fonts.ready, document.querySelector('.intro img').decode()]).then(() => true)");
    try branding(page);
    try assetRevision(page);
    try check(page, dark);
    try check(page,
        \\getComputedStyle(document.documentElement).colorScheme === 'dark' &&
        \\document.querySelector('meta[name=theme-color]').content === '#121212' &&
        \\getComputedStyle(document.querySelector('.toolbar')).backgroundColor === 'rgb(22, 27, 34)'
    );
    for ([_]u32{ 320, 375, 390, 700, 720, 820, 1024, 1440 }) |width| {
        try input.emulateViewport(.{ .width = width, .height = 840 });
        errdefer std.debug.print("Layout check failed at {d}px\n", .{width});
        try check(page, "[...document.querySelectorAll('html,.toolbar,.examples,.wrap:not(.intro)')].every(e => e.scrollWidth <= e.clientWidth + 1)");
    }
    input.clearViewport();
    const original = journey.str(try page.eval(source));
    if (original.len == 0) return error.EmptyExample;
    try edit(page, &input, original);
    try downloads(page, original);
    try input.emulateViewport(.{ .width = 375, .height = 840 });
    try page.css("[data-open=export]").click();
    try check(page, "getComputedStyle(document.querySelector('#formats')).backgroundColor === 'rgb(22, 27, 34)'");
    try input.press(null, "Escape");
    try check(page, "document.querySelector('#formats').hidden");
    try page.css("[data-open=math]").click();
    try check(page, "document.querySelectorAll('#zig-md-document math').length >= 2");
    try page.css("details:last-of-type summary").click();
    try check(page, "document.querySelector('details:last-of-type').open");
    input.clearViewport();

    for ([_][]const u8{ "privacy.html", "license.html" }) |path| {
        try check(page, try page.a.print("!!document.querySelector('a[href=\"{s}\"]')", .{path}));
        try page.goto(try page.a.print("{s}{s}", .{ base, path }));
        try check(page, dark);
        try check(page, "!!document.querySelector('#zig-md-document h1') && !!document.querySelector('a[href=\"./\"]')");
        try page.goto(try page.a.print("{s}?utm_source=unknown", .{base}));
        try page.wait(ready);
    }
    try std.testing.expectEqualStrings(original, journey.str(try page.eval(source)));
    try check(page, "new URL(document.querySelector('.install').href).searchParams.get('utm_source') === 'project_site'");
    try healthy(page);
    for (page.requests.items) |request| {
        if (request.status > 0) break;
    } else return error.MissingNetworkObservations;
    std.debug.print("{s} via zig-cdp: playground checks passed at {s}\n", .{ browser.version, base });
}

const ready = "!!document.querySelector('#indicator.ready')";
const source = "document.querySelector('#input').value";
const dark = "document.documentElement.dataset.zigMarkdownTheme === 'dark' && getComputedStyle(document.body).backgroundColor === 'rgb(18, 18, 18)'";
const preview_content = "['math','svg','table'].every(s => document.querySelector('#zig-md-document '+s))";

fn check(page: *Page, expression: []const u8) !void {
    if (journey.boolean(try page.eval(expression))) return;
    std.debug.print("Website assertion failed at {s}\n{s}\n", .{ try page.url(), expression });
    return error.WebsiteAssertionFailed;
}

fn healthy(page: *Page) !void {
    for (page.errors.items) |message| {
        std.debug.print("Uncaught exception: {s}\n", .{message});
        return error.BrowserException;
    }
    for (page.requests.items) |request| {
        if (request.status >= 400 or request.failed) {
            std.debug.print("HTTP {d} for {s}\n", .{ request.status, request.url });
            return error.HttpFailure;
        }
    }
}

fn branding(page: *Page) !void {
    const icons = [_][3][]const u8{
        .{ "link[rel=icon][type='image/svg+xml']", "href", "favicon.svg" },
        .{ "link[rel=icon][type='image/png']", "href", "icon32.png" },
        .{ ".brand img", "src", "icon128.png" },
    };
    for (icons) |icon| {
        const path = try page.a.print("icons/{s}", .{icon[2]});
        try std.testing.expectEqualStrings(path, journey.str(try page.css(icon[0]).attribute(icon[1])));
        const expected = try std.Io.Dir.cwd().readFileAlloc(page.io, try page.a.print("extension/{s}", .{path}), page.a, .limited(1024 * 1024));
        const encoded = journey.str(try page.evaluate(
            \\async url => {
            \\  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
            \\  return btoa(String.fromCharCode(...bytes));
            \\}
        , path));
        const encoder = std.base64.standard.Encoder;
        const buffer = try page.a.alloc(u8, encoder.calcSize(expected.len));
        if (!std.mem.eql(u8, encoded, encoder.encode(buffer, expected))) {
            std.debug.print("Website and extension icons differ at {s}\n", .{path});
            return error.IconMismatch;
        }
    }
    try check(page,
        \\(async () => {
        \\  const icon = await (await fetch('icons/favicon.svg')).text();
        \\  const brand = new DOMParser().parseFromString(icon, 'image/svg+xml').querySelector('rect').getAttribute('fill');
        \\  return getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() === brand;
        \\})()
    );
    try check(page,
        \\document.querySelector('meta[property="og:image"]').content ===
        \\  new URL(document.querySelector('.intro img').getAttribute('src'), document.querySelector('link[rel=canonical]').href).href
    );
    try check(page,
        \\document.querySelectorAll('.install').length === 2 && [...document.querySelectorAll('.install')].every(link => {
        \\  const dest = new URL(link.href);
        \\  return dest.host === 'chromewebstore.google.com' && dest.pathname.endsWith('/iailjfihfppidhdaclkhgjihgnkafkdd')
        \\    && dest.searchParams.get('utm_source') === 'ziggit';
        \\})
    );
}

// Compare the actual module fetches with the URLs in the generated page.
// Relative syntax here also checks deployments below a repository subpath.
fn assetRevision(page: *Page) !void {
    try check(page,
        \\(() => {
        \\  const entry = document.querySelector('script[src$="/playground.js"]')?.getAttribute('src');
        \\  if (!/^assets\/[0-9a-f]{64}\/playground\.js$/.test(entry)) return false;
        \\  const base = new URL('./', new URL(entry, document.baseURI)).href;
        \\  const urls = performance.getEntriesByType('resource').map(r => r.name);
        \\  const engine = ['app.wasm', 'renderer.wasm'].map(name => base + 'engine/' + name);
        \\  return engine.every(url => urls.includes(url))
        \\    && urls.filter(url => /\.(js|css|wasm|woff2)(\?|$)/.test(url)).every(url => url.startsWith(base))
        \\    && !document.querySelector('[data-node-id], [data-zg-app]')
        \\    && document.querySelectorAll('textarea[data-source]').length === 4;
        \\})()
    );
}

fn edit(page: *Page, input: *cdp.agent.Page, original: []const u8) !void {
    try check(page, preview_content);
    const before = page.requests.items.len;
    const sample = "# My field notes\n\n**Telescope**\n\n![Moon](https://example.org/moon.png)";
    try page.css("#input").fill(sample);
    try page.wait("document.querySelector('#zig-md-document h1')?.innerText.endsWith('My field notes')");
    try check(page,
        \\document.querySelector('#zig-md-document strong').innerText === 'Telescope' &&
        \\!document.querySelector('#zig-md-document img')
    );
    try page.css("[data-example=math]").click();
    try check(page, "document.querySelectorAll('#zig-md-document math').length >= 2");
    const math_source = journey.str(try page.eval(source));
    try page.css("#input").fill("# Edited equation");
    try page.css("[data-example=code]").click();
    try check(page, "!!document.querySelector('#zig-md-document pre code .syntax-keyword')");
    try page.css("[data-example=diagrams]").click();
    try check(page, "document.querySelectorAll('#zig-md-document svg').length >= 2");
    try page.css("[data-example=math]").click();
    try std.testing.expectEqualStrings("# Edited equation", journey.str(try page.eval(source)));
    try check(page,
        \\document.querySelectorAll('#input').length === 1 && document.querySelector('#input').checkVisibility() &&
        \\document.querySelector('label[for=input]').control === document.querySelector('#input') &&
        \\document.querySelector('[data-example=math]').getAttribute('aria-pressed') === 'true'
    );
    try page.css("#reset").click();
    try std.testing.expectEqualStrings(math_source, journey.str(try page.eval(source)));
    try page.css("[data-example=notes]").click();
    try std.testing.expectEqualStrings(sample, journey.str(try page.eval(source)));
    try page.css("#reset").click();
    try std.testing.expectEqualStrings(original, journey.str(try page.eval(source)));
    try page.css("#copy-source").click();
    try page.wait("document.querySelector('#message').textContent === 'Markdown copied'");
    _ = try page.eval("document.querySelector('#input').focus(); document.querySelector('#input').select()");
    try input.press(null, "Backspace");
    try check(page, source ++ " === ''");
    try input.press(null, "Control+v");
    try std.testing.expectEqualStrings(original, journey.str(try page.eval(source)));
    try page.css("#expand-demo").click();
    try check(page, "getComputedStyle(document.querySelector('.expanded')).backgroundColor === 'rgb(18, 18, 18)'");
    try input.press(null, "Escape");
    try check(page, "document.querySelector('#expand-demo').getAttribute('aria-pressed') === 'false'");
    if (page.requests.items.len != before) {
        std.debug.print("Editing triggered a request for {s}\n", .{page.requests.items[before].url});
        return error.UnexpectedRequest;
    }
}

fn download(page: *Page, comptime extension: []const u8) ![]const u8 {
    try page.css("#export").click();
    const filename = "field-notes." ++ extension;
    const path = try page.a.print("{s}/{s}", .{ page.browser.workspace, filename });
    const result = try page.download(page.css("[data-format=" ++ extension ++ "]"), path);
    try std.testing.expectEqualStrings(filename, journey.str(journey.field(result, "filename")));
    return path;
}

fn downloads(page: *Page, original: []const u8) !void {
    const cwd = std.Io.Dir.cwd();
    const markdown = try cwd.readFileAlloc(page.io, try download(page, "md"), page.a, .limited(1024 * 1024));
    try std.testing.expectEqualStrings(original, markdown);
    try checkWord(page, try download(page, "docx"));
    const html = try cwd.readFileAlloc(page.io, try download(page, "html"), page.a, .limited(20 * 1024 * 1024));

    // An isolated blank page has no base URL and no permitted network origins.
    const offline = try page.browser.page(&.{});
    defer offline.close();
    var diagnostics: cdp.agent.Diagnostics = .{};
    var input = try cdp.agent.Page.init(offline.a, offline.io, &offline.socket, 10000, &diagnostics);
    defer input.deinit();
    try input.content(html);
    try check(offline, dark);
    try check(offline, preview_content);
    try check(offline, "!!document.querySelector('#zig-md-toc nav a')");
    try check(offline, "!performance.getEntriesByType('resource').some(r => /^https?:/.test(r.name))");
    try healthy(offline);
}

fn checkWord(page: *Page, path: []const u8) !void {
    const file = try std.Io.Dir.cwd().openFile(page.io, path, .{});
    defer file.close(page.io);
    var buffer: [8192]u8 = undefined;
    var reader = file.reader(page.io, &buffer);
    var zip = try std.zip.Iterator.init(&reader);
    var filename: [512]u8 = undefined;
    while (try zip.next()) |entry| {
        const name = try entry.getFilename(&reader, &filename, .{});
        if (!std.mem.eql(u8, name, "word/document.xml")) continue;
        if (entry.uncompressed_size > 4 * 1024 * 1024) return error.WordDocumentTooLarge;
        var xml = std.Io.Writer.fixed(try page.a.alloc(u8, @intCast(entry.uncompressed_size)));
        try entry.extractTo(&reader, &xml);
        if (std.mem.indexOf(u8, xml.buffered(), "A moon in orbit") == null or
            std.mem.indexOf(u8, xml.buffered(), "<w:tbl>") == null) return error.MissingWordContent;
        return;
    }
    return error.MissingWordDocument;
}
