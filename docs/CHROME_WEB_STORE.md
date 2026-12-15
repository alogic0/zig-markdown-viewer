# Chrome Web Store submission

This document contains the canonical copy and disclosures for the `0.45.11`
submission. Use these details with the matching ZIP. Confirm the published
[privacy policy](https://github.com/alogic0/zig-markdown-viewer/blob/main/PRIVACY.md)
matches [this revision](../PRIVACY.md) before submitting.

## Single purpose

Read, edit and export technical documents in Chrome, with local rendering
of Markdown, equations, diagrams and source code.

## Short description

Read and edit Markdown in Chrome. Preview math, Mermaid diagrams and highlighted code. Export to Word or standalone HTML.

## Detailed description

Open a README, check an equation or turn a project note into an editable Word document. Zig Markdown Viewer runs in Chrome without an account. Choose Try a sample to see a working example offline.

Read and edit
- Choose Open Markdown file for a live preview of your own file. The editor is experimental. Choose Save as to keep a Markdown copy.
- Jump to a heading, switch between raw and formatted text, or adjust the type size and theme.
- Read tables, math, Mermaid diagrams and highlighted code. Zig and WebAssembly render them on your device.

Share a copy
- Choose Download or print in the viewer. Standalone HTML keeps the rendered math and diagrams. Plain text keeps their source.
- Word preserves editable headings, lists and tables. Equations and diagrams stay editable as source. Images become links.
- Choose Print to print the current view or save a PDF through Chrome.

Choose where it works
- To open Markdown directly from disk in Chrome, enable Allow access to file URLs in the extension settings. The sample and file picker work without it.
- On a raw Markdown link, click the extension and choose View once or Always on this site. Regular HTML pages keep their original view. New installs start without automatic website access. Review or remove access under Web access, especially after an upgrade.
- You can also read supported local source files and explicitly open local HTML in the editor. HTML preview scripts are off by default. If you enable them, the document’s own scripts, including linked scripts, run in an isolated preview for that document.

Privacy
By default, the Recent files list keeps up to 20 document addresses, titles and opening times in this Chrome profile. Turn off Remember recent files in Settings to clear the list and stop recording. The extension has no analytics or ads. It can fetch the open document again, and linked resources can contact their own sites.

## Permission justifications

### storage

Save display preferences, refresh settings, custom editor shortcuts and the
optional recent list in local extension storage. A temporary per-tab URL in
session storage prevents repeated reloads during auto-refresh.

### activeTab

Identify the current site when the user invokes the popup. View once uses
temporary access to render the current raw Markdown document without saving
a website grant.

### scripting

Run the packaged viewer on demand and register it for Markdown paths on
approved websites. Update the registration when the user changes access.

### Optional HTTP and HTTPS host access

Automatic viewing on one site requires access to that scheme and hostname
across ports. Users can also choose all websites. The viewer checks the
filename and document type before rendering. It can request the document
again for decoding, editing or auto-refresh, with browser credentials omitted.
Web access does not activate the local source viewer.

### File URL access

After the user enables Allow access to file URLs, render local Markdown
and supported source files opened directly in Chrome. Read local HTML source
only when the user explicitly opens it in the editor. The native file picker
is a separate way to open a single file without enabling automatic access.

### declarativeNetRequestWithHostAccess

Redirect only top-level local .sh file navigation to the source viewer before
Chrome downloads the file. Disabling the viewer or source viewing removes the rule.

### contextMenus

Offer Edit with Zig Markdown Viewer on local HTML and HTM documents. Selecting
the menu item opens the local source in the editor.

## Remote code disclosure

The ZIP contains all JavaScript and WebAssembly implementing the extension.
A user can explicitly enable scripts for an HTML document in the editor.
Its inline and linked scripts then run in the manifest-declared sandbox
without access to extension APIs or the editor. Opening another document
resets this choice. Include this behavior in the dashboard explanation.

## Data use and links

- **Website content** covers the text the user opens, edits, previews and
  exports locally. The developer receives no document content.
- **Web history** covers document URLs, titles and visit times for Recent
  files. The list is local, optional and capped at 20. New web URLs with
  queries or fragments are skipped. The extension does not read Chrome history.
- Review the dashboard certifications for limited use, sale, advertising,
  creditworthiness and lending against the [privacy policy](../PRIVACY.md).
  Requests to document and resource hosts are described there.
- [Homepage](https://github.com/alogic0/zig-markdown-viewer#readme) ·
  [Support](https://github.com/alogic0/zig-markdown-viewer/issues) ·
  [Privacy policy](https://github.com/alogic0/zig-markdown-viewer/blob/main/PRIVACY.md)

## Reviewer instructions

No account, payment or online service is needed for the sample.

1. On a fresh install choose **Try a sample** in the welcome page or popup.
   Leave automatic local file access off. Check the moving-average equation,
   flowchart and highlighted Zig function. Press **Alt+Shift+H** and search
   for **Implementation**. Toggle raw view and back.
2. Choose **Edit Markdown** and change a heading. Check the live preview.
   Return to the viewer, discarding the test edit if prompted. Choose
   **Download or print** and open a standalone HTML or Word copy.
3. Choose **Open Markdown file** in the popup and pick a local note. Confirm
   the editor opens. To render local files directly in Chrome, use **Open
   extension settings** and enable **Allow access to file URLs**. Open a
   local Markdown or Zig file in Chrome.
4. Open a raw Markdown URL and choose **View once**. Reload to see the raw
   document again. Choose **Always on this site**, grant access and reload.
   Remove the grant under **Web access** and reload to confirm.
5. Check **Recent** after opening a document directly. Turn off **Remember
   recent files** in **Settings**. Reopen the document and verify the list
   stays empty.

## Listing assets

Use the [128 px icon](../extension/icons/icon128.png) and the following
1280 × 800 Chrome captures in order. They use fictional sample data.

| Screenshot | Source | View |
| --- | --- | --- |
| [Reading a technical note](images/store/01-reading.png) | [Greenhouse sensors](examples/store/field-notes.md) | Light, 16 px, line height 1.4 |
| [Editing with live preview](images/store/02-live-preview.png) | [Planting plan](examples/store/harvest-plan.md) | Light, Edit Markdown |
| [Exporting a report](images/store/03-export.png) | [Harvest report](examples/store/summary.md) | Light, 18 px, Download or print |
| [Reading a sequence diagram](images/store/04-diagrams.png) | [Weather station API](examples/store/station.md) | Dark, 17 px |
| [Finding a heading](images/store/05-heading-search.png) | [Weather station API](examples/store/station.md) | Dark, 17 px, search for “sensor” |

To refresh, open the example files directly in Chrome at device scale 1.
Use default settings except as listed. For the last capture, navigate to
Sensor calibration before opening **Go to heading**. The README uses
**Try a sample** at 1280 × 800 and 390 × 844 with the default light appearance.
