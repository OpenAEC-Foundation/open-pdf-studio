// The scale in the status bar and the "scale region on page" of the ribbon
// are one setting (#1660): a scale chosen in the status bar is written to a
// region that scales the whole page, a detail region keeps its own scale, the
// measurements follow, it is one undo step, and a new region from the ribbon
// starts with the scale the page already has.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const cache = await mkdtemp(path.join(tmpdir(), 'opds-status-scale-'));
const server = await createServer({ cacheDir: cache, server: { host: '127.0.0.1', port: 3208, strictPort: true, hmr: false } });
await server.listen();
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1300, height: 800 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(server.resolvedUrls.local[0], { timeout: 120000 });
  await page.waitForSelector('#document-tabs', { timeout: 120000 });

  const pdf = await PDFDocument.create();
  pdf.addPage([842, 595]);
  await page.evaluate(async bytes => {
    const { default: i18n } = await import('/js/i18n/config.js'); await i18n.changeLanguage('en');
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const tab = createTab('/status-scale.pdf');
    await loadPDF('/status-scale.pdf', tab.index, new Uint8Array(bytes));
    await getActiveDocument()._annotationCompletion;
  }, Array.from(await pdf.save()));
  await page.waitForSelector('#status-scale-select', { timeout: 30000 });

  // A region over the whole page at 1:100, a detail region at 1:5 away from
  // the corners and the middle, and a dimension of 100 pt outside the detail.
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createFullPageScaleRegion, createScaleRegion, invalidateScaleRegionCache } = await import('/js/annotations/scale-region.js');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { recalculateAllMeasurements } = await import('/js/annotations/measurement.js');
    const doc = getActiveDocument();
    const heel = createFullPageScaleRegion();
    heel.label = 'heel';
    const detail = createScaleRegion({ page: 1, x: 150, y: 120, width: 80, height: 60, scaleString: '1:5', units: 'mm', label: 'detail' });
    doc.annotations.push(detail);
    doc.annotations.push(createAnnotation({ type: 'measureDistance', page: 1, startX: 500, startY: 400, endX: 600, endY: 400 }));
    invalidateScaleRegionCache();
    recalculateAllMeasurements();
    doc.undoStack = []; doc.redoStack = [];
  });
  const stand = () => page.evaluate(async () => {
    const doc = (await import('/js/core/state.ts')).getActiveDocument();
    const van = (label) => doc.annotations.find(a => a.type === 'scaleRegion' && a.label === label);
    return {
      heel: van('heel')?.scaleString, detail: van('detail')?.scaleString,
      pagina: doc.pageScales?.[1]?.scaleRatio || null,
      maat: Math.round(doc.annotations.find(a => a.type === 'measureDistance').measureValue),
      undo: doc.undoStack.length,
      veld: document.querySelector('#status-scale-select').selectedOptions[0]?.textContent || '',
    };
  });
  const voor = await stand();
  assert.equal(voor.heel, '1:100');
  // 100 pt at 1:100 is 3528 mm.
  assert.equal(voor.maat, 3528);
  assert.match(voor.veld, /1:100/, 'the field shows the scale of the region');

  await page.selectOption('#status-scale-select', '1:50');
  await page.waitForFunction(async () => (await import('/js/core/state.ts')).getActiveDocument().pageScales?.[1]?.scaleRatio === '1:50');
  const na = await stand();
  assert.equal(na.heel, '1:50', 'the region over the whole page takes the chosen scale');
  assert.equal(na.detail, '1:5', 'a detail region keeps its own scale');
  assert.equal(na.pagina, '1:50', 'the page scale is set as well');
  assert.equal(na.maat, 1764, 'the dimension is measured with the chosen scale');
  assert.equal(na.undo, 1, 'one undo step');
  assert.match(na.veld, /1:50/, 'the field shows the chosen scale');

  await page.evaluate(async () => (await import('/js/core/undo-manager.js')).undo());
  const terug = await stand();
  assert.deepEqual({ heel: terug.heel, pagina: terug.pagina, maat: terug.maat }, { heel: '1:100', pagina: null, maat: 3528 }, 'undo restores region, page scale and dimension');

  // The ribbon: a new region over the page starts with the page scale.
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { invalidateScaleRegionCache } = await import('/js/annotations/scale-region.js');
    const { zetPaginaSchalen } = await import('/js/pdf/pagina-schalen-app.js');
    const doc = getActiveDocument();
    doc.annotations = doc.annotations.filter(a => a.type !== 'scaleRegion');
    invalidateScaleRegionCache();
    zetPaginaSchalen(doc, [1], '1:20', 'mm');
  });
  const knop = page.locator('#btn-create-scale-region-full-page');
  if (await knop.count() === 0) {
    await page.locator('.ribbon-tab', { hasText: /^Drawing$/ }).first().click();
  }
  await knop.first().click({ timeout: 15000 });
  await page.waitForFunction(async () => (await import('/js/core/state.ts')).getActiveDocument().annotations.some(a => a.type === 'scaleRegion'));
  const nieuw = await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument().annotations.find(a => a.type === 'scaleRegion').scaleString);
  assert.equal(nieuw, '1:20', 'a new region over the page starts with the page scale');

  assert.deepEqual(errors, []);
  console.log('PASS: the status bar scale and the scale region on the page are one setting');
} catch (e) { console.error(e); process.exitCode = 1; } finally {
  await browser.close(); await Promise.race([server.close(), new Promise(r => setTimeout(r, 2000))]); await rm(cache, { recursive: true, force: true });
}
process.exit(process.exitCode || 0);
