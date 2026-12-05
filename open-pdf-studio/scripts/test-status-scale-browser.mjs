// The page scale in the status bar (#1325), in the real app:
//  - hidden without a document; "Not set" on a page without a scale;
//  - a preset from the status bar sets the page scale of the current page,
//    the thumbnail badge follows, one undo step (undo and redo);
//  - with several thumbnails selected and the current page among them, the
//    choice applies to the selection, as Enter in a thumbnail's scale editor;
//  - the list follows the unit system; an imperial preset measures in feet;
//  - the field follows the page; the last entry opens the calibration dialog;
//  - the scales are saved in the file.
//   node scripts/test-status-scale-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';
import { leesPaginaSchalen } from '../js/pdf/schaal-in-pdf.js';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-status-scale-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18463, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });

  const veld = page.locator('#status-scale-select');
  assert.equal(await veld.count(), 0, 'no scale field without a document');

  const pdf = await PDFDocument.create();
  for (let n = 1; n <= 4; n++) pdf.addPage([842, 595]).drawText(`Sheet ${n}`, { x: 40, y: 540, size: 24 });
  const bytes = Array.from(await pdf.save());
  await page.evaluate(async (bytes) => {
    const { state } = await import('/js/core/state.ts');
    state.preferences.scaleUnitSystem = 'metric';
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { index } = createTab('/schaal.pdf');
    await loadPDF('/schaal.pdf', index, new Uint8Array(bytes));
    await state.documents[index]._annotationCompletion;
    await (await import('/js/solid/stores/leftPanelStore.js')).herstelLeftPanel({ collapsed: false, tab: 'thumbnails', breedte: 220 });
  }, bytes);
  await veld.waitFor({ timeout: 30000 });
  await page.waitForSelector('#thumbnails-container .thumbnail-item[data-page="4"]', { timeout: 30000 });

  const naarPagina = async (n) => {
    await page.evaluate(async (n) => (await import('/js/pdf/renderer.js')).goToPage(n), n);
    await page.waitForFunction(async (n) => (await import('/js/core/state.ts')).getActiveDocument().currentPage === n, n);
  };
  const stand = () => page.evaluate(async () => {
    const d = (await import('/js/core/state.ts')).getActiveDocument();
    const sel = document.getElementById('status-scale-select');
    const badges = Object.fromEntries([...document.querySelectorAll('#thumbnails-container .thumbnail-item')]
      .map((el) => [el.dataset.page, el.querySelector('.thumbnail-scale')?.textContent ?? null]));
    return {
      scales: JSON.parse(JSON.stringify(d.pageScales || null)),
      undo: d.undoStack.length,
      modified: !!d.modified,
      value: sel?.value ?? null,
      shown: sel ? sel.options[sel.selectedIndex]?.textContent : null,
      options: sel ? [...sel.options].map((o) => ({ value: o.value, text: o.textContent, disabled: o.disabled })) : [],
      badges,
    };
  });
  const kies = async (waarde) => {
    await veld.selectOption(waarde);
    await page.waitForTimeout(250);
  };

  // ── A page without a scale: "Not set", the metric presets, no imperial ones ──
  await naarPagina(2);
  let s = await stand();
  assert.equal(s.scales, null);
  assert.equal(s.value, '');
  // The texts in the language the app runs in.
  const tekst = await page.evaluate(async () => {
    const i18next = (await import('/js/i18n/config.js')).default;
    return { notSet: i18next.t('statusbar:pageScale.notSet'), selectie: i18next.t('statusbar:pageScale.selectionHint', { count: 2 }) };
  });
  assert.equal(s.shown, tekst.notSet);
  const waarden = s.options.map((o) => o.value);
  for (const r of ['1:1', '1:20', '1:50', '1:100', '1:1000']) assert.ok(waarden.includes(r), `preset ${r} in the list`);
  assert.ok(!waarden.includes('1:48'), 'no imperial presets with the metric unit system');
  assert.ok(waarden.includes('__calibrate'), 'an entry for the calibration dialog');
  assert.equal(s.options.find((o) => o.value === '__clear').disabled, true, 'nothing to clear yet');

  // ── A preset from the status bar: the page scale of page 2, the thumbnail follows ──
  const undoVoor = s.undo;
  await kies('1:50');
  s = await stand();
  assert.deepEqual(s.scales, { 2: { scaleRatio: '1:50', unit: 'mm', method: 'manual' } });
  assert.equal(s.undo, undoVoor + 1, 'one undo step');
  assert.equal(s.modified, true);
  assert.equal(s.value, '1:50');
  assert.equal(s.badges['2'], '1:50', 'the thumbnail shows the new scale');
  assert.equal(await page.locator('#thumbnails-container .thumbnail-item[data-page="2"] .thumbnail-scale.own').count(), 1);

  // Undo and redo.
  await page.evaluate(async () => (await import('/js/core/undo-manager.js')).undo());
  await page.waitForTimeout(250);
  s = await stand();
  assert.equal(s.scales, null);
  assert.equal(s.value, '');
  assert.notEqual(s.badges['2'], '1:50');
  await page.evaluate(async () => (await import('/js/core/undo-manager.js')).redo());
  await page.waitForTimeout(250);
  s = await stand();
  assert.equal(s.scales?.[2]?.scaleRatio, '1:50');
  assert.equal(s.value, '1:50');

  // ── Several thumbnails selected, the current page among them: the selection ──
  await page.evaluate(async () => {
    const t = await import('/js/solid/stores/panels/thumbnailStore.js');
    t.selectPage(3);
    t.togglePageSelection(4);
  });
  await naarPagina(3);
  s = await stand();
  assert.ok(s.options.some((o) => o.disabled && o.text === tekst.selectie), 'the list says the choice applies to the selection');
  await kies('1:100');
  s = await stand();
  assert.equal(s.scales[3].scaleRatio, '1:100');
  assert.equal(s.scales[4].scaleRatio, '1:100');
  assert.equal(s.scales[2].scaleRatio, '1:50', 'a page outside the selection keeps its scale');
  assert.equal(s.badges['3'], '1:100');
  assert.equal(s.badges['4'], '1:100');
  // The current page outside the selection: only that page.
  await naarPagina(1);
  await page.evaluate(async () => (await import('/js/solid/stores/panels/thumbnailStore.js')).clearPageSelection());

  // ── Imperial: the inch presets, measured in feet ──
  await page.evaluate(async () => { (await import('/js/core/state.ts')).state.preferences.scaleUnitSystem = 'imperial'; });
  await page.waitForTimeout(250);
  s = await stand();
  const kwart = s.options.find((o) => o.value === '1:48');
  assert.ok(kwart, 'imperial presets with the imperial unit system');
  assert.equal(kwart.text, `1/4" = 1'-0" (1:48)`);
  assert.ok(!s.options.some((o) => o.value === '1:100'), 'no metric presets with the imperial unit system');
  await kies('1:48');
  s = await stand();
  assert.deepEqual(s.scales[1], { scaleRatio: '1:48', unit: 'ft', method: 'manual' });
  assert.equal(s.badges['1'], '1:48');

  // ── The field follows the page ──
  await naarPagina(2);
  s = await stand();
  assert.equal(s.value, '1:50', 'page 2 shows its own scale, also from the other unit system');
  await naarPagina(4);
  assert.equal((await stand()).value, '1:100');

  // ── The last entry opens the calibration dialog; the field keeps the page scale ──
  await kies('__calibrate');
  await page.waitForSelector('.calibration-dialog', { timeout: 10000 });
  s = await stand();
  assert.equal(s.value, '1:100');
  assert.equal(s.scales[4].scaleRatio, '1:100', 'opening the dialog changes nothing');
  await page.evaluate(async () => (await import('/js/solid/stores/dialogStore.js')).closeDialog('calibration'));

  // ── Clear from the status bar ──
  await kies('__clear');
  s = await stand();
  assert.equal(s.scales[4], undefined);
  assert.equal(s.value, '');
  await page.evaluate(async () => (await import('/js/core/undo-manager.js')).undo());
  await page.waitForTimeout(250);

  // ── Saved in the file ──
  const opgeslagen = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { savePDF } = await import('/js/pdf/saver.js');
    const { getCachedPdfBytes } = await import('/js/pdf/loader.js');
    const ok = await savePDF('/schaal-opgeslagen.pdf', { zonderHandtekeningVraag: true }, getActiveDocument());
    const b = getCachedPdfBytes('/schaal-opgeslagen.pdf');
    return { ok, bytes: b ? Array.from(b) : [] };
  });
  assert.equal(opgeslagen.ok, true, 'saved');
  const terug = leesPaginaSchalen(await PDFDocument.load(new Uint8Array(opgeslagen.bytes)));
  assert.deepEqual(Object.fromEntries(Object.entries(terug).map(([p, v]) => [p, [v.scaleRatio, v.unit]])), {
    1: ['1:48', 'ft'], 2: ['1:50', 'mm'], 3: ['1:100', 'mm'], 4: ['1:100', 'mm'],
  });

  if (process.env.OPDS_STATUS_SCALE_SCREENSHOT) await page.screenshot({ path: process.env.OPDS_STATUS_SCALE_SCREENSHOT });

  // ── Closed: the field goes ──
  await page.evaluate(async () => {
    const { state } = await import('/js/core/state.ts');
    const { closeTab } = await import('/js/ui/chrome/tabs.js');
    await closeTab(state.activeDocumentIndex, true);
  });
  await page.waitForFunction(() => !document.getElementById('status-scale-select'), null, { timeout: 10000 });

  assert.deepEqual(errors, [], 'no uncaught browser errors');
  console.log('PASS: status bar page scale: hidden without a document, Not set, presets per unit system, sets the current page (or the selection) with one undo step, thumbnail badges follow, imperial in feet, follows the page, opens the calibration dialog, clears, saved in the file');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
