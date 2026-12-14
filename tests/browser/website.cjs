'use strict';

// Run against a local preview or the deployed project URL. See docs/WEBSITE.md.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright-core');

async function run() {
  const url = new URL(process.argv[2] || 'http://127.0.0.1:8794/');
  url.searchParams.set('utm_source', 'ziggit');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_EXE || '/usr/bin/google-chrome' });
  try {
    const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await context.newPage();
    const errors = [], requests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => requests.push(request.url()));
    page.on('response', response => {
      if (response.status() >= 400) errors.push(response.status() + ' ' + response.url());
    });
    page.setDefaultTimeout(8000);
    await page.goto(url.href, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('#indicator.ready');
    for (const [selector, attribute, file] of [
      ['link[rel="icon"][type="image/svg+xml"]', 'href', 'favicon.svg'],
      ['link[rel="icon"][type="image/png"]', 'href', 'icon32.png'],
      ['.brand img', 'src', 'icon128.png'],
    ]) {
      const src = await page.locator(selector).getAttribute(attribute);
      assert.equal(src, 'icons/' + file);
      const icon = await context.request.get(new URL(src, url).href);
      assert.ok(icon.ok(), src);
      assert.deepEqual(await icon.body(), fs.readFileSync(path.join(__dirname, '../../extension', src)), src);
    }
    const theme = await page.locator('meta[name="theme-color"]').getAttribute('content');
    const favicon = fs.readFileSync(path.join(__dirname, '../../extension/icons/favicon.svg'), 'utf8');
    const palette = await page.evaluate(() => {
      const root = document.documentElement;
      const css = getComputedStyle(root);
      return {
        mode: root.dataset.zigMarkdownTheme,
        scheme: css.colorScheme,
        background: css.getPropertyValue('--zig-md-bg').trim(),
        brand: css.getPropertyValue('--brand').trim(),
      };
    });
    assert.equal(palette.mode, 'dark');
    assert.equal(palette.scheme, 'dark');
    assert.equal(palette.background, theme);
    assert.equal(palette.brand, favicon.match(/<rect\b[^>]*fill="([^"]+)"/)[1]);
    const artwork = await page.locator('.intro img').evaluate(async img => {
      await img.decode();
      return img.getAttribute('src');
    });
    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    const socialImage = await page.locator('meta[property="og:image"]').getAttribute('content');
    assert.equal(socialImage, new URL(artwork, canonical).href);
    for (const link of await page.locator('.install').all()) {
      const destination = new URL(await link.getAttribute('href'));
      assert.equal(destination.host, 'chromewebstore.google.com');
      assert.ok(destination.pathname.endsWith('/iailjfihfppidhdaclkhgjihgnkafkdd'));
      assert.equal(destination.searchParams.get('utm_source'), 'ziggit');
    }
    for (const width of [320, 375, 390, 700, 720, 820, 1024, 1440]) {
      await page.setViewportSize({width, height: 840});
      assert.ok(await page.evaluate(() => [document.documentElement, document.querySelector('.toolbar'),
        document.querySelector('.examples')].every(e => e.scrollWidth <= e.clientWidth)), 'Overflow at ' + width);
    }
    const input = page.locator('#input');
    const preview = page.locator('#zig-md-document');
    const sample = name => page.locator('[data-example="' + name + '"]').click();
    const original = await input.inputValue();
    assert.ok(await preview.locator('math').count() > 0);
    assert.equal(await preview.locator('svg').count(), 1);
    assert.equal(await preview.locator('table').count(), 1);
    const beforeTyping = requests.length;
    await input.fill('# My field notes\n\n**Telescope**\n\n![Moon](https://example.org/moon.png)');
    assert.match(await preview.locator('h1').innerText(), /My field notes$/);
    assert.equal(await preview.locator('strong').innerText(), 'Telescope');
    assert.equal(await preview.locator('img').count(), 0);
    await sample('math');
    assert.ok(await preview.locator('math').count() >= 2);
    await sample('code');
    assert.ok(await preview.locator('pre code .syntax-keyword').count() > 0);
    await sample('diagrams');
    assert.equal(await preview.locator('svg').count(), 2);
    await sample('notes');
    assert.ok((await input.inputValue()).startsWith('# My field notes'));
    await page.locator('#reset').click();
    assert.equal(await input.inputValue(), original);
    await page.locator('#copy-source').click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), original);
    await page.locator('#expand-demo').click();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#expand-demo').getAttribute('aria-pressed'), 'false');
    assert.equal(requests.length, beforeTyping, 'Editing caused a network request');
    const download = async format => {
      await page.locator('#export').click();
      const pending = page.waitForEvent('download');
      await page.locator('[data-format="' + format + '"]').click();
      const item = await pending;
      assert.equal(item.suggestedFilename(), 'field-notes.' + format);
      return item.path();
    };
    assert.equal(fs.readFileSync(await download('md'), 'utf8'), original);
    const docx = await download('docx');
    const doc = execFileSync('unzip', ['-p', docx, 'word/document.xml'], { encoding:'utf8' });
    assert.match(doc, /A moon in orbit/);
    assert.match(doc, /<w:tbl>/);
    const html = await download('html');
    const offlineContext = await browser.newContext({ offline: true });
    const offline = await offlineContext.newPage();
    await offline.setContent(fs.readFileSync(html, 'utf8'));
    assert.ok(await offline.locator('#zig-md-document math').count() > 0);
    assert.equal(await offline.locator('#zig-md-document svg').count(), 1);
    assert.equal(await offline.locator('#zig-md-document table').count(), 1);
    assert.ok(await offline.locator('#zig-md-toc nav a').count() > 0);
    await offlineContext.close();
    await page.setViewportSize({width: 375, height: 812});
    await page.locator('[data-open="export"]').click();
    assert.ok(await page.locator('#formats').isVisible());
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('#formats').isHidden());
    await page.locator('[data-open="math"]').click();
    assert.ok(await preview.locator('math').count() >= 2);
    await page.locator('summary').last().click();
    assert.ok(await page.locator('details').last().evaluate(d => d.open));
    url.searchParams.set('utm_source', 'unknown');
    await page.goto(url.href, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('#indicator.ready');
    assert.equal(await input.inputValue(), original);
    const install = new URL(await page.locator('.install').first().getAttribute('href'));
    assert.equal(install.searchParams.get('utm_source'), 'project_site');
    assert.deepEqual(errors, []);
    console.log('Passed at ' + url.origin + url.pathname + ' (live examples, local edits, export, copy, layout and navigation)');
  } finally { await browser.close(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
