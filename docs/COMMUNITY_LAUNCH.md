# Zig Markdown Viewer launch

Wait until [the public listing](https://chromewebstore.google.com/detail/zig-markdown-viewer/iailjfihfppidhdaclkhgjihgnkafkdd)
offers 0.44.2 or later. Check **Try a sample** and **Open Markdown file**
on an installation from the store. The [playground](https://alogic0.github.io/zig-markdown-viewer/)
works without an installation.

## Ziggit showcase brief

[Interactive example for Ziggit](https://alogic0.github.io/zig-markdown-viewer/?utm_source=ziggit#playground)
· [Source and build instructions](https://github.com/alogic0/zig-markdown-viewer#build-and-load)
· [Implementation notes](https://github.com/alogic0/zig-markdown-viewer/blob/main/docs/ZIG_MIGRATION_RESULTS.md)

Write the post in your own words. [Ziggit's policy](https://ziggit.dev/t/ai-llm-policy-updates/15497/1)
requires human-written posts and disclosure of AI assistance in showcases.
Use the `llm` tag and describe where you used assistance, including the
website and its illustration.

- Show the [12-second clip](images/reader-demo.mp4). The bundled note follows
  three temperature readings through a moving average. The web demo uses
  alpine field notes so readers can edit a diagram immediately.
- Pick one implementation decision you made. For example, explain what led
  you to split the renderer and application state into two Wasm modules.
  The renderer handles parsing, typesetting, Mermaid and highlighting.
  JavaScript bridges browser events, the DOM and Chrome APIs.
- Invite a small, shareable example that renders differently in another
  viewer. Ask people to omit private file names, paths and contents.

## Reddit draft

Check the [r/Markdown rules](https://www.reddit.com/r/Markdown/about/rules/)
before sharing a project. Adapt the draft to the community.

**I made a Markdown viewer for Chrome that exports to Word and HTML**

I built Zig Markdown Viewer for the times a README opens as a wall of plain
text. You can edit the source beside a live preview, including math, Mermaid
diagrams and highlighted code.

[Try the editor in a tab](https://alogic0.github.io/zig-markdown-viewer/?utm_source=reddit#playground).
In **Field notes**, change `Lake` to `Waterfall` in the flowchart and watch
the preview update. You can try both exports without installing anything.
The demo keeps edits in memory, so download your work before reloading.

Word keeps headings, lists and tables editable. It includes the source for
math and diagrams. Standalone HTML preserves their rendered appearance.

The [Chrome extension](https://chromewebstore.google.com/detail/zig-markdown-viewer/iailjfihfppidhdaclkhgjihgnkafkdd?utm_source=reddit&utm_medium=referral&utm_campaign=playground)
also opens local files offline. The file picker works without granting
automatic access to local files.

When you send a document to someone who uses Word, how would you like
equations and diagrams to come through?

[Source](https://github.com/alogic0/zig-markdown-viewer) · [Privacy](https://github.com/alogic0/zig-markdown-viewer/blob/main/PRIVACY.md)

## Show HN submission brief

[Direct link to the running editor](https://alogic0.github.io/zig-markdown-viewer/?utm_source=hackernews#playground)

Use a title beginning with **Show HN** and describe the tool in your own
words. The [Show HN guidance](https://news.ycombinator.com/showhn.html)
asks for a project people can try directly. The [HN guidelines](https://news.ycombinator.com/newsguidelines.html)
exclude generated or AI-edited posts and comments.

- Explain the file or workflow that prompted you to build it.
- Point readers to **Diagrams** to edit a sequence diagram, then compare
  Word and HTML output. No account or extension is required for that test.
- Be ready to discuss renderer size, what runs in Zig, how the preview
  handles user content, and the limits of Word export. If quoting benchmark
  numbers, include the [version and test conditions](RENDERING_BENCHMARK.md).

## YouTube draft and demo

**Video title** — Edit Markdown in Chrome and export to Word in 12 seconds

**Description**

Open the built-in sample in Zig Markdown Viewer, edit the heading beside a
live preview, then download a Word document. The sample includes an equation,
a Mermaid flowchart and Zig code. It works offline.

[Install Zig Markdown Viewer](https://chromewebstore.google.com/detail/zig-markdown-viewer/iailjfihfppidhdaclkhgjihgnkafkdd?utm_source=youtube&utm_medium=video&utm_campaign=playground)
· [Try the editor online](https://alogic0.github.io/zig-markdown-viewer/#playground)

### Recording notes

The [captioned clip](images/reader-demo.mp4) shows the bundled
[moving-average example](examples/moving-average.md) with automatic file
access off. To reproduce it on the approved release, follow these steps.

1. Choose **Try a sample**. Check the equation, flowchart and Zig example.
2. Choose **Edit Markdown** and rename the heading to “A moving average”.
   The preview updates as you type.
3. Return to the viewer and discard the temporary change. Open **Download or
   print** and choose **Word document (.docx)** to export the original note.

To export the same example to standalone HTML from the command line, run

```sh
./build.sh render-html -- docs/examples/moving-average.md -o zig-out/moving-average.html
```

## Two-week review

Record the launch date for each community. Compare the 14 complete days
before launch with the first 14 complete days after launch. Record store
impressions, installs, uninstalls and recurring feedback separately. Keep
a note of the store release date, since an update can affect those totals.

The site's install links carry a source label. Campaign reporting requires
the store's optional [Google Analytics integration](https://developer.chrome.com/docs/webstore/google-analytics).
If it is off, use the store's overall counts and avoid attributing changes to
a specific community. The website itself does not count visits.
