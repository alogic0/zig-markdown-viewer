const std = @import("std");
pub const Scope = enum { load, refresh, open, save, recent };
pub const Requests = struct {
    serial: u32 = 0,
    pending: [5]u32 = @splat(0),
    pub fn begin(self: *Requests, scope: Scope) !u32 {
        if (self.serial == std.math.maxInt(u32)) return error.RequestLimit;
        self.serial += 1;
        self.pending[@backingInt(scope)] = self.serial;
        return self.serial;
    }
    pub fn current(self: Requests, scope: Scope, id: u32) bool {
        return id != 0 and self.pending[@backingInt(scope)] == id;
    }
    pub fn invalidate(self: *Requests) void {
        self.pending = @splat(0);
    }
};

test "requests reject stale completions and document replacement invalidates every scope" {
    var requests: Requests = .{};
    const first = try requests.begin(.refresh);
    const second = try requests.begin(.refresh);
    const save = try requests.begin(.save);
    try std.testing.expect(!requests.current(.refresh, first));
    try std.testing.expect(requests.current(.refresh, second));
    try std.testing.expect(requests.current(.save, save));
    requests.invalidate();
    try std.testing.expect(!requests.current(.save, save));
}
