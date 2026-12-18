// Echte PDF en app: opt-in, papiermaat bij pan/zoom/rotatie, doorlopend,
// kruislijnen zonder invoer te onderscheppen, voorkeuren na herladen.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { PDFDocument } from 'pdf-lib';
const root = fileURLToPath(new URL('../', import.meta.url));
const cache = await mkdtemp(path.join(tmpdir(), 'opds-guides-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser, page;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1800, height: 1000 }, deviceScaleFactor: 2 });
  page = await context.newPage(); page.setDefaultTimeout(15000);
  const errors = []; page.on('pageerror', e => { errors.push(e.message); console.error('Browser error:', e.message); });
  const url = `http://127.0.0.1:${server.httpServer.address().port}/`;
  await page.goto(url, { timeout: 120000 }); await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });
  const pdf = await PDFDocument.create(); pdf.addPage([720, 504]); pdf.addPage([360, 504]);
  const bytes = Array.from(await pdf.save());
  async function load() {
    await page.evaluate(async bytes => {
      const { createTab } = await import('/js/ui/chrome/tabs.js');
      const { loadPDF } = await import('/js/pdf/loader.js');
      const { index } = createTab('/viewport-guides.pdf');
      await loadPDF('/viewport-guides.pdf', index, new Uint8Array(bytes));
    }, bytes);
    await page.waitForSelector('#pdf-container.visible');
  }
  await load();
  assert.equal(await page.locator('.viewport-guides').count(), 0);
  await page.click('[data-tab="view"]');
  await page.click('#ribbon-rulers'); await page.click('#ribbon-crosshairs');
  await page.waitForSelector('.ruler-x-tick', { state: 'attached' });
  assert.equal(await page.locator('.ruler-unit').textContent(), 'mm');
  await page.evaluate(async () => {
    const { state } = await import('/js/core/state.ts'); state.preferences.paperSizeUnit = 'in';
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { renderPage } = await import('/js/pdf/renderer.js');
    getActiveDocument().scale = 2; await renderPage(1);
  });
  await page.waitForFunction(() => document.querySelector('.ruler-unit')?.textContent === 'in');
  await page.waitForFunction(() => {
    const tick = document.querySelector('.ruler-x-tick[data-value="2"]');
    const c = document.getElementById('canvas-container').getBoundingClientRect();
    const h = document.getElementById('pdf-container').getBoundingClientRect();
    const x = Number(tick?.getAttribute('transform').match(/translate\(([^ ]+)/)?.[1]);
    return Math.abs(x - (c.left - h.left + 288)) < 1;
  });
  const box = await page.locator('#pdf-container').boundingBox();
  await page.mouse.move(box.x + 450, box.y + 250);
  await page.waitForSelector('.viewport-crosshairs');
  const point = await page.evaluate(() => {
    const host = document.getElementById('pdf-container'), b = host.getBoundingClientRect();
    return { path: document.querySelector('.viewport-crosshairs path').getAttribute('d'), target: document.elementFromPoint(b.left + 450, b.top + 250).tagName,
      pointerEvents: getComputedStyle(document.querySelector('.viewport-guides')).pointerEvents };
  });
  assert.ok(point.path.includes('M0 250H') && point.path.includes('M450 0V'));
  assert.notEqual(point.target, 'svg'); assert.equal(point.pointerEvents, 'none');
  await page.mouse.move(5, 5); await page.waitForFunction(() => !document.querySelector('.viewport-crosshairs'));
  // De native app levert deze viewportgegevens; geen native IPC in Chromium.
  await page.evaluate(async () => {
    const { viewport } = await import('/js/pdf/pdf-viewport.js');
    Object.assign(viewport, { pageW: 720, pageH: 504, zoom: 2, offsetX: 80, offsetY: 60, rotation: 0, viewRotation: 0 });
    viewport.active = true;
  });
  await page.waitForFunction(() => {
    const tick = document.querySelector('.ruler-x-tick[data-value="2"]');
    const c = document.getElementById('pdf-canvas').getBoundingClientRect();
    const h = document.getElementById('pdf-container').getBoundingClientRect();
    const x = Number(tick?.getAttribute('transform').match(/translate\(([^ ]+)/)?.[1]);
    return Math.abs(x - (c.left - h.left + 368)) < 1;
  });
  await page.evaluate(async () => { const { viewport } = await import('/js/pdf/pdf-viewport.js'); viewport.active = false; });
  await page.evaluate(async () => { const { draaiWeergave } = await import('/js/pdf/weergave-draaien.js'); await draaiWeergave(90); });
  await page.waitForTimeout(300);
  const rotated = await page.evaluate(() => [...document.querySelectorAll('.ruler-x-tick')].map(e => Number(e.dataset.value)));
  assert.ok(rotated.length && Math.max(...rotated) <= 7, 'rotated 504pt width is seven inches');
  await page.evaluate(async () => { const { setViewMode } = await import('/js/pdf/renderer.js'); await setViewMode('continuous'); });
  await page.waitForSelector('.page-wrapper[data-page="1"] .canvas-container-cont');
  await page.waitForSelector('.ruler-x-tick', { state: 'attached' });
  await page.evaluate(() => { document.getElementById('pdf-container').scrollTop = 100; });
  await page.waitForTimeout(200);
  const alignment = await page.evaluate(() => {
    const h = document.getElementById('pdf-container').getBoundingClientRect(), g = document.querySelector('.viewport-guides').getBoundingClientRect();
    return { x: g.left - h.left, y: g.top - h.top };
  });
  assert.ok(Math.abs(alignment.x) <= 1 && Math.abs(alignment.y) <= 1, 'rulers stay at viewport edges on scroll');
  await page.setViewportSize({ width: 1500, height: 850 }); await page.waitForTimeout(200);
  const screenshotBounds = await page.locator('#pdf-container').boundingBox();
  await page.mouse.move(screenshotBounds.x + 260, screenshotBounds.y + 220);
  await page.waitForSelector('.viewport-crosshairs');
  if (process.env.OPDS_GUIDES_SCREENSHOT) await page.screenshot({ path: process.env.OPDS_GUIDES_SCREENSHOT });
  await page.click('#ribbon-crosshairs');
  await page.mouse.move(box.x + 200, box.y + 150);
  assert.equal(await page.locator('.viewport-crosshairs').count(), 0);
  const content = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const doc = getActiveDocument(); return { modified: doc.modified, annotations: doc.annotations.length };
  });
  assert.deepEqual(content, { modified: false, annotations: 0 }, 'view aids do not change PDF content');
  await page.reload({ timeout: 120000 }); await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });
  const prefs = await page.evaluate(async () => { const { state } = await import('/js/core/state.ts'); return [state.preferences.showRulers, state.preferences.showCrosshairs]; });
  assert.deepEqual(prefs, [true, false]);
  assert.equal(await page.locator('.viewport-guides').count(), 0, 'no document means no rulers');
  await load(); await page.waitForSelector('.ruler-x-tick', { state: 'attached' });
  await page.click('[data-tab="view"]'); await page.click('#ribbon-rulers');
  await page.waitForFunction(() => !document.querySelector('.viewport-guides'));
  assert.deepEqual(errors, []);
  console.log('PASS: opt-in, DPI2 paper units, pan/zoom, rotation, crosshairs/leave, continuous scroll, resize, independent toggles and reload');
} catch (error) {
  if (page && process.env.OPDS_GUIDES_SCREENSHOT) {
    await page.screenshot({ path: process.env.OPDS_GUIDES_SCREENSHOT.replace('.png', '-failure.png') }).catch(() => {});
  }
  throw error;
} finally { await browser?.close(); await server.close(); await rm(cache, { recursive: true, force: true }); }
