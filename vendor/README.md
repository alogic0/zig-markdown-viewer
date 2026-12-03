# Pinned source archives

Normal builds use the archives in this directory through `file:` URLs and Zig
package hashes. They do not read sibling working trees. These sources remain
independent upstream repositories; each archive includes its own notices.

| Package | Version | Source commit | Archive SHA-256 |
| --- | --- | --- | --- |
| zig-mermaid-viewer | 0.9.5 | `e0fd059787e40ba03e262e92332d2e1a5bd6e634` | `596802712ea7df9efcdd52ee86cfc7806bd09040a8811e87aa3e2d0ecfafa828` |
| zig-regex | 0.2.4 | `e69cf9f03a79bc1c6fb31ee84594d769f011fa72` | `124e73e4b09a0e0235e5dff1e402277b419957efe00038424d9b91dfcce15f21` |

Mermaid is MIT licensed. Regex carries the upstream MIT notice, its extraction
`NOTICE` and `UNICODE-LICENSE` for the generated Unicode data. Preserve those
files when updating an archive.
The Mermaid notice is also copied unchanged to
`extension/licenses/zig-mermaid-viewer.txt` for the compiled extension package;
keep it synchronized with the source archive.

Use a clean reviewed upstream commit and an archive with the package manifest
at its root. Confirm `zig fetch vendor/ARCHIVE.tar.gz` equals the manifest hash,
then test the actual renderer, editor and browser consumers before committing.
An archive SHA-256 identifies its exact compressed bytes; the Zig hash identifies
the admitted package files. The checks serve different purposes.
