// Print dialog, tiling a page across sheets (#1409): the mode has a name that
// says what it does, which pages are tiled is a choice next to it, the scale
// is a fixed percentage or "fit to N x M sheets", the preview says how many
// sheets of which paper a page prints on, and the sheet overview numbers the
// sheets.
//
// Runs in a headless browser. There is no native side: the printer list and
// the print commands are answered by a stub on the page, so nothing reaches a
// printer or the spooler. The printer reports no paper, so the tiles are laid
// out on A4 (the dialog says so).
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';
import { posterIndeling, posterOpties, posterSchaalVoorVellen } from '../js/pdf/print-poster.js';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-print-tiles-'));
const server = await createServer({
  root, cacheDir: cache, logLevel: 'error',
  server: { host: '127.0.0.1', port: 18378, strictPort: false, hmr: false },
});

const PT_PER_MM = 72 / 25.4;
const A1 = { breedtePt: 594 * PT_PER_MM, hoogtePt: 841 * PT_PER_MM };
const A4 = { breedtePt: 210 * PT_PER_MM, hoogtePt: 297 * PT_PER_MM };
const PRINTERS = [{ Name: 'Office printer', DriverName: 'Generic', Status: 'Ready', Default: true }];

// What the print job does with these choices: the same rule as the dialog.
const expected = (pagina, opties) => posterIndeling({ papier: null, orientatie: 'auto', pagina, opties: posterOpties(opties) });

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  await page.waitForTimeout(1000);

  const pdf = await PDFDocument.create();
  pdf.addPage([A1.breedtePt, A1.hoogtePt]).drawText('A1 drawing', { x: 100, y: 100, size: 60 });
  pdf.addPage([A4.breedtePt, A4.hoogtePt]).drawText('A4 page');
  await page.evaluate(async ({ bytes, printers }) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const tab = createTab('/tiles.pdf');
    await loadPDF('/tiles.pdf', tab.index, new Uint8Array(bytes));
    window.__TAURI__ = { core: { invoke: async (cmd) => {
      if (cmd === 'get_printers') return JSON.stringify(printers);
      return null;
    } } };
    const { state } = await import('/js/core/state.ts');
    state.preferences.printSettings = null;
    const { default: i18n, loadLocale } = await import('/js/i18n/config.js');
    await loadLocale('en');
    state.preferences.language = 'en';
    await i18n.changeLanguage('en');
  }, { bytes: Array.from(await pdf.save()), printers: PRINTERS });

  await page.evaluate(async () => (await import('/js/bridge.ts')).openDialog('print'));
  await page.waitForSelector('.print-dialog');
  await page.waitForFunction(() => document.querySelectorAll('#print-printer option').length > 0);

  // 1. The mode is called after what it does.
  const button = page.locator('.print-mode-btns button', { hasText: 'Tile across sheets' });
  assert.equal(await button.count(), 1, 'the mode button reads "Tile across sheets"');
  await button.click();
  await page.waitForSelector('.print-dialog .poster-overview');

  const note = () => page.locator('.print-preview-poster').innerText();
  const numbers = () => page.locator('.poster-overview .poster-grid-number').allTextContents();
  const settingsScroll = () => page.evaluate(() => {
    const s = document.querySelector('.print-dialog .print-settings');
    return s.scrollHeight > s.clientHeight + 0.5;
  });

  // 2. Page 1 (A1) at 100 % on A4: the preview names the sheet count, the
  // grid and the scale, and the overview numbers every sheet.
  const base = { schaal: 100, overlap: 10, snijtekens: true, labels: true, alleenGroot: true, randAfsnijden: true };
  const at100 = expected(A1, base);
  await page.waitForFunction(() => /prints on/.test(document.querySelector('.print-preview-poster')?.innerText || ''));
  let text = await note();
  assert.ok(text.includes(`Page 1 prints on ${at100.vellen.length} sheets of A4: ${at100.kolommen} across × ${at100.rijen} down, at 100 %.`), text);
  assert.ok(text.includes('Whole print:'), `the total is named: ${text}`);
  assert.deepEqual(await numbers(), at100.vellen.map((v) => String(v.nummer)), 'the overview numbers the sheets');
  assert.equal(await settingsScroll(), false, 'percentage: the settings do not scroll');

  // 3. Fit to 2 x 2 sheets: the scale follows from the grid, with the same
  // rule as the print job.
  await page.selectOption('#print-tile-fit', 'sheets');
  await page.fill('#print-tile-cols', '2');
  await page.locator('#print-tile-cols').press('Tab');
  await page.fill('#print-tile-rows', '2');
  await page.locator('#print-tile-rows').press('Tab');
  const fit = posterSchaalVoorVellen({ papier: null, paginas: [A1, A4], kolommen: 2, rijen: 2, opties: base });
  const fitted = expected(A1, { ...base, schaal: fit, raster: { kolommen: 2, rijen: 2 } });
  assert.ok(fitted.kolommen <= 2 && fitted.rijen <= 2, 'the fitted grid stays within 2 x 2');
  await page.waitForFunction((s) => document.querySelector('.print-tile-fit-scale')?.innerText.includes(`${s} %`), fit);
  await page.waitForFunction((s) => (document.querySelector('.print-preview-poster')?.innerText || '').includes(`at ${s} %`), fit);
  text = await note();
  assert.ok(text.includes(`Page 1 prints on ${fitted.vellen.length} sheets of A4: ${fitted.kolommen} across × ${fitted.rijen} down, at ${fit} %.`), text);
  assert.equal((await numbers()).length, fitted.vellen.length, 'the overview shows the fitted sheets');
  assert.equal(await settingsScroll(), false, 'fit to sheets: the settings do not scroll');
  // OPDS_UI_SCREENSHOT_DIR: a folder that gets a picture of the fitted dialog.
  if (process.env.OPDS_UI_SCREENSHOT_DIR) {
    await page.locator('.print-dialog').screenshot({ path: path.join(process.env.OPDS_UI_SCREENSHOT_DIR, 'tiles-fit-2x2.png') });
  }

  // 4. "All pages": the A4 page is tiled too instead of printed on one sheet.
  await page.selectOption('#print-tile-fit', 'scale');
  await page.locator('.print-preview-nav-btn').last().click();
  await page.waitForFunction(() => /Page 2/.test(document.querySelector('.print-preview-poster')?.innerText || ''));
  text = await note();
  assert.ok(text.includes('Page 2 fits on one sheet of A4 at 100 % and is not tiled.'), text);
  await page.selectOption('#print-tile-pages', 'all');
  const a4All = expected(A4, { ...base, alleenGroot: false });
  assert.ok(a4All.vellen.length > 1, 'an A4 page on A4 with a margin strip needs more than one sheet');
  await page.locator('.print-preview-nav-btn').last().click();
  await page.waitForFunction(() => /Page 2 prints on/.test(document.querySelector('.print-preview-poster')?.innerText || ''));
  text = await note();
  assert.ok(text.includes(`Page 2 prints on ${a4All.vellen.length} sheets of A4`), text);

  assert.deepEqual(errors, [], 'no page errors');
  console.log('PASS: tiling across sheets is named, counted, fitted to N x M sheets and numbered in the overview');
} finally {
  await browser?.close();
  await server.close();
}
