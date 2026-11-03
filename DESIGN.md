---
version: alpha
name: Zig Markdown Viewer
description: A local document reader with quiet developer-document typography and native controls.
colors:
  background: "#ffffff"
  surface: "#f6f8fa"
  text: "#24292f"
  muted: "#656d76"
  border: "#d0d7de"
  primary: "#0969da"
typography:
  sans:
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, Cantarell, "Fira Sans", "Droid Sans", "Helvetica Neue", Arial, sans-serif'
    fontSize: 16px
    lineHeight: 1.65
  diagram:
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, Cantarell, "Fira Sans", "Droid Sans", "Helvetica Neue", Arial, sans-serif'
    fontSize: 14px
omitted:
  - section: spacing
    reason: Existing per-surface geometry remains canonical in content.css and editor.css.
  - section: rounded
    reason: Existing control and document radii remain canonical in content.css.
components:
  diagrams:
    textColor: "{colors.text}"
    backgroundColor: "{colors.surface}"
  diagram-outline:
    textColor: "{colors.border}"
  scrollbars:
    textColor: "{colors.muted}"
    backgroundColor: "{colors.background}"
  activation:
    textColor: "{colors.primary}"
---

# Zig Markdown Viewer design

## Overview

The reference is a readable source repository document: technical material,
restrained blue links, quiet borders and system typography. The audience reads
and edits local Markdown and source files in Chromium. This is a document tool;
the document carries the visual identity. UI copy is English and document text
keeps its original language. No particular national market is assumed.

The existing runtime styles remain canonical. This file records their direction
and the diagram contract; it does not generate a second token set. Product and
ownership evidence lives in README.md, PRIVACY.md and docs/ARCHITECTURE.md.

## Colors

The frontmatter mirrors the light values of `--zig-md-bg`, `--zig-md-surface`,
`--zig-md-text`, `--zig-md-muted`, `--zig-md-border` and `--zig-md-accent` in
`extension/css/content.css`. The same variables drive the document, diagrams and
standalone export. Its dark and auto selectors supply theme values; components
consume those semantic variables. Forced colors uses system ink and paper.

## Typography

Body copy inherits `--zig-md-sans`; the default document is 16px with 1.65 line
height, adjustable through the existing viewer settings. Fenced source retains
the established monospace styling. Diagram text uses the same sans stack at
14px and the engine's alphabetic baselines, preserving measured wrapping. Long
labels expand or wrap without clipping; unsupported input remains readable code.

## Layout

The viewer document defaults to a centered 960px maximum with a collapsible
contents sidebar. The page owns vertical scrolling. Diagrams retain their
intrinsic width and each `.zig-diagram-container` owns horizontal scrolling;
wide content begins at the reachable left edge. Compact diagrams center through
SVG margins. Print fits diagrams to the page. The editor's source and preview
keep their existing independent scrollers.

## Elevation & Depth

Document diagrams are flat, using existing surface, border and ink roles.
Floating toolbar and sidebar treatments remain owned by the current stylesheet.
Do not add chart cards or shadows around an ordinary fenced diagram.

## Shapes

Use the engine's semantic node and arrow geometry. Node rounding communicates
diagram syntax; it does not inherit toolbar button radii. Diagram strokes follow
the existing 1–2.5px hierarchy.

## Components

| Capability | Canonical owner | Contract | Verification |
| --- | --- | --- | --- |
| Diagram rendering | `src/diagram_rendering.zig` and the pinned engine | Owned source metadata, unique document marker namespaces, literal fallback | Native tests and `tests/wasm.test.mjs` |
| SVG admission | `src/app/diagram_policy.zig` and `html_policy.zig` | Inert SVG vocabulary; local, unique marker ownership | `tests/browser/diagrams-e2e.html` |
| Scrollbar | `extension/css/content.css` | Global semantic thumb/track/hover/active tokens; visible native geometry and forced colors | Chromium diagram checks |
| Diagram presentation | Shared `.zig-diagram-*` rules in `content.css` | Light/dark/auto themes, natural text baselines and bounded horizontal overflow | Desktop/narrow Chromium and native export |

SVGs expose an image role, title and escaped source description. They add no
animation or diagram editing controls. Standard browser keyboard scrolling and
focus behavior remain available. Viewer, editor preview and standalone export
use the same stylesheet and admission policy; native export escapes raw HTML.

## Do's and Don'ts

- Keep source content legible at a narrow viewport and through theme changes.
- Extend the shared stylesheet and existing renderer/sanitizer owners.
- Keep the interface quiet around the document's own diagrams and equations.
- Avoid shrinking a wide diagram until its labels become unreadable.
- Avoid external SVG resources, injected styles and diagram-specific themes.
