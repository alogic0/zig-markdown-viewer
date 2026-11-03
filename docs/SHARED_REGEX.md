# Shared regex adoption

The editor imports the public `regex` module from the independent `zig-regex`
package. The pinned release is version 0.1.0, tag `v0.1.0` at commit
`b9cff7ce90e17449ce388dca67dfaf177a88e23f`; its package
hash is `regex-0.1.0-ez7ct3GiDgDs4FXspHuL00_WQJjgTuxRJZJdKAZfwR94`.
The manifest uses a checked-in source archive under `vendor/` with that package
hash. Normal builds do not read the provider working tree. See
[`vendor/README.md`](../vendor/README.md) for snapshot identities and notices.

## Boundary

The private `src/zigrep_regex` subtree from viewer baseline
`3ed583ed97c2ab77a3bcff95361d49c86b0e5f5f` is removed. The provider owns the
parser, HIR, NFA, VM/DFA and generated Unicode table, with its original MIT and
Unicode notices. The editor still owns:

- The 4,096-byte query and 4,096-instruction program admission limits.
- Case/whole-word search options, UTF-16 projection and the 10,000-match cap.
- Document-relative iteration and progress after empty matches.
- Selection, navigation, substitution syntax, undo and error presentation.

The application's search and substitution algorithms remain in place; their
production change is the import. A new regression also checks inline case modes.
Native and freestanding Wasm renderer modules receive the same public
provider through `build.zig`. `test-editor` exercises the existing editor tests
directly, with an explicit `native-test-optimize` setting for the native profile.

The provider's follow-up cleanup fixes were required by fault injection:
named-capture error paths could double-free, a failed case fold could leave a
partially changed union, and partial parser/HIR/NFA/VM/prefilter construction
could lose owned allocations. These fixes are separate from the extraction
commit and preserve matching semantics. A separate semantic correction makes
inline `(?i)` work with the global folding default off, while preserving nested
`(?-i:...)` overrides. The provider has 114 tests; its tests
are run separately because a dependency's unit tests do not become viewer tests.

## Verified locally

| Command/check | Result |
| --- | --- |
| `./build.sh test-editor --summary all` | 18/18 tests, Debug |
| `./build.sh test-editor -Dnative-test-optimize=safe --summary all` | 18/18 tests, ReleaseSafe |
| `./build.sh test test-editor -j2 --summary all` | 34/34 steps; 124 executed tests passed, other suites cached; default size gate passed |
| `./build.sh --release=small -j2 --summary all` | 14/14 steps; actual renderer/app Wasm and native HTML executable built |
| `./build.sh chromium-editor-e2e -j2 --summary all` | Scrolling, search, substitution and original-file save passed |
| `./build.sh chromium-diagrams-e2e -j2 --summary all` | Desktop/mobile sanitization, diagram fallback, marker ownership, themes, scrolling and standalone export passed |
| Provider `zig build test check example` in Debug and ReleaseSafe | 114/114 tests and 9/9 steps per profile; updated Wasm export also compiled/executed in both profiles |
| Actual Zig package archive, independent `tests/package` caller | 1/1 test in each profile; no sibling checkouts required |

The browser harness cleanup uses `rm -r --` to follow the owner's no-force
deletion rule. No product browser or authenticated application session is used.

## Integration and size acceptance

The size gate was already failing before extraction: actual renderer 961,524
bytes versus the recorded 956,826. The shared-package build is 963,823 bytes,
an additional 2,299 bytes (about 0.24%) after the ownership fixes/module change.
After combining the diagram work, the renderer is 971,746 bytes: 7,923 bytes
above the regex-only build and 14,920 bytes above the old recorded baseline.
`./build.sh wasm-size-report -Dsize-report-backends=php,objc` was reviewed before
`./build.sh update-wasm-size-baseline` accepted 971,746. The default size gate
remains enabled and passes at exactly that size; no syntax backend was removed.

The isolated extraction commit was fast-forwarded onto `feature/editor-prototype`
with the concurrent diagram edits preserved. The combined feature uses the
repository's synchronized minor version 0.21.0. No upload or push is included.
Other inventoried regex copies remain separate consumer migrations, especially
the Zig 0.15.2 CLI.

The final shared-distribution pin replaces the initial `1b94735` archive with
the tagged 0.1.0 release. Matching source is identical; packaging docs, CI and the
explicit Wasm runtime check change the package hash. This packaging refresh uses
the synchronized patch version 0.21.1. The provider release remains local.

With that final pin, `./build.sh test test-editor chromium-editor-e2e
chromium-diagrams-e2e package-extension --release=small -j2 --summary all` passes
43/43 steps and 139 executed tests (other suites cached). The focused
ReleaseSafe editor check also passes 18/18 tests. Both Wasm files in the final
0.21.1 ZIP are byte-identical to the qualified 0.21.0 ZIP, so the package-only
refresh preserves the earlier neighboring math/source browser evidence.
