import { command as cdp, delay, fixture } from './driver.js';

export async function run({ origin }) {
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
  const command = (method, params) => cdp(method, params, sessionId);
  const screenshot = name => fixture('screenshot', { name, sessionId });
  const evaluate = async expression => {
    const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  async function checkDiagramMarkerColors() {
    const colors = await evaluate(`(() => {
      const style = suffix => getComputedStyle(document.querySelector('circle.zig-diagram-state-' + suffix));
      const start = style('start').fill, dot = style('end-dot').fill, end = style('end');
      const zero = getComputedStyle(document.querySelector('circle.zig-diagram-er-zero'));
      const forced = matchMedia('(forced-colors: active)').matches, print = matchMedia('print').matches;
      const probe = document.body.appendChild(document.createElement('span'));
      probe.style.color = forced ? 'CanvasText' : print ? '#333' : 'var(--zig-md-muted)';
      const ink = getComputedStyle(probe).color;
      probe.style.color = forced ? 'Canvas' : print ? 'white' : 'var(--zig-md-surface-raised)';
      const paper = getComputedStyle(probe).color;
      probe.remove();
      return { start, dot, stroke: end.stroke, fill: end.fill, zeroInk: zero.stroke, zeroFill: zero.fill, ink, paper };
    })()`);
    if (colors.start !== colors.ink || colors.dot !== colors.ink || colors.stroke !== colors.ink ||
      colors.fill !== colors.paper || colors.fill === colors.stroke || colors.zeroInk !== colors.ink ||
      colors.zeroFill !== colors.paper) throw Error('Diagram marker colors: ' + JSON.stringify(colors));
  }
  async function checkAlertContrast(theme) {
    const ratios = await evaluate(`(() => {
      document.documentElement.dataset.zigMarkdownTheme = ${JSON.stringify(theme)};
      const title = document.querySelector('.zig-md-alert-title');
      if (!title?.checkVisibility()) throw Error('Alert title is hidden');
      const canvas = document.createElement('canvas').getContext('2d');
      function luminance(color) {
        canvas.fillStyle = color;
        canvas.fillRect(0, 0, 1, 1);
        const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data;
        function linear(channel) {
          const value = channel / 255;
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        }
        return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
      }
      let surface = title;
      while (surface.parentElement && getComputedStyle(surface).backgroundColor === 'rgba(0, 0, 0, 0)') surface = surface.parentElement;
      const quote = title.closest('blockquote');
      const original = quote.className;
      const ratios = {};
      for (const kind of ['note', 'tip', 'important', 'warning', 'caution']) {
        quote.className = 'zig-md-alert zig-md-alert-' + kind;
        const background = luminance(getComputedStyle(surface).backgroundColor);
        const text = luminance(getComputedStyle(title).color);
        ratios[kind] = (Math.max(background, text) + 0.05) / (Math.min(background, text) + 0.05);
      }
      quote.className = original;
      return ratios;
    })()`);
    for (const [kind, ratio] of Object.entries(ratios)) {
      if (ratio < 4.5) throw Error(`${kind} title contrast is ${ratio.toFixed(2)}:1 in the ${theme} theme`);
    }
  }
  await command('Page.enable');
  await command('Runtime.enable');
  await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const reports = [];
  for (const viewport of [{ name: 'desktop', width: 1280, height: 900 }, { name: 'mobile', width: 390, height: 844 }]) {
    await command('Emulation.setDeviceMetricsOverride', { width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: false });
    const url = `${origin}/diagrams-e2e.html?viewport=${viewport.name}`;
    await command('Page.navigate', { url });
    let result;
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      result = await evaluate(`location.href === ${JSON.stringify(url)} ? globalThis.diagramResult || null : null`);
      if (result) break;
      await delay(50);
    }
    if (!result?.passed) throw Error(`${viewport.name}: ${JSON.stringify(result)}`);
    if (viewport.name === 'mobile') {
      const focused = await evaluate(`(() => {
        const container = [...document.querySelectorAll('.zig-diagram-container')].find(node => node.scrollWidth > node.clientWidth);
        if (!container) return false;
        container.scrollLeft = 0; container.focus();
        return document.activeElement === container;
      })()`);
      if (!focused) throw Error('wide diagram cannot receive native keyboard focus');
      await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
      await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
      await delay(200);
      const scrolled = await evaluate(`(() => { const node = document.activeElement; const moved = node.scrollLeft > 0; node.scrollLeft = 0; node.blur(); window.scrollTo(0,0); return moved; })()`);
      if (!scrolled) throw Error('wide diagram cannot scroll with the keyboard');
      result.keyboardScroll = true;
    }
    const scrollbar = await evaluate("getComputedStyle(document.documentElement).scrollbarColor");
    if (scrollbar === 'auto') throw Error('global scrollbar theme is missing');
    await checkAlertContrast('dark');
    await checkDiagramMarkerColors();
    await checkAlertContrast('light');
    await checkDiagramMarkerColors();
    await command('Emulation.setEmulatedMedia', { media: 'print' });
    if (!await evaluate("getComputedStyle(document.querySelector('.zig-diagram-container')).overflowX === 'visible'")) throw Error('print clips diagram overflow');
    await checkAlertContrast('light');
    await checkDiagramMarkerColors();
    await command('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
    if (!await evaluate(`(() => {
      const probe = document.createElement('span'); probe.style.color = 'CanvasText'; document.body.append(probe);
      const ink = getComputedStyle(probe).color; probe.style.color = 'Canvas'; const paper = getComputedStyle(probe).color; probe.remove();
      const root = document.documentElement, previous = root.dataset.zigMarkdownTheme;
      let valid = true;
      for (const theme of ['light', 'dark']) {
        root.dataset.zigMarkdownTheme = theme;
        const note = getComputedStyle(document.querySelector('.zig-diagram-note-box'));
        valid = valid && getComputedStyle(document.querySelector('.zig-diagram-label')).fill === ink && note.fill === paper && note.stroke === ink && getComputedStyle(root).scrollbarColor === 'auto';
      }
      root.dataset.zigMarkdownTheme = previous; return valid;
    })()`)) throw Error('forced colors lost system ink or scrollbar behavior');
    await checkDiagramMarkerColors();
    await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    result.printAndForcedColors = true;
    reports.push({ viewport, ...result });
    await screenshot(viewport.name);
    await evaluate("document.documentElement.dataset.zigMarkdownTheme = 'dark'");
    await screenshot(viewport.name + '-dark');
  }
  return reports;
}
