# Privacy policy

Effective December 14, 2026

Zig Markdown Viewer lets you read, edit and export technical documents in
Chrome and Chromium-based browsers. You can use it without an account.
The developer receives no documents, URLs, settings or usage reports.
The extension has no analytics, advertising or tracking pixels.

## Limited Use

Zig Markdown Viewer uses and transfers user data in accordance with the Chrome
Web Store User Data Policy, including its
[Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use).
It uses document data to display, edit, reopen, refresh and export the files
you choose. The developer does not sell or share this data, use it for
advertising or credit decisions, or read your documents.

## Documents and local storage

The viewer checks a file's address and type to decide whether it can render
the document. When you open the popup, the extension checks the current tab's
address to show the available actions. Markdown rendering, math, diagrams,
syntax highlighting, search, editing and export run on your device.

**Open Markdown file** uses Chrome's file picker. A file handle passes in
memory between the extension pages and service worker. The extension does
not save the handle or file contents in extension storage. The sample and
files opened through the picker stay out of Recent files. Saving or exporting
creates or updates the file you choose. Removing the extension leaves those
copies on disk.

The extension uses `chrome.storage.local` in your Chrome profile for display
preferences, refresh settings, custom editor shortcuts and the Recent files
list. The extension does not sync this data between devices or read Chrome's
browsing history.

By default, Recent files stores up to 20 document addresses, displayed titles
and last-opened times for documents viewed directly in Chrome. Addresses
can include local file paths. New web addresses with queries or fragments
are skipped. Older entries remain until cleared or replaced.

- Choose **Clear** under **Recent** to remove the list once.
- Turn off **Remember recent files** under **Settings** to clear the list
  and stop recording visits. Turning it back on starts with an empty list.
- Preferences remain until changed, reset or removed with the extension's
  local data. Uninstalling removes this extension storage.

## Network requests

When viewing or editing a web Markdown document, the extension can request
that document again from its host. These requests omit browser credentials
and bypass the HTTP cache. Optional auto-refresh checks for changes. If the
host returns HTML, the extension can keep the document URL in session storage
until the tab closes or polling receives Markdown again. This prevents
repeated reloads when a site returns a login page.

Linked images, styles and fonts can cause the browser to contact their hosts.
HTML preview scripts are disabled by default. If you enable them, the document's
inline and linked scripts run in an isolated preview without access to the
editor or extension APIs. They can read the previewed document and load
external resources. Opening a different document resets the choice. All code
implementing the extension itself ships in the package.

## Permissions and controls

- **Local files** (`file:///*`). Turn on **Allow access to file URLs** in
  Chrome to render local Markdown and supported source files directly and
  to edit a local HTML page from its tab. The sample and file picker work
  with this setting off.
- **Current tab** (`activeTab`). Invoking the extension lets it identify
  the current site and display a Markdown document once on request.
- **Website access** (optional HTTP and HTTPS permissions). A new install
  has no automatic access to websites. You can approve one scheme and
  hostname across all ports, or all websites. Chrome can retain previous
  grants during upgrades. In **Web access**, remove a site or turn off
  **All websites** to remove all grants. Reload open documents for the change
  to take effect. Source-file viewing is local only.
- **Viewer scripts** (`scripting`). Run the packaged viewer on demand and
  register automatic Markdown viewing on approved sites.
- **Storage** (`storage`). Save the preferences, recent entries and temporary
  refresh information described above.
- **Context menu** (`contextMenus`). Offer an editing command on local
  HTML and HTM files.
- **Local shell files** (`declarativeNetRequestWithHostAccess`). Redirect
  top-level local `.sh` navigation to the source viewer before Chrome downloads
  the file. Turning off the extension or source viewer disables this rule.

## Changes and contact

Material changes appear in the [changelog](CHANGELOG.md) with a new extension
version. Send questions through the [public issue tracker](https://github.com/alogic0/zig-markdown-viewer/issues).
Please leave out private document contents, URLs and file paths.
