# Ziggit launch draft

**Suggested title** — A Zig-powered Markdown viewer for Chromium, with local math and Mermaid rendering

---

I built a Chromium extension for reading Markdown files that contain equations, diagrams and source code. The attached 12-second clip follows one temperature reading from a moving-average equation through a Mermaid flowchart to the Zig function that computes the result. You can switch to the original Markdown and jump to a heading from either view.

Zig compiles the parser, math typesetter, syntax highlighter and Mermaid engine into WebAssembly. Once the extension is built, the example renders offline. The same rendering core can also turn the file into a standalone HTML document from the command line.

To try it, build with Zig 0.17.1, load the unpacked extension and open `docs/examples/moving-average.md`. The README covers installation and the file-access setting for local documents. [Source and installation instructions](https://github.com/alogic0/zig-markdown-viewer#build-and-load)

---

## Replay the demo

The recording uses the unpacked 0.34.0 extension in Chromium. [Watch the captioned recording](images/reader-demo.mp4) · [Open the example Markdown](examples/moving-average.md)

1. From the repository root, run `./build.sh --release=small`. In `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select `zig-out/extension`.
2. Open the extension details and enable **Allow access to file URLs**. Open `docs/examples/moving-average.md` in Chromium. The page shows the equation for 20 °C and the flowchart from **Probe** to **Mean**.
3. Select **Toggle rendered and raw Markdown** in the toolbar to see the TeX and Mermaid source.
4. Press **Alt+Shift+H**, type `Implementation`, then press **Enter**. The viewer returns to the rendered document and focuses the heading above the Zig function.

This command exports the same example to a standalone HTML file.

```sh
./build.sh render-html -- docs/examples/moving-average.md -o zig-out/moving-average.html
```

When posting on Ziggit, attach the recording alongside the draft and link the repository revision that contains the example.
