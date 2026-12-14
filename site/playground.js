(() => {
  'use strict';
  const samples = {
    notes: String.raw`# A moon in orbit

In this model, a moon completes one circular
orbit every **8 hours** at a constant speed.

## Orbital angle

In two hours, the moon makes a quarter turn.

~~~math
\theta = 360^\circ \times \frac{2}{8} = 90^\circ
~~~

## Observation plan

~~~mermaid
flowchart LR
  A[Observe] --> B[Plot] --> C[Compare]
~~~

| Time | Angle | Orbit |
| ---: | ---: | ---: |
| 0 h | 0° | Start |
| 2 h | 90° | Quarter |
| 4 h | 180° | Half |

- [x] Mark the starting position
- [ ] Plot the next two positions`,
    math: String.raw`# How fast is the moon moving?

Assume a circular orbit of radius $r$ and
a period of $T$. In one orbit the moon
travels a distance of $2\pi r$.

## Orbital speed

~~~math
v = \frac{2\pi r}{T}
~~~

## Worked example

For a radius of **40,000 km** and a
period of **8 hours**, the speed is

~~~math
v = \frac{2\pi \times 40{,}000}{8}
  \approx 31{,}416\,\text{km/h}
~~~`,
    diagrams: `# Mapping an orbit

Follow a telescope image from the camera
to a chart of the moon's path.

~~~mermaid
flowchart LR
  A[Camera] --> B[Image]
  B --> C[Archive]
  B --> D[Orbit plot]
~~~

## Capturing a frame

~~~mermaid
sequenceDiagram
  participant Observer
  participant Telescope
  Observer->>Telescope: Take an exposure
  Telescope-->>Observer: Image and timestamp
~~~`,
    code: `# Where is the moon?

Our model moon completes a full turn every
**8 hours**. Wrap the angle back to zero
at the start of each new orbit.

## Python

~~~python
def angle(hours):
    return (360 * hours / 8) % 360

print(angle(10))  # 90 degrees
~~~

## Zig

~~~zig
fn angle(hours: f64) f64 {
    return @mod(360.0 * hours / 8.0, 360.0);
}
~~~`,
  };
  const byId = id => document.getElementById(id);
  const input = byId('input'), preview = byId('zig-md-document'), highlight = byId('highlight');
  const indicator = byId('indicator'), numbers = byId('numbers'), formats = byId('formats');
  const demo = byId('playground'), expander = byId('expand-demo');
  const drafts = { ...samples };
  let active = 'notes', app, renderer, timer, notice;
  const sanitize = html => ZigMarkdownSanitizer.sanitize(html, location.href);

  function notify(text) {
    const status = byId('message');
    clearTimeout(notice);
    status.textContent = text;
    status.hidden = false;
    notice = setTimeout(() => { status.hidden = true; }, 2600);
  }

  function scrollSource() {
    highlight.style.transform = `translate(${-input.scrollLeft}px,${-input.scrollTop}px)`;
    numbers.style.transform = `translateY(${-input.scrollTop}px)`;
  }

  function documentFragment(source) {
    const result = sanitize(renderer.render(source));
    // Keep user-supplied URLs out of page requests, including same-origin images.
    for (const img of result.querySelectorAll('img')) {
      img.replaceWith(document.createTextNode(img.alt || '[image]'));
    }
    return result;
  }

  function render() {
    clearTimeout(timer);
    const source = input.value;
    input.classList.remove('painted');
    highlight.replaceChildren();
    numbers.textContent = source.split('\n').map((_, i) => i + 1).join('\n');
    if (!renderer) return;
    try {
      const fragment = documentFragment(source);
      const code = sanitize(renderer.renderSource('markdown', source)).querySelector('code');
      if (code && code.textContent === source) {
        highlight.replaceChildren(...code.childNodes);
        input.classList.add('painted');
      }
      preview.replaceChildren(fragment);
      if (!source.trim()) preview.textContent = 'Type Markdown to see your preview.';
      indicator.textContent = 'Live';
      indicator.classList.add('ready');
      scrollSource();
    } catch {
      indicator.textContent = 'Paused';
      indicator.classList.remove('ready');
      preview.textContent = 'This example is too complex to render here. Try a smaller section or reset the sample.';
    }
  }

  function choose(key) {
    drafts[active] = input.value;
    active = key;
    for (const button of document.querySelectorAll('[data-example]')) {
      button.setAttribute('aria-pressed', String(button.dataset.example === key));
    }
    input.value = drafts[key];
    input.setSelectionRange(0, 0);
    input.scrollTo(0, 0);
    preview.scrollTo(0, 0);
    render();
    scrollSource();
  }

  function menu(open) {
    formats.hidden = !open;
    byId('export').setAttribute('aria-expanded', String(open));
    if (open) formats.querySelector('button').focus({ preventScroll: true });
  }

  function expand(on) {
    demo.classList.toggle('expanded', on);
    expander.setAttribute('aria-pressed', String(on));
    expander.title = on ? 'Exit expanded view' : 'Expand playground';
    expander.setAttribute('aria-label', expander.title);
    expander.querySelector('use').setAttribute('href', on ? '#shrink' : '#expand');
    for (const node of document.querySelectorAll('.mast,main>section:not(.demo),footer,.skip')) node.inert = on;
    if (!on) demo.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }

  async function asset(file) {
    const res = await fetch('engine/' + file);
    if (!res.ok) throw Error('Missing asset ' + file);
    return res;
  }

  async function htmlExport(source) {
    const article = document.createElement('article');
    article.append(documentFragment(source));
    const headings = renderer.headings.filter(h => h.level <= 3);
    let css = await (await asset('content.css')).text();
    if (article.querySelector('.zig-math-composite')) {
      const font = 'fonts/ZigMathSTIX.woff2';
      const fontData = await (await asset(font)).blob();
      const url = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(fontData);
      });
      css += (await (await asset('math.css')).text()).replace(font, url);
    }
    return ZigMarkdownStandalone.buildHtml({
      documentHtml: article.innerHTML, css, centered: true,
      theme: document.documentElement.dataset.zigMarkdownTheme,
      title: headings[0]?.label || 'Markdown document',
      tocHtml: app.presentation({ headings }).toc, tocVisible: headings.length > 1,
    });
  }

  async function download(format) {
    menu(false);
    byId('export').focus({ preventScroll: true });
    const source = input.value, name = active === 'notes' ? 'field-notes' : active;
    try {
      let data = source, type = 'text/markdown;charset=utf-8';
      if (format === 'docx') {
        const fragment = sanitize(renderer.textExportHtml(source));
        data = app.docx(ZigMarkdownDocx.parts(fragment, location.href));
        type = ZigMarkdownDocx.mime;
      } else if (format === 'html') {
        data = await htmlExport(source);
        type = 'text/html;charset=utf-8';
      }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([data], { type }));
      link.download = name + '.' + format;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch {
      notify('Could not export this document. Try a smaller section.');
    }
  }

  input.addEventListener('scroll', scrollSource);
  input.addEventListener('input', () => {
    clearTimeout(timer);
    if (input.value.length < 8000) render();
    else {
      highlight.replaceChildren();
      input.classList.remove('painted');
      timer = setTimeout(render, 160);
    }
  });
  input.addEventListener('compositionend', render);
  for (const button of document.querySelectorAll('[data-example]')) {
    button.onclick = () => choose(button.dataset.example);
  }
  for (const a of document.querySelectorAll('[data-open]')) a.onclick = () => {
    if (a.dataset.open === 'export') {
      if (!byId('export').disabled) menu(true);
    } else choose(a.dataset.open);
  };
  byId('reset').onclick = () => {
    input.value = samples[active];
    choose(active);
    notify('Example restored');
  };
  byId('copy-source').onclick = async () => {
    try {
      await navigator.clipboard.writeText(input.value);
      notify('Markdown copied');
    } catch {
      input.focus();
      input.select();
      notify('Text selected. Use your keyboard to copy.');
    }
  };
  expander.onclick = () => expand(!demo.classList.contains('expanded'));
  byId('export').onclick = () => menu(formats.hidden);
  for (const b of formats.querySelectorAll('button')) b.onclick = () => download(b.dataset.format);
  document.addEventListener('pointerdown', e => { if (!e.target.closest('.downloads')) menu(false); });
  document.addEventListener('focusin', e => { if (!e.target.closest('.downloads')) menu(false); });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (!formats.hidden) {
      menu(false);
      byId('export').focus();
    } else if (demo.classList.contains('expanded')) {
      expand(false);
      expander.focus();
    }
  });

  // Limit attribution to known launch links, independent of the editor input.
  const from = new URLSearchParams(location.search).get('utm_source');
  if (['ziggit', 'reddit', 'hackernews', 'github'].includes(from)) {
    for (const cta of document.querySelectorAll('.install')) {
      const url = new URL(cta.href);
      url.searchParams.set('utm_source', from);
      cta.href = url.href;
    }
  }
  async function wasm(name) {
    const response = await asset(name + '.wasm');
    return (await WebAssembly.instantiate(await response.arrayBuffer(), {})).instance;
  }
  input.value = samples.notes;
  render();
  Promise.all([wasm('app'), wasm('renderer')]).then(([core, engine]) => {
    app = new ZigViewerApp.App(core);
    ZigMarkdownSanitizer.initialize(app);
    ZigMarkdownStandalone.initialize(app);
    renderer = new ZigMarkdownRenderer.Renderer(engine);
    byId('export').disabled = false;
    render();
  }).catch(() => {
    indicator.textContent = 'Unavailable';
    preview.textContent = 'The preview could not load. Refresh the page to try again, or copy your Markdown before leaving.';
  });
})();
