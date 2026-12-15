// The notice about missing page-drawing files (#1427) in the real app UI:
// shown once for "both missing" with the files, the folder and two buttons;
// it does not close on a click outside; nothing for "nothing missing".
//   node scripts/test-render-helpers-notice-browser.mjs
// Set OPDS_UI_SCREENSHOT_DIR to save a screenshot.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-render-helpers-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18493, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1300, height: 800 }, locale: 'en-US' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });

  const MAP = 'C:\\Program Files\\Open PDF Studio';
  const geopend = [];
  // The same wiring as the app, with a stubbed answer from Rust.
  const run = (status, vooraf = 1) => page.evaluate(async ({ status, MAP, vooraf }) => {
    const { maakControle, DIALOOG } = await import('/js/help/render-helpers-melding.js');
    const { openDialog } = await import('/js/solid/stores/dialogStore.js');
    window.__geopend = [];
    const c = maakControle({
      inTauri: () => true, gehost: () => false,
      haalStatus: async () => status,
      toon: (m) => openDialog(DIALOOG, m),
    });
    const resultaten = [];
    for (let i = 0; i < vooraf; i++) resultaten.push(await c.controleer(i ? 'render-fout' : 'start'));
    return resultaten;
  }, { status, MAP, vooraf });

  // Nothing missing: nothing on screen.
  assert.deepEqual(await run({ folder: MAP, missing: [], cannotStart: false }), [false]);
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.render-helpers-dialog').count(), 0, 'nothing shown when the files are there');

  // Both missing, asked three times: one notice.
  const uitkomst = await run({ folder: MAP, missing: ['pdfium-worker.exe', 'pdfium.dll'], cannotStart: false }, 3);
  assert.deepEqual(uitkomst, [true, false, false]);
  await page.waitForSelector('.render-helpers-dialog', { timeout: 20000 });
  assert.equal(await page.locator('.render-helpers-dialog').count(), 1, 'one notice');

  const tekst = await page.locator('.render-helpers-dialog').innerText();
  const bestanden = await page.locator('#render-helpers-files li').allInnerTexts();
  assert.deepEqual(bestanden, ['pdfium-worker.exe', 'pdfium.dll']);
  assert.equal(await page.locator('#render-helpers-folder').innerText(), MAP);
  assert.match(tekst, /virus scanner/i);
  assert.match(tekst, /quarantine/i);
  assert.match(tekst, /exception/i);
  assert.match(tekst, /install Open PDF Studio again/i);
  assert.match(await page.locator('#render-helpers-effect').innerText(), /stay blank/i);
  assert.ok(await page.locator('#render-helpers-explain').isVisible(), 'explanation button');
  assert.ok(await page.locator('#render-helpers-close').isVisible(), 'close button');
  assert.equal(await page.locator('.render-helpers-dialog .modal-close-btn').count(), 1, 'title bar close button');

  // A click outside does not close it.
  await page.mouse.click(5, 5);
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.render-helpers-dialog').count(), 1, 'stays open after a click outside');

  // Squared corners, no move cursor on the title bar.
  const stijl = await page.evaluate(() => {
    const d = document.querySelector('.render-helpers-dialog');
    const h = d.querySelector('.modal-header');
    return { radius: getComputedStyle(d).borderRadius, cursor: getComputedStyle(h).cursor };
  });
  assert.equal(stijl.radius, '0px');
  assert.notEqual(stijl.cursor, 'move');

  const map = process.env.OPDS_UI_SCREENSHOT_DIR;
  if (map) {
    await mkdir(map, { recursive: true });
    await page.screenshot({ path: path.join(map, 'render-helpers-notice.png') });
  }

  await page.click('#render-helpers-close');
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.render-helpers-dialog').count(), 0, 'the close button closes it');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: the missing-files notice shows once, stays until closed, and is absent when nothing is missing');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
