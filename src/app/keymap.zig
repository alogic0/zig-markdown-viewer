// Overrides identify default bindings by their key and context, never by array
// position. Upgrades can add or reorder defaults without moving a user's edit.
const std = @import("std");
const commands = @import("commands.zig");
const Binding = commands.Binding;
const eq = std.mem.eql;
const Value = std.json.Value;
const Slot = struct { id: []const u8, command: []const u8, original: ?Binding };

fn flag(v: ?bool) []const u8 {
    return if (v) |b| (if (b) "1" else "0") else "*";
}
const slots = blk: {
    @setEvalBranchQuota(100000);
    var all: []const Slot = &.{};
    for (commands.bindings) |b| {
        const scope = if (b.context) |c| @tagName(c) else "any";
        const id = std.fmt.comptimePrint("{s}/{s}/{s}/{s}{s}{s}/{s}", .{ b.command, scope, flag(b.search_open), flag(b.primary), flag(b.alt), flag(b.shift), b.key });
        const platform_id = if (b.mac) |mac| id ++ (if (mac) "@mac" else "@other") else id;
        all = all ++ [_]Slot{.{ .id = platform_id, .command = b.command, .original = b }};
    }
    for (commands.definitions) |d| {
        for (commands.bindings) |b| {
            if (eq(u8, b.command, d.id)) break;
        } else all = all ++ [_]Slot{.{ .id = d.id, .command = d.id, .original = null }};
    }
    break :blk all;
};

const Chord = struct { key: []const u8, primary: bool = false, alt: bool = false, shift: bool = false };
// Own short key names separately from the short-lived DOM/JSON request.
const Edit = struct {
    changed: bool = false,
    key: [32]u8 = undefined,
    len: u8 = 0,
    primary: bool = false,
    alt: bool = false,
    shift: bool = false,

    fn set(value: ?Chord) Edit {
        var edit: Edit = .{ .changed = true };
        if (value) |c| {
            edit.len = @intCast(c.key.len);
            @memcpy(edit.key[0..edit.len], c.key);
            edit.primary = c.primary;
            edit.alt = c.alt;
            edit.shift = c.shift;
        }
        return edit;
    }

    fn chord(edit: *const Edit) ?Chord {
        if (edit.len == 0) return null;
        return .{ .key = edit.key[0..edit.len], .primary = edit.primary, .alt = edit.alt, .shift = edit.shift };
    }
};

pub const BindingBuffer = [slots.len]Binding;
pub const Map = struct {
    edits: [slots.len]Edit = @splat(.{}),
    future: bool = false,

    fn binding(self: *const Map, i: usize) ?Binding {
        const edit = &self.edits[i];
        if (!edit.changed) return slots[i].original;
        const chord = edit.chord() orelse return null;
        var b = slots[i].original orelse Binding{ .key = "", .command = slots[i].command, .context = if (commands.markdownOnly(slots[i].command)) .source else null };
        b.custom = true;
        b.key = chord.key;
        b.primary = chord.primary;
        b.alt = chord.alt;
        b.shift = chord.shift;
        return b;
    }

    pub fn active(self: *const Map, buffer: *BindingBuffer, mac: bool) []const Binding {
        var len: usize = 0;
        for (slots, 0..) |_, i| if (self.binding(i)) |b| {
            if (b.mac != null and b.mac.? != mac) continue;
            buffer[len] = b;
            len += 1;
        };
        return buffer[0..len];
    }

    fn assign(self: *Map, i: usize, edit: Edit) void {
        self.edits[i] = edit;
        if (slots[i].original) |default| {
            if (self.binding(i)) |b| {
                if (std.ascii.eqlIgnoreCase(default.key, b.key) and default.primary == b.primary and
                    default.alt == b.alt and default.shift == b.shift) self.edits[i] = .{};
            }
        } else if (edit.len == 0) self.edits[i] = .{};
    }

    fn conflict(self: *const Map, i: usize) ?usize {
        const a = self.binding(i) orelse return null;
        for (slots, 0..) |_, j| {
            if (i == j) continue;
            if (self.binding(j)) |b| {
                if (commands.overlaps(a, b)) return j;
            }
        }
        return null;
    }

    fn recover(self: *Map) void {
        // Restoring a default can uncover another stale override after an upgrade.
        while (true) {
            var invalid: [slots.len]bool = @splat(false);
            var changed = false;
            for (self.edits, 0..) |edit, i| if (edit.changed and self.conflict(i) != null) {
                invalid[i] = true;
                changed = true;
            };
            if (!changed) return;
            for (invalid, 0..) |bad, i| if (bad) {
                self.edits[i] = .{};
            };
        }
    }
};

fn field(v: Value, key: []const u8) Value {
    return if (v == .object) v.object.get(key) orelse .null else .null;
}
fn is(v: Value, key: []const u8) bool {
    return v == .string and eq(u8, v.string, key);
}
fn index(v: Value) ?usize {
    for (slots, 0..) |slot, i| if (is(v, slot.id)) return i;
    // A previously unbound command used its bare ID. If a release adds a
    // default, migrate the user's customization to its primary default slot.
    for (slots, 0..) |slot, i| if (is(v, slot.command)) return i;
    return null;
}

fn allowed(c: Chord, original: ?Binding) bool {
    if (c.key.len == 0 or c.key.len > 32) return false;
    // Tab and F6 keep their browser focus behavior; Escape cancels capture.
    if (c.key.len >= 2 and c.key.len <= 3 and c.key[0] == 'F') {
        const n = std.fmt.parseInt(u8, c.key[1..], 10) catch return false;
        return n >= 1 and n <= 24 and n != 6;
    }
    if (!c.primary and !c.alt) {
        if (original == null or original.?.context != .source) return false;
        for ([_][]const u8{ "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown" }) |key| {
            if (eq(u8, c.key, key)) return true;
        }
        return false;
    }
    for ([_][]const u8{ "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", "Backspace", "Delete", "Enter", "Insert" }) |key|
        if (eq(u8, c.key, key)) return true;
    const len = std.unicode.utf8ByteSequenceLength(c.key[0]) catch return false;
    if (len != c.key.len) return false;
    const cp = std.unicode.utf8Decode(c.key) catch return false;
    return cp >= 0x20 and !(cp >= 0x7f and cp <= 0x9f);
}

fn proposed(allocator: std.mem.Allocator, v: Value, i: usize) !?Edit {
    if (v != .object or !v.object.contains("chord")) return null;
    const value = field(v, "chord");
    if (value == .null) return Edit.set(null);
    const parsed = std.json.parseFromValue(Chord, allocator, value, .{}) catch |err| switch (err) {
        error.OutOfMemory => return err,
        else => return null,
    };
    defer parsed.deinit();
    var c = parsed.value;
    if (!allowed(c, slots[i].original)) return null;
    c.key = commands.normalizedKey(c.key, c.shift);
    var edit = Edit.set(c);
    if (edit.len == 1) edit.key[0] = std.ascii.toLower(edit.key[0]);
    return edit;
}

fn load(allocator: std.mem.Allocator, storage: Value) !Map {
    var map: Map = .{};
    const version = field(storage, "version");
    if (version != .integer or version.integer != 1) {
        map.future = version == .integer and version.integer > 1;
        return map;
    }
    const list = field(storage, "overrides");
    if (list != .array or list.array.items.len > slots.len * 4) return map;
    for (list.array.items) |record| {
        const i = index(field(record, "slot")) orelse continue;
        if (try proposed(allocator, record, i)) |edit| map.assign(i, edit);
    }
    map.recover();
    return map;
}

fn slotLabel(arena: std.mem.Allocator, mac: bool, current: ?Binding, original: ?Binding, changed: bool) ![]const u8 {
    const name = if (current) |binding| try commands.shortcut(arena, binding, mac, false) else "Unbound";
    const context = if (current orelse original) |scope| try commands.contextLabel(arena, scope) else "Editor";
    if (changed and original != null) {
        const default = try commands.shortcut(arena, original.?, mac, false);
        return std.mem.concat(arena, u8, &.{ name, " (default ", default, ") · ", context });
    }
    return std.mem.concat(arena, u8, &.{ name, " · ", context });
}

fn likelyReserved(binding: Binding) bool {
    const key = binding.key;
    if (binding.primary == true and key.len == 1 and std.mem.indexOfScalar(u8, "lnpqrtw123456789", std.ascii.toLower(key[0])) != null) return true;
    if (binding.alt == true and (eq(u8, key, "F4") or eq(u8, key, "ArrowLeft") or eq(u8, key, "ArrowRight"))) return true;
    return eq(u8, key, "F1") or eq(u8, key, "F5") or eq(u8, key, "F11") or eq(u8, key, "F12");
}

pub fn request(allocator: std.mem.Allocator, v: Value, live: *Map) ![]u8 {
    var scratch = std.heap.ArenaAllocator.init(allocator);
    defer scratch.deinit();
    const arena = scratch.allocator();
    const platform = field(v, "mac");
    const mac = platform == .bool and platform.bool;
    const action = field(v, "action");
    var map = try load(allocator, field(v, "storage"));
    var problem: ?[]const u8 = null;
    var conflict_command: ?[]const u8 = null;
    var recorded: ?[]const u8 = null;
    if (is(action, "load")) {
        live.* = map;
    } else if (is(action, "resetAll")) {
        map = .{};
    } else if (map.future) {
        problem = "These shortcuts were saved by a newer version. Restore all defaults to replace them.";
    } else {
        const i = index(field(v, "slot")) orelse return error.InvalidSlot;
        if (is(action, "restore")) map.edits[i] = .{} else if (is(action, "set")) {
            if (try proposed(allocator, v, i)) |edit| map.assign(i, edit) else problem = "Choose a modified key or a function key. Tab, Escape and F6 are reserved for navigation.";
        } else return error.UnknownAction;
        if (map.conflict(i)) |j| {
            conflict_command = slots[j].command;
            problem = try std.mem.concat(arena, u8, &.{ "Already assigned in this context: ", commands.labelFor(slots[j].command), "." });
        } else if (problem == null and is(action, "set")) {
            if (map.binding(i)) |b| {
                const message = if (likelyReserved(b)) " is also used by the browser or operating system and may be intercepted." else " recorded. Save to apply.";
                recorded = try std.mem.concat(arena, u8, &.{ try commands.shortcut(arena, b, mac, false), message });
            }
        }
    }
    const Stored = struct { slot: []const u8, chord: ?Chord };
    var overrides: [slots.len]Stored = undefined;
    const Row = struct { slot: []const u8, command: []const u8, original: ?Binding, current: ?Binding, changed: bool, label: []const u8 };
    var rows: [slots.len]Row = undefined;
    var len: usize = 0;
    for (slots, 0..) |slot, i| {
        const edit = &map.edits[i];
        if (edit.changed) {
            overrides[len] = .{ .slot = slot.id, .chord = edit.chord() };
            len += 1;
        }
        const binding = map.binding(i);
        rows[i] = .{
            .slot = slot.id,
            .command = slot.command,
            .original = slot.original,
            .current = binding,
            .changed = edit.changed,
            .label = try slotLabel(arena, mac, binding, slot.original, edit.changed),
        };
    }
    return std.json.Stringify.valueAlloc(allocator, .{ .errorMessage = problem, .conflictCommand = conflict_command, .recorded = recorded, .slots = &rows, .future = map.future, .storage = .{ .version = @as(u8, 1), .overrides = overrides[0..len] } }, .{});
}

test "overrides retain the original scope, allow disjoint chords and recover after a conflicting stored edit" {
    var map: Map = .{};
    var line: usize = undefined;
    var next: usize = undefined;
    var theme: usize = undefined;
    for (slots, 0..) |slot, i| {
        if (eq(u8, slot.command, "line.open")) line = i;
        if (eq(u8, slot.command, "search.next") and eq(u8, slot.original.?.key, "g")) next = i;
        if (eq(u8, slot.command, "view.theme.cycle")) theme = i;
    }
    const edit = Edit.set(.{ .key = "j", .primary = true });
    map.edits[line] = edit;
    map.edits[next] = edit;
    try std.testing.expect(map.conflict(line) == null);
    var buffer: BindingBuffer = undefined;
    try std.testing.expectEqualStrings("line.open", commands.resolveWith(.{ .key = "J", .primary = true, .context = .source }, map.active(&buffer, false)).command.?);
    try std.testing.expectEqualStrings("search.next", commands.resolveWith(.{ .key = "j", .primary = true, .searchOpen = true }, map.active(&buffer, false)).command.?);
    map.edits[theme] = edit;
    map.recover();
    try std.testing.expect(!map.edits[theme].changed and !map.edits[line].changed and !map.edits[next].changed);
    for ([_][]const u8{ "F6", "Tab", "Escape", "Dead", "Control", "Process" }) |key|
        try std.testing.expect(!allowed(.{ .key = key, .primary = true }, null));
    try std.testing.expect(!allowed(.{ .key = "x", .shift = true }, null));
    try std.testing.expect(allowed(.{ .key = "é", .primary = true }, null));
    try std.testing.expect(allowed(.{ .key = "F8" }, null));
}
