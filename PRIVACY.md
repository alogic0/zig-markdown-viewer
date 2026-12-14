# Privacy Policy

Effective date: September 8, 2026

Zig Markdown Viewer renders Markdown documents and supported source-code files
in Chrome and Chromium-based browsers. Its single purpose is to turn developer
text files that the user opens into readable, locally rendered pages.

## Data the extension handles

The extension handles the content and URL of a supported Markdown or source
file only when the user opens that file. Rendering, syntax highlighting,
table-of-contents generation, and standalone HTML export happen locally on the
user's device.

When the user chooses **Open Markdown file**, Chrome's file picker gives the
editor access to the selected file. A file handle passes in memory between
extension pages and the service worker. Neither the handle nor the file
contents are saved in extension storage. The bundled sample and files opened
through this picker do not add entries to Recent files.

The extension stores these values in `chrome.storage.local`:

- display preferences, refresh settings and custom editor shortcuts;
- up to 20 recently opened document URLs;
- each recent document's displayed title and last-opened timestamp.

By default the extension remembers documents opened directly in Chrome.
It skips new web addresses containing a query string or fragment. Older
records stay available until cleared or replaced. Choose **Clear** in the
popup to remove the list, or turn off **Remember recent files** under
**Settings** to clear the list and stop recording visits. Stored preferences
and history are not synchronized by this extension.

## Network access

For an opened HTTP or HTTPS Markdown document, the extension may
fetch that same URL to obtain its text. The request omits browser credentials
and bypasses the HTTP cache so optional auto-refresh can detect changes. Any
request needed to load a linked image is performed by the browser directly
under normal browser rules.

During auto-refresh, the extension can hold the current URL in session memory
until the tab closes or polling receives Markdown again. This prevents repeated
reloads when a site serves a login page to the anonymous request.

HTML previews can load linked images, styles and fonts. JavaScript is disabled
by default. If the user enables it for the current document, its inline and
linked scripts run in an isolated preview without access to extension APIs or
the editor. Linked resources are requested by the browser. Opening another
document resets JavaScript to disabled; this choice is not stored.

The extension does not send document content, URLs, settings, or usage data to
the developer or to a developer-operated service.

## Collection, sharing, and sale

The developer does not collect, transmit, sell, rent, or share user data. The
extension contains no analytics, telemetry, advertising, or tracking pixels.
All code implementing its features is included in the installed package.
User-selected HTML document scripts are handled separately as described above.

## Data retention and control

Preferences and recent-document metadata remain in local extension storage
until the user changes or clears them, clears extension data, or uninstalls the
extension. Standalone HTML files are created only when the user presses the
download button and are saved through the browser's normal download behavior.

## Permissions

- `storage` stores display settings, custom editor shortcuts and the local recent-document list.
- `contextMenus` offers explicit editing of local HTML/HTM files from Chrome's
  right-click menu.
- `declarativeNetRequestWithHostAccess` redirects top-level local `.sh` file
  navigation to the source viewer before Chrome starts a download. This rule
  is disabled when the extension or source viewer is disabled.
- `file:///*` allows rendering local Markdown and supported non-HTML source
  files in place after the user explicitly enables file URL access for the
  extension, and reading local HTML/HTM source when the user opens it in the editor.
- `activeTab` lets the popup identify the current site and view a Markdown
  document once when the user invokes the extension.
- `scripting` runs the packaged viewer on request and registers it for automatic
  viewing on approved sites.
- HTTP and HTTPS host permissions are optional. In the popup the user can
  grant a site (one scheme and hostname, across ports) or all websites.
  Chrome manages these grants. The popup's Web access tab can remove them.
  A one-time view does not create a permanent grant. Changes to automatic
  viewing apply on subsequent navigations. Source interception is local only.

## Changes and contact

Material changes will be recorded in the project changelog and published with
a new extension version. Privacy questions can be filed through the project's
public issue tracker.
