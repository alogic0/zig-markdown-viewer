# Pinned source archives

Normal builds use the archives in this directory through `file:` URLs and Zig
package hashes. They do not read sibling working trees. These sources remain
independent upstream repositories; each archive includes its own notices.

| Package | Version | Source commit | Archive SHA-256 |
| --- | --- | --- | --- |
| zig-mermaid-viewer | 0.9.0 | `37b4d4960ad85b4455fb03cc45f58164fd48bb46` | `ae2817152c4526c26ee9c4613ca7589ab2e56d4e984fef5f890924f765c324f5` |
| zig-regex | 0.1.0 | `1b94735c6b389e811c9bcf9aa521945a22c2a9fa` | `572112faa6240095c5884fcd84c16150440fd1c4f811b48df70fdc62d2de73ab` |

Mermaid is MIT licensed. Regex carries the upstream MIT notice, its extraction
`NOTICE` and `UNICODE-LICENSE` for the generated Unicode data. Preserve those
files when updating an archive.

Use a clean reviewed upstream commit and an archive with the package manifest
at its root. Confirm `zig fetch vendor/ARCHIVE.tar.gz` equals the manifest hash,
then test the actual renderer, editor and browser consumers before committing.
An archive SHA-256 identifies its exact compressed bytes; the Zig hash identifies
the admitted package files. The checks serve different purposes.
