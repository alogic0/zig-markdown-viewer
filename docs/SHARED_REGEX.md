# Shared regex adoption

The editor imports the public `regex` module from the independent `zig-regex`
package. The initial provider is version 0.1.0 at commit `1b94735`; its package
hash is `regex-0.1.0-ez7ct-uADgAyWSXkodZUq5EL21QUMR80PBe4CWwZkUrs`.
The manifest deliberately uses the local sibling path `../zig-regex` for this
first adoption. The recorded revision/hash describes verification evidence;
a path dependency does not pin future working-tree changes. Publishing the
provider and selecting a remote pin are separate release work.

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
| `./build.sh test -Dcheck-wasm-size=false -j2 --summary all` | 29/29 steps; 103 executed tests passed, other suites cached |
| `./build.sh --release=small -j2 --summary all` | 14/14 steps; actual renderer/app Wasm and native HTML executable built |
| `./build.sh chromium-editor-e2e -j2 --summary all` | Scrolling, search, substitution and original-file save passed |
| Provider `zig build test check example` in Debug and ReleaseSafe | 114/114 tests and 9/9 steps per profile; updated Wasm export also compiled/executed in both profiles |
| Actual Zig package archive, independent `tests/package` caller | 1/1 test in each profile; no sibling checkouts required |

The browser harness cleanup uses `rm -r --` to follow the owner's no-force
deletion rule. No product browser or authenticated application session is used.

## Size and release limits

The size gate was already failing before extraction: actual renderer 961,524
bytes versus the recorded 956,826. The shared-package build is 963,823 bytes,
an additional 2,299 bytes (about 0.24%) after the ownership fixes/module change.
`./build.sh check-wasm-size` therefore still fails at +6,997 bytes versus the
recorded baseline. The baseline was not updated or disabled by default. Review
that change under the normal release-size process before accepting a new value.

This migration is isolated on `refactor/shared-regex` so concurrent diagram work
in the original checkout remains intact. The 0.20.1 to 0.20.2 version change uses
the repository's synchronized patch-version workflow. No upload, remote pin
refresh, push or merge into that working branch is included. Other inventoried
regex copies remain separate consumer migrations, especially the 0.15.2 CLI.
