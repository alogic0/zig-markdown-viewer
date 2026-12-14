# Ziggit launch draft

**Suggested title** — Reading and editing Markdown in Chrome with Zig and WebAssembly

[Watch the 12-second demo](images/reader-demo.mp4) · [Install from the Chrome Web Store](https://chromewebstore.google.com/detail/zig-markdown-viewer/iailjfihfppidhdaclkhgjihgnkafkdd)

I built Zig Markdown Viewer for the times a README opens as a wall of plain text. My test note follows three temperature readings through a moving average. You can see the equation, a Mermaid flowchart and the Zig function together, then edit the Markdown beside a live preview.

Choose **Try a sample** to open that note offline. The sample and the file picker work without enabling automatic file access. On a raw Markdown link, choose **View once** or allow that site.

The parser, math typesetter, syntax highlighter and Mermaid renderer compile from Zig to WebAssembly. The viewer can export a standalone HTML page with the rendered equation and diagram. Word export keeps the equations and diagrams as editable source.

[Source and build instructions](https://github.com/alogic0/zig-markdown-viewer#build-and-load) · [Privacy](https://github.com/alogic0/zig-markdown-viewer/blob/main/PRIVACY.md)

If you try it, what was the first file you opened, and where did you get stuck? A description of the file type is enough. Please leave private paths and contents out of replies.

---

## Posting notes

Wait for the matching store update. Attach the captioned clip and use the
public repository links above. The clip shows the bundled
[moving-average example](examples/moving-average.md) in Chrome with automatic
file access off.

1. Choose **Try a sample**. Check the equation, flowchart and Zig example.
2. Choose **Edit Markdown** and rename the heading to “A moving average”.
   The preview updates as you type.
3. Return to the viewer and discard the temporary change. Open **Download or
   print** and choose **Word document (.docx)** to export the original note.

To export the same example to standalone HTML from the command line, run

```sh
./build.sh render-html -- docs/examples/moving-average.md -o zig-out/moving-average.html
```
