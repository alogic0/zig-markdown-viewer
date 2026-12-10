# Rendering measurements for 0.24.3

On an AMD Ryzen 7 7840HS, the 5,000,000-byte prose fixture took a median **145.4 ms** through the Node renderer and **238.5 ms** through Chromium's render and validation path. The browser measurement ends before the document is attached to the visible page.

| Markdown input | Input bytes | Headings | Node render, median | Chromium render and validation, median |
| --- | ---: | ---: | ---: | ---: |
| Headings with short formatted paragraphs | 48,000 | 1,000 | 4.4 ms | 47.6 ms |
| Prose with numbered sections | 5,000,000 | 523 | 145.4 ms | 238.5 ms |

The smaller input repeats the historical migration fixture. The 5 MB input uses numbered headings, bold text, inline code, and long prose paragraphs. Neither fixture contains diagrams or display math. The Node and Chromium harnesses read the same generator. [Fixture source](../tools/benchmark_fixtures.js)

## What the timers cover

- **Node** times the JavaScript call to the Wasm renderer. This includes input encoding, Markdown parsing and rendering, and decoding the resulting HTML and heading metadata.
- **Chromium** times that render call, parsing the HTML into a detached DOM, collecting the nodes for validation, executing the Zig policy, and applying its decisions. Page navigation, initial Wasm loading, visible layout, and paint are outside the interval.
- Each harness loads its modules once, visits fixtures in the order defined by the generator, and records five samples per fixture. The runs below used release-small Wasm, Zig 0.17.1, Node v24.22.2, and headless Chrome 158.0.8127.107 on Ubuntu 24.04 x86-64. The Node and browser harnesses ran sequentially.

| Fixture | Runtime | Five samples in run order, ms |
| --- | --- | --- |
| 48,000 bytes | Node | 5.96, 4.40, 6.29, 4.04, 3.94 |
| 48,000 bytes | Chromium | 50.4, 50.3, 46.8, 47.6, 47.4 |
| 5,000,000 bytes | Node | 150.67, 143.10, 147.95, 145.39, 138.84 |
| 5,000,000 bytes | Chromium | 259.4, 238.5, 238.0, 246.6, 238.1 |

## Reproduce the measurements

The benchmark revision is `5e82c57d5caacd69ca4a2261304c8d5d3b6e71a8`. From that checkout, run the following commands in order. The first command installs the measured Wasm modules. Set `CHROME_EXE` if Chromium is outside your executable search path.

```sh
./build.sh test
node tools/benchmark_wasm.cjs > zig-out/benchmark-node.json
./build.sh chromium-migration-benchmark
```

Read `measurements.large` and `measurements.prose_5mb` in the Node JSON and in `zig-out/migration-browser-benchmark.json`. Both reports include the raw samples and input lengths. The timing fields used above are `render_median_ms` in Node and `pipeline_median_ms` in Chromium.

The shipped **renderer.wasm is 950,393 bytes** and **app.wasm is 158,475 bytes**, measured individually before compression. The application module serves the popup and service worker. The document viewer also loads the renderer.
