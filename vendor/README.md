# Pinned source archives

Normal builds use the archives in this directory through `file:` URLs and Zig
package hashes. They do not read sibling working trees. These sources remain
independent upstream repositories; each archive includes its own notices.

| Package | Version | Source commit | Archive SHA-256 |
| --- | --- | --- | --- |
| zig-mermaid-viewer | 0.9.1 | `d6851d8cbc4cb18a7745d4bb0ab7e582ab9db5f0` | `ba0bfdb846afe7e1377bb7d6685b8ce7b1fe94fc8e31b6f6d0ac7a08dceebfd8` |
| zig-regex | 0.1.0 (`v0.1.0`) | `b9cff7ce90e17449ce388dca67dfaf177a88e23f` | `c3058c74fc9a8cb36a1cff60c4e6b334f0f1d61c1143d1a7685491ffb6ba72a3` |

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
