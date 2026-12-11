## Commit Message Workflow

When creating a commit, first create a temporary file and write the complete commit message
into that file. Then create the commit with `git commit -F path_to_temp_file`. Do not use
`git commit -m`. Remove the temporary file after the commit succeeds.

Before committing a fix or feature:

1. Run `./build.sh version` and note the current package version.
2. Decide between a patch increment for a backward-compatible fix and a minor
   increment for a backward-compatible feature. Keep the current major component.
3. Never change the major component. Major-version changes are made only by the
   user. If a change would require a new major version, report that requirement and
   wait for the user to change the version before committing.
4. Run `./build.sh version set <new_sem_ver>` with the selected patch or minor
   version.
5. Include every version file updated by that command in the fix or feature commit.

## Temporary Files

Remove any temporary file when it is no longer needed using plain `rm path_to_temp_file`,
without additional flags.

## Git Repository per Folder

Each project and modular component library folder must be initialized as its own independent Git repository (`git init`). Do not nest Git repositories or combine separate sibling libraries into a single monolithic repository.

## Diagram and Component Sub-Libraries

Mermaid diagram rendering uses the independent `zig-mermaid-viewer` package
(dependency `.mermaid_viewer`). The viewer pins its GitHub commit and Zig
package hash in `build.zig.zon`. The canonical development repository is
`../zig-mermaid-viewer`; its modular libraries are exported as named submodules:
- **`graph`**: `src/graph.zig` (Directed graphs, FAS cycle breaking, topological sort)
- **`font_metrics`**: `src/font_metrics.zig` (Headless text dimensions and multiline wrapping)
- **`svg`**: `src/svg.zig` (Deterministic type-safe SVG generator)
- **`flowchart_parser`**: `src/flowchart_parser.zig` (Mermaid flowchart AST and parser)
- **`sequence_parser`**: `src/sequence_parser.zig` (Mermaid sequence diagram AST and parser)
- **`class_parser`**: `src/class_parser.zig` (Mermaid class declarations, members and relationships)
- **`state_parser`**: `src/state_parser.zig` (Flat Mermaid states, aliases and transitions)
- **`er_parser`**: `src/er_parser.zig` (Mermaid entities, attributes, relationships and cardinalities)
- **`sequence_layout`**: `src/sequence_layout.zig` (1D linear timeline solver)
- **`sugiyama_layout`**: `src/sugiyama_layout.zig` (Sugiyama layered layout engine)
- **`mermaid` / `mermaid_viewer`**: `src/root.zig` (Top-level facade)

Diagram SVG sanitization policy is enforced in `src/app/diagram_policy.zig` during document sanitization.

## Slice Commits

Implement work in reviewable, verified slices. After each slice passes its focused checks and tests, create a commit for that slice before beginning the next one. Keep unrelated changes and multiple slices out of the same commit.

## Zig Version

Use `./build.sh` for normal local build and test commands. It selects the Zig version declared
by `minimum_zig_version` in `build.zig.zon` and fails clearly when that compiler is unavailable.
