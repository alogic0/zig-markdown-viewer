# Rendering measurements for 0.45.5

Chrome 158 took a median **164.3 ms** to render a 5,000,000-byte prose
document on an AMD Ryzen 7 7840HS. Rendering and validating the same
document took **236.4 ms** before visible layout and paint.

| Markdown input | Input bytes | Headings | Render, median | Render and validate, median |
| --- | ---: | ---: | ---: | ---: |
| Headings with short formatted paragraphs | 48,000 | 1,000 | 4.6 ms | 46.6 ms |
| Prose with numbered sections | 5,000,000 | 523 | 164.3 ms | 236.4 ms |

Both tests use the [same fixtures](../tools/benchmark_fixtures.js). The smaller
one repeats the historical migration sample. The larger one uses numbered
headings, bold text, inline code and long paragraphs. Both omit diagrams and
display math.

## What the timers cover

- **Render** measures a call to the Wasm renderer through zig-cdp's Chrome
  session. The timer runs inside Chrome and includes encoding the input,
  parsing Markdown, rendering and decoding the HTML and heading metadata.
- **Render and validate** also parses the HTML into a detached DOM, collects
  nodes for validation, runs the Zig policy and applies its decisions.
- Both timers exclude browser startup, navigation, Wasm loading, layout and
  paint. Each harness loads the modules once and runs the fixtures in order.

The two runs used release-small Wasm, Zig 0.17.1 and headless Chrome
158.0.8127.107 on Ubuntu 24.04 x86-64. They ran one after the other.

| Fixture | Operation | Five samples in run order, ms |
| --- | --- | --- |
| 48,000 bytes | Render | 5.2, 4.9, 4.6, 4.2, 4.2 |
| 48,000 bytes | Render and validate | 52.5, 48.5, 46.6, 45.7, 45.7 |
| 5,000,000 bytes | Render | 172.3, 164.3, 164.7, 160.7, 159.7 |
| 5,000,000 bytes | Render and validate | 261.4, 243.1, 235.8, 235.4, 236.4 |

## Reproduce the measurements

The measured revision was `c6c34fdaac22955d28c714b0a2e93d827ee0baeb`.
Install the [browser prerequisites](../README.md#verification) and run the
commands in order.

```sh
./tools/build_cdp.sh
./build.sh test
./build.sh benchmark-wasm > zig-out/benchmark-wasm.json
./build.sh chromium-migration-benchmark
```

Both reports include samples and input lengths under `measurements.large`
and `measurements.prose_5mb`. Read `render_median_ms` in
`zig-out/benchmark-wasm.json` and `pipeline_median_ms` in
`zig-out/migration-browser-benchmark.json`.

The measured build contains **1,003,322 bytes** of `renderer.wasm` and
**193,147 bytes** of `app.wasm` before compression. The popup and service
worker use the application module. The viewer also loads the renderer.
