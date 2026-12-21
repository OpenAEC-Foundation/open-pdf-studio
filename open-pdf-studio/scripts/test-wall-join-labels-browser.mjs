// #1543: full-width wall checkbox labels in the real properties panel.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-wall-labels-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  await page.evaluate(async () => {
    await (await import('/js/pdf/loader.js')).createBlankPDF(595, 842, 1);
    const { state, getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const doc = getActiveDocument();
    doc.annotations = [createAnnotation({ type: 'wall', page: 1,
      startX: 40, startY: 40, endX: 200, endY: 40, dikteMm: 100 })];
    doc.selectedAnnotation = doc.annotations[0];
    doc.selectedAnnotations = [doc.annotations[0]];
    state.currentTool = 'select';
    const properties = await import('/js/solid/stores/propertiesStore.js');
    properties.storeShowProperties(doc.annotations[0]);
    if (properties.collapsedSections().wall) properties.toggleSection('wall');
  });
  const start = page.locator('#prop-wall-join-start');
  const end = page.locator('#prop-wall-join-end');
  await start.waitFor({ state: 'visible' });
  for (const language of ['en', 'nl', 'ar']) {
    await page.evaluate(async language => {
      await (await import('/js/i18n/config.js')).default.changeLanguage(language);
    }, language);
    for (const width of [300, 200]) {
      await page.evaluate(width => document.documentElement.style.setProperty('--properties-panel-width', `${width}px`), width);
      await page.waitForTimeout(100);
      const measurements = await page.locator('#prop-wall-section label:has(input[type="checkbox"])').evaluateAll(labels => labels.map(label => {
        const box = label.getBoundingClientRect();
        const row = label.parentElement.getBoundingClientRect();
        const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
        const rects = [];
        for (let node; (node = walker.nextNode());) {
          if (!node.textContent.trim()) continue;
          const range = document.createRange(); range.selectNodeContents(node);
          rects.push(...Array.from(range.getClientRects()));
        }
        return { text: label.textContent.trim(), lines: new Set(rects.map(r => Math.round(r.top))).size,
          inside: box.left >= row.left && box.right <= row.right + 1 && rects.every(r => r.left >= row.left && r.right <= row.right + 1) };
      }));
      if (language === 'en' && width === 300 && process.env.OPDS_WALL_LABEL_SCREENSHOT) {
        await page.locator('#prop-wall-section').screenshot({ path: process.env.OPDS_WALL_LABEL_SCREENSHOT });
      }
      assert.equal(measurements.length, 2);
      for (const m of measurements) {
        assert.ok(m.inside, `${language}/${width}: ${m.text} stays within the panel`);
        if (width === 300) assert.equal(m.lines, 1, `${language}: ${m.text} occupies one line at default width`);
      }
    }
  }
  // Clicking the label still changes the same property; keyboard activation
  // and locked-wall disabling remain available.
  await start.locator('..').click();
  assert.equal(await start.isChecked(), false);
  assert.equal(await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument().annotations[0].noJoinStart), true);
  await end.focus(); await page.keyboard.press('Space');
  assert.equal(await end.isChecked(), false);
  await page.evaluate(async () => {
    const doc = (await import('/js/core/state.ts')).getActiveDocument();
    doc.annotations[0].locked = true;
    (await import('/js/solid/stores/propertiesStore.js')).storeShowProperties(doc.annotations[0]);
  });
  assert.equal(await start.isDisabled(), true); assert.equal(await end.isDisabled(), true);
  assert.deepEqual(errors, []);
  console.log('Wall join labels: English/Dutch/Arabic, default/narrow widths, label click, keyboard and locked state passed.');
} finally {
  await browser?.close(); await server.close(); await rm(cache, { recursive: true, force: true });
}
