# Package-version source

`package_version/` is the verbatim public source and documentation snapshot from
independent `zig-package-version` 0.1.0 at commit
`90fcc4f0bc766196e6972fe8ee22728ee12d3db2` (Zig 0.17.1).

SHA-256 of the full source archive from `git archive --format=tar.gz`:
`06b0066a855af1a63f9b5d285bb3c10c739a633e38c5f8a5c70e8d7de84e7270`.
Zig package hash:
`package_version-0.1.0-18r-wYzCAACF9w4uYQhE3c3VXmjpDjtQFDibfHmgwt0z`.
The selected-file digests are in `package_version.SHA256SUMS`.

This source location preserves direct `zig run tools/package_version.zig` and
the existing build.sh compiler wrapper without a sibling checkout or runtime
download. The consumer owns its file/marker table and bump policy. Mechanism
fixes belong in the provider and are adopted through an explicit snapshot update.
The snapshot includes MIT/provenance notices; the source carries the full MIT
notice for source-only redistribution.

The shared writer also corrects the inherited umask permission loss: updates and
rollback restore the original permission bits before rename. No automatic bump
policy, Git operation or publication is introduced.

Run `./build.sh test-package-version -j2 --summary all` and repeat with
`-Dnative-test-optimize=safe`. This verifies the selected source digests, shared unit
tests and the actual configured version fields. Before accepting a snapshot,
exercise get/set/mismatch/preflight/rollback behavior in disposable copies;
never use real project files for destructive acceptance fixtures.
