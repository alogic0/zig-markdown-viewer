# Chrome Web Store Submission

This document contains the canonical copy and disclosures for the `0.43.0`
submission. Keep the dashboard answers consistent with `PRIVACY.md` and the
extension manifest.

## Single purpose

Render Markdown opened from local files or web URLs and supported local
source-code files as readable pages with Zig/WebAssembly parsing and
highlighting.

## Short description

Fast, local-first Markdown and source rendering powered by Zig and WebAssembly.

## Detailed description

Zig Markdown Viewer turns `.md`, `.markdown`, `.mkd`, and `.mdx` documents into
readable pages directly in Chrome. It also displays supported local source-code
files with native syntax highlighting. Use **Go to heading** to search the
current Markdown document in the viewer or editor. Use **Open recent** to find
previously opened files by name or path. Other features include a
responsive table of contents, light and dark themes, raw source view, and local
inline and display math rendering with document-local macros. Render Mermaid
flowcharts, sequence diagrams, class diagrams, flat state diagrams and
entity-relationship diagrams directly in the page and in
standalone HTML exports. Print the document, copy code, or enable auto-refresh.
Download the original source, a plain-text copy or an editable Word document.
Word export preserves headings, lists, tables and links. Math and diagrams
remain editable as source.

Local HTML and HTM files can be opened explicitly in the source editor from the
browser context menu or extension popup. The editor includes syntax highlighting,
search, **Go to line**, line editing, multiple selections, a command palette, customizable shortcuts,
local saving, and a sandboxed HTML preview with scripts disabled by
default. A preview button enables scripts for the current document; opening
another document resets this permission. Preview scripts have no extension APIs.

Rendering, math typesetting, and syntax highlighting run locally in the
bundled WebAssembly module. The extension includes no analytics, advertising,
remote executable code, CDN dependency, or developer-operated service.

## Permission justifications

### storage

Required to retain the user's display preferences, custom editor shortcuts, refresh settings, and a
user-clearable list of up to 20 recently opened developer text files. The data
remains in `chrome.storage.local` and is not transmitted to the developer.

### declarativeNetRequestWithHostAccess

Required to open local `.sh` files in the extension source viewer before Chrome
downloads them. The rule applies only to local `.sh` main-frame navigation and
is removed when either the extension or source viewer is disabled.

### Host access: file URLs

Required to render local Markdown and supported source files. Chrome
additionally requires the user to enable **Allow access to file URLs** from the
extension details page. A new installation with file access disabled opens a
welcome page. Its **Open extension settings** button and the matching popup
button open the installed extension's details. Supported source files are enhanced in place so their
original `file:` URL remains in the address bar, except `.sh` files which use
the extension viewer page to prevent downloads; local HTML and HTM files are
left to Chrome unless the user explicitly opens them in the editor. The
permission is not usable until the user makes that choice.

### contextMenus

Required to offer **Edit with Zig Markdown Viewer** when right-clicking local
HTML/HTM documents. The action opens their source in the extension editor.

### activeTab

The popup identifies the site for an access request and uses temporary access
to display the current Markdown document when the user chooses **View once**.

### scripting

Runs the packaged viewer for **View once** and registers Markdown content
scripts on websites the user approves. Removing access updates registration.

### Optional host access for HTTP and HTTPS

The user may opt into automatic viewing on the current site or on all sites.
The content script matches only supported Markdown filename extensions. The background
worker may fetch only the exact Markdown URL the user opened, with credentials
omitted, to preserve text and provide explicitly enabled auto-refresh. Source
interception remains restricted to local `file://` URLs.

## Remote code

All code implementing extension functionality is contained in the submitted ZIP.
The HTML preview can run user-selected document scripts, including linked scripts,
only after an explicit toggle and only in a manifest-declared sandbox without
extension API access. This document-preview behavior is part of the remote-code
disclosure for the store dashboard.

## Data-use disclosures

The extension handles website content, user-generated content, and browsing
activity consisting of the opened Markdown or source file and its URL.
Processing is necessary for the extension's single purpose and occurs locally.
The extension does not collect or transmit this data to the developer or a
third party.

Certify that data is not sold, used outside the extension's single purpose,
used for creditworthiness or lending, or transferred for advertising. Use the
public URL for `PRIVACY.md` as the dashboard privacy-policy URL.

## Reviewer instructions

1. Load or install the extension.
2. If local-file access is disabled, choose **Open extension settings** on the
   welcome page or in the popup and turn on **Allow access to file URLs**.
3. Open a `.md` file and confirm that Markdown, inline math, and a fenced
   `math` block render.
4. Use the toolbar to switch raw/rendered mode and theme.
5. Open the extension popup to change display settings and clear recent files.
6. Use the download control to create a standalone HTML copy.
7. Open a supported source file such as `.zig`; confirm it is highlighted, then
   use the source-viewer setting and raw-download control.

No account, credentials, payment, or external service is required.

## Listing assets still supplied in the dashboard

- the 128px product icon from `extension/icons/icon128.png`;
- the [1280×800 viewer screenshot](images/viewer-desktop.png) showing a typeset
  equation, a Mermaid diagram, highlighted Zig code, and the table of contents;
- a screenshot of the settings popup;
- the project's public homepage/support URL and `PRIVACY.md` URL.

To refresh the viewer screenshot, open the [moving-average example](examples/moving-average.md)
in Chromium with the extension loaded, the light theme, and default display
settings. Capture the top of the rendered document at 1280×800 CSS pixels with
the table of contents open. For the [phone view](images/viewer-phone.png),
reopen the same document at 390×844 with the table of contents collapsed.
Use a device pixel ratio of 1 for both captures.
