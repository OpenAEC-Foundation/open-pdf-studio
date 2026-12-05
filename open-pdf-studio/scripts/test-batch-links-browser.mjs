// #1324: Batch links in the real app. A three-page drawing set with the sheet
// number in the corner of every sheet, a sheet index on page 1 and references
// on the other sheets (page 2 with /UserUnit 2, page 3 with /Rotate 90).
// Through the ribbon and the dialog: detect the sheet numbers from a dragged
// area, preview, create, undo/redo as one step, the saved /Rect around the
// words, a search area, and a second run that replaces the first.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { PDFDocument, PDFName, PDFArray, PDFDict, PDFNumber, StandardFonts, degrees } from 'pdf-lib';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const temp = await mkdtemp(path.join(tmpdir(), 'opds-batch-links-'));

// The words and where they stand (PDF space of their page), for the checks.
const pdf = await PDFDocument.create();
const font = await pdf.embedFont(StandardFonts.Helvetica);
const pages = [1, 2, 3].map(() => pdf.addPage([600, 400]));
const woorden = [];
function schrijf(pageIndex, text, x, y, size = 10) {
  pages[pageIndex].drawText(text, { x, y, size, font });
  return { page: pageIndex + 1, x, y, width: font.widthOfTextAtSize(text, size), size };
}
['A-100', 'A-101', 'A-102'].forEach((nr, i) => {
  schrijf(i, 'SHEET', 480, 58, 6);
  woorden.push({ ...schrijf(i, nr, 480, 30, 18), term: nr, own: true });
});
pages[0].drawText('SHEET INDEX', { x: 60, y: 330, size: 12, font });
woorden.push({ ...schrijf(0, 'A-100', 60, 310), term: 'A-100' });
schrijf(0, 'COVER', 110, 310);
woorden.push({ ...schrijf(0, 'A-101', 60, 295), term: 'A-101' });
schrijf(0, 'GROUND FLOOR', 110, 295);
woorden.push({ ...schrijf(0, 'A-102', 60, 280), term: 'A-102' });
schrijf(0, 'SECTIONS', 110, 280);
schrijf(1, 'SEE DETAIL ON', 60, 200);
woorden.push({ ...schrijf(1, 'A-102', 60 + font.widthOfTextAtSize('SEE DETAIL ON ', 10), 200), term: 'A-102' });
schrijf(1, 'A-1010 is not a sheet', 60, 180);
schrijf(2, 'BACK TO', 60, 200);
woorden.push({ ...schrijf(2, 'A-101', 60 + font.widthOfTextAtSize('BACK TO ', 10), 200), term: 'A-101' });
woorden.push({ ...schrijf(2, 'a-100', 60, 150), term: 'A-100' });
pages[1].node.set(PDFName.of('UserUnit'), pdf.context.obj(2));
pages[2].setRotation(degrees(90));
const bytes = [...await pdf.save()];

const server = await createServer({ root, cacheDir: path.join(temp, 'vite'), logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;

// Drag an area on page 1 (PDF space corners) in the single page view.
async function sleep(page, [x1, y1, x2, y2]) {
  // The pick mode loads on first use: drag only once it listens.
  await page.locator('.page-label-pick-bar').waitFor();
  await page.waitForFunction(() => window.bl.core.state.currentTool === 'pageLabelPick');
  const punten = await page.evaluate(async ([x1, y1, x2, y2]) => {
    const doc = window.bl.core.getActiveDocument();
    const p = await doc.pdfDoc.getPage(1);
    const vp = p.getViewport({ scale: doc.scale, rotation: p.rotate });
    const canvas = document.querySelector('#annotation-canvas') || document.querySelector('#pdf-canvas');
    const r = canvas.getBoundingClientRect();
    const a = vp.convertToViewportPoint(x1, y1), b = vp.convertToViewportPoint(x2, y2);
    return [r.left + a[0], r.top + a[1], r.left + b[0], r.top + b[1]];
  }, [x1, y1, x2, y2]);
  await page.mouse.move(punten[0], punten[1]);
  await page.mouse.down();
  await page.mouse.move((punten[0] + punten[2]) / 2, (punten[1] + punten[3]) / 2, { steps: 4 });
  await page.mouse.move(punten[2], punten[3], { steps: 4 });
  await page.mouse.up();
}

const links = (page) => page.evaluate(() => window.bl.core.getActiveDocument().annotations
  .filter((a) => a.type === 'link').map((a) => ({ page: a.page, target: a.linkTarget?.page, term: a.subject, run: a.batchLink || null })));

try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('opds:pdfEditorPreferences', JSON.stringify({ language: 'en', defaultViewMode: 'single' })));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  await page.evaluate(async (data) => {
    const core = await import('/js/core/state.ts');
    core.state.preferences.defaultViewMode = 'single';
    const { index } = (await import('/js/ui/chrome/tabs.js')).createTab('/set.pdf');
    await (await import('/js/pdf/loader.js')).loadPDF('/set.pdf', index, new Uint8Array(data));
    await core.getActiveDocument()._annotationCompletion;
    window.bl = { core, undo: await import('/js/core/undo-manager.js') };
    (await import('/js/solid/stores/ribbonStore.js')).setActiveTab('comment');
  }, bytes);

  // The ribbon: Link has a menu with Batch links.
  await page.locator('#tool-link-split .ribbon-split-btn-arrow').click();
  await page.locator('#link-menu-batch').click();
  const dialoog = page.locator('.batch-links-dialog');
  await dialoog.waitFor();

  // Detect the sheet numbers: drag around the number in the corner of page 1.
  await page.locator('#batch-links-detect').click();
  await dialoog.waitFor({ state: 'detached' });
  await page.locator('.page-label-pick-bar').waitFor();
  await sleep(page, [470, 22, 595, 70]);
  await page.locator('#batch-links-message').waitFor({ timeout: 60000 });
  const rijen = await page.locator('.batch-links-table tbody tr').evaluateAll((trs) => trs.map((tr) =>
    [...tr.querySelectorAll('input')].map((i) => i.value)));
  assert.deepEqual(rijen, [['A-100', '1'], ['A-101', '2'], ['A-102', '3']], 'one sheet number per page');

  // Preview, then create.
  await page.locator('#batch-links-preview').click();
  await page.locator('#batch-links-summary').waitFor();
  assert.match(await page.locator('#batch-links-summary').innerText(), /Links: 5 on 3 page\(s\), for 3 term\(s\)\. Skipped on their own page: 4\./);
  const stapelVoor = await page.evaluate(() => window.bl.core.getActiveDocument().undoStack.length);
  await page.locator('#batch-links-create').click();
  await page.locator('#batch-links-message').filter({ hasText: 'Links created: 5' }).waitFor();
  const eerste = await links(page);
  assert.equal(eerste.length, 5);
  assert.deepEqual(eerste.map((l) => `${l.page}>${l.target}:${l.term}`).sort(),
    ['1>2:A-101', '1>3:A-102', '2>3:A-102', '3>1:A-100', '3>2:A-101']);
  assert.equal(new Set(eerste.map((l) => l.run)).size, 1);
  assert.ok(eerste[0].run);
  assert.equal(await page.evaluate(() => window.bl.core.getActiveDocument().undoStack.length), stapelVoor + 1, 'one undo step');

  // Undo takes all five away, redo brings them back.
  await page.evaluate(() => window.bl.undo.undo());
  assert.equal((await links(page)).length, 0);
  await page.evaluate(() => window.bl.undo.redo());
  assert.equal((await links(page)).length, 5);

  // Saved: every /Rect lies around its word, also with /UserUnit 2 and /Rotate 90.
  const opgeslagen = await page.evaluate(async () => [...await (await import('/js/pdf/saver.js')).bouwMomentopname(window.bl.core.getActiveDocument())]);
  const terug = await PDFDocument.load(new Uint8Array(opgeslagen));
  const rects = [];
  terug.getPages().forEach((p, i) => {
    const annots = p.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    for (const ref of annots ? annots.asArray() : []) {
      const d = terug.context.lookup(ref);
      if (!(d instanceof PDFDict) || !d.get(PDFName.of('OPS_BatchLink'))) continue;
      rects.push({ page: i + 1, rect: d.lookup(PDFName.of('Rect'), PDFArray).asArray().map((n) => n instanceof PDFNumber ? n.asNumber() : NaN) });
    }
  });
  assert.equal(rects.length, 5);
  for (const w of woorden.filter((w) => !w.own && !(w.page === 1 && w.term === 'A-100'))) {
    const r = rects.find((x) => x.page === w.page && x.rect[0] <= w.x + 0.5 && x.rect[2] >= w.x + w.width - 1
      && x.rect[1] <= w.y + 0.5 && x.rect[3] >= w.y + w.size * 0.6);
    assert.ok(r, `a link around ${w.term} on page ${w.page}: ${JSON.stringify(rects.filter((x) => x.page === w.page))}`);
    assert.ok(r.rect[2] - r.rect[0] < w.width + 6 && r.rect[3] - r.rect[1] < w.size * 1.5, `tight box for ${w.term} on page ${w.page}`);
  }

  // A search area around the sheet index of page 1: only the index links; the
  // earlier run goes.
  await page.locator('#batch-links-add-area').click();
  await dialoog.waitFor({ state: 'detached' });
  await sleep(page, [50, 270, 250, 320]);
  await dialoog.waitFor();
  await page.locator('#batch-links-preview').click();
  await page.locator('#batch-links-summary').waitFor();
  const samenvatting = await page.locator('#batch-links-summary').innerText();
  assert.match(samenvatting, /Links: 2 on 1 page\(s\)/);
  assert.match(samenvatting, /Links of earlier runs to remove: 5\./);
  await page.locator('#batch-links-create').click();
  await page.locator('#batch-links-message').filter({ hasText: 'Links created: 2, removed: 5' }).waitFor();
  const tweede = await links(page);
  assert.deepEqual(tweede.map((l) => `${l.page}>${l.target}`).sort(), ['1>2', '1>3']);
  assert.notEqual(tweede[0].run, eerste[0].run);
  await page.evaluate(() => window.bl.undo.undo());
  assert.equal((await links(page)).length, 5, 'undo brings back the first run in one step');
  await page.evaluate(() => window.bl.undo.redo());

  // The run survives saving and opening again, so a later run finds it.
  await page.evaluate(async () => {
    const saved = await (await import('/js/pdf/saver.js')).bouwMomentopname(window.bl.core.getActiveDocument());
    const { index } = (await import('/js/ui/chrome/tabs.js')).createTab('/set-reopened.pdf');
    await (await import('/js/pdf/loader.js')).loadPDF('/set-reopened.pdf', index, saved.slice());
    await window.bl.core.getActiveDocument()._annotationCompletion;
  });
  const heropend = await links(page);
  assert.equal(heropend.length, 2);
  assert.ok(heropend.every((l) => l.run === tweede[0].run), JSON.stringify(heropend));

  await page.locator('.batch-links-dialog .pref-btn-secondary').last().click();
  await dialoog.waitFor({ state: 'detached' });
  assert.deepEqual(errors.filter((e) => !e.startsWith('WebSocket closed without opened')), []);
  console.log('PASS: ribbon menu, sheet numbers from a dragged area, preview, five links in one undo step, /Rect around the words with /UserUnit and /Rotate, search area, replacing an earlier run, run kept after save and reopen');
} finally {
  await browser?.close();
  await server.close();
  await rm(temp, { recursive: true, force: true });
}
