// Pages round in the real app:
//  - an extracted page is named after its page label, else as before (#1470);
//  - Apply to Pages puts a stamp on the other pages, in one undo step, keeps the
//    annotations that were still unloaded on the target page, and survives save and
//    reload (#1471).
//   node scripts/test-paginas-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-paginas-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18503, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });

  // Five pages: 1-4 landscape A4, page 5 small.
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 4; i++) pdf.addPage([842, 595]);
  pdf.addPage([300, 200]);
  const bytes = Array.from(await pdf.save());
  await page.evaluate(async (bytes) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { index } = createTab('/plan.pdf');
    await loadPDF('/plan.pdf', index, new Uint8Array(bytes));
  }, bytes);
  await page.waitForTimeout(800);

  // ── Part 1: extract names (#1470) ──
  const namen = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { extractPages } = await import('/js/pdf/page-manager.js');
    const doc = getActiveDocument();
    doc.pageLabels = ['S101 - Ground floor', 'S102: Roof/Plans?', '3', 'S104', 'S104'];
    const uit = {};
    uit.eigen = (await extractPages([1], false))?.path;
    uit.vreemdeTekens = (await extractPages([2], false))?.path;
    uit.gewoonNummer = (await extractPages([3], false))?.path;
    uit.bereik = (await extractPages([1, 2], false))?.path;
    doc.pageLabels = null;
    uit.zonderLabels = (await extractPages([1], false))?.path;
    return uit;
  });
  assert.equal(namen.eigen, 'S101 - Ground floor.pdf', 'a page with its own label is named after it');
  assert.equal(namen.vreemdeTekens, 'S102_ Roof_Plans_.pdf', 'characters not allowed in file names are replaced');
  assert.equal(namen.gewoonNummer, 'plan_extracted.pdf', 'a label that is just the number keeps the old name');
  assert.equal(namen.bereik, 'S101 - Ground floor - S102_ Roof_Plans_.pdf', 'several pages: first and last label');
  assert.equal(namen.zonderLabels, 'plan_extracted.pdf', 'no labels: as before');

  // ── Part 2: Apply to Pages (#1471) ──
  // A box on page 3 that exists only in the file after the reload below.
  const bytes1 = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { bouwMomentopname } = await import('/js/pdf/saver.js');
    const doc = getActiveDocument();
    doc.annotations.push(createAnnotation({ id: 'bestaand-p3', type: 'box', page: 3, x: 50, y: 60, width: 120, height: 40, strokeColor: '#0000ff', color: '#0000ff', lineWidth: 2 }));
    return Array.from(await bouwMomentopname(doc));
  });
  await page.evaluate(async (b) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { index } = createTab('/plan2.pdf');
    await loadPDF('/plan2.pdf', index, new Uint8Array(b));
  }, bytes1);

  // The stamp on page 1, selected; apply through the dialog.
  const voor = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { openDialog } = await import('/js/solid/stores/dialogStore.js');
    const doc = getActiveDocument();
    const stempel = createAnnotation({ id: 'stempel-1', type: 'stamp', page: 1, x: 640, y: 20, width: 150, height: 60, stampName: 'Approved', stampText: 'APPROVED', stampColor: '#16a34a', color: '#16a34a', strokeColor: '#16a34a', opacity: 0.85 });
    doc.annotations.push(stempel);
    doc.selectedAnnotation = stempel; doc.selectedAnnotations = [stempel];
    const klaar3 = !!doc._annotationPagesReady?.has(3);
    openDialog('apply-to-pages', { totalPages: doc.pdfDoc.numPages, currentPage: 1, ids: ['stempel-1'] });
    return { klaar3, aantal: doc.annotations.length, undo: doc.undoStack.length };
  });
  console.log(`page 3 annotations loaded before applying: ${voor.klaar3}`);
  await page.waitForSelector('#apply-to-pages-ok', { timeout: 20000 });
  await page.click('#apply-to-pages-range-mode');
  await page.waitForTimeout(150);
  await page.fill('#apply-to-pages-range', '1-4');
  await page.waitForTimeout(150);
  await page.click('#apply-to-pages-ok');
  await page.waitForTimeout(1500);

  const na = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const doc = getActiveDocument();
    const stempels = doc.annotations.filter((a) => a.type === 'stamp').map((a) => ({ id: a.id, page: a.page, x: a.x, y: a.y, w: a.width, h: a.height, name: a.stampName }));
    return {
      stempels,
      bestaand: doc.annotations.filter((a) => a.page === 3 && a.type !== 'stamp').length,
      klaar3: !!doc._annotationPagesReady?.has(3),
      undo: doc.undoStack.length,
    };
  });
  assert.deepEqual(na.stempels.map((s) => s.page).sort(), [1, 2, 3, 4], 'the stamp is on pages 1 to 4, the current page not doubled');
  for (const s of na.stempels) assert.deepEqual([s.x, s.y, s.w, s.h, s.name], [640, 20, 150, 60, 'Approved'], `page ${s.page}: same place and size`);
  assert.equal(new Set(na.stempels.map((s) => s.id)).size, 4, 'every copy has its own id');
  assert.equal(na.bestaand, 1, 'the annotation that was on page 3 is still there, once');
  assert.ok(na.klaar3, 'page 3 is marked as loaded');
  assert.equal(na.undo, voor.undo + 1, 'one undo step for all copies');

  // One undo removes all copies, redo brings them back.
  const undoRedo = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { undo, redo } = await import('/js/core/undo-manager.js');
    const tel = () => getActiveDocument().annotations.filter((a) => a.type === 'stamp').length;
    await undo();
    const naUndo = { stempels: tel(), bestaand: getActiveDocument().annotations.filter((a) => a.page === 3 && a.type !== 'stamp').length };
    await redo();
    return { naUndo, naRedo: tel() };
  });
  assert.deepEqual(undoRedo.naUndo, { stempels: 1, bestaand: 1 }, 'one undo removes all copies and keeps the rest');
  assert.equal(undoRedo.naRedo, 4, 'redo restores the copies');

  // The small page: the stamp is shifted inside. And skipping different sizes.
  const klein = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { pasToeOpPaginas } = await import('/js/annotations/toepassen-op-paginas-app.js');
    const doc = getActiveDocument();
    const bron = doc.annotations.find((a) => a.id === 'stempel-1');
    doc.selectedAnnotation = bron; doc.selectedAnnotations = [bron];
    const overslaan = await pasToeOpPaginas({ alles: true, alleenZelfdeFormaat: true, ids: ['stempel-1'] });
    const { undo } = await import('/js/core/undo-manager.js');
    await undo(); // the second set of copies on pages 2-4 is not wanted
    const vijf = await pasToeOpPaginas({ alles: false, paginas: [5], ids: ['stempel-1'] });
    const k = doc.annotations.find((a) => a.type === 'stamp' && a.page === 5);
    return { overslaan: { ok: overslaan.ok, overgeslagen: overslaan.overgeslagen }, vijf: vijf.ok, k: k && { x: k.x, y: k.y, w: k.width, h: k.height } };
  });
  assert.equal(klein.overslaan.ok, true, 'the pages of the same size get copies');
  assert.deepEqual(klein.overslaan.overgeslagen, [5], 'the page of a different size is reported as skipped');
  assert.ok(klein.vijf && klein.k, 'a copy is placed on the small page');
  assert.ok(klein.k.x >= 0 && klein.k.x + klein.k.w <= 300 && klein.k.y >= 0 && klein.k.y + klein.k.h <= 200, `the copy lies inside the small page (${JSON.stringify(klein.k)})`);

  // Save and reload.
  const opgeslagen = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { bouwMomentopname } = await import('/js/pdf/saver.js');
    return Array.from(await bouwMomentopname(getActiveDocument()));
  });
  const terug = await page.evaluate(async (b) => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF, laadAnnotatiesVoorPaginas } = await import('/js/pdf/loader.js');
    const { index } = createTab('/plan3.pdf');
    await loadPDF('/plan3.pdf', index, new Uint8Array(b));
    await new Promise((r) => setTimeout(r, 800));
    const doc = getActiveDocument();
    await laadAnnotatiesVoorPaginas(doc, [1, 2, 3, 4, 5]);
    return doc.annotations.map((a) => ({ id: a.id, type: a.type, page: a.page, x: Math.round(a.x), y: Math.round(a.y), name: a.stampName ?? null }));
  }, opgeslagen);
  const stempels = terug.filter((a) => a.type === 'stamp');
  assert.deepEqual(stempels.map((s) => s.page).sort(), [1, 2, 3, 4, 5], `the stamp is on pages 1-5 after reload (${JSON.stringify(terug)})`);
  for (const s of stempels.filter((x) => x.page <= 4)) assert.deepEqual([s.x, s.y], [640, 20], `page ${s.page}: same position after reload`);
  const bestaand = terug.filter((a) => a.page === 3 && a.type !== 'stamp');
  assert.equal(bestaand.length, 1, 'the annotation that was on page 3 survives save and reload');
  assert.equal(bestaand[0].type, 'box');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: extracted pages are named after their label; Apply to Pages copies a stamp to other pages in one undo step and survives save and reload');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
