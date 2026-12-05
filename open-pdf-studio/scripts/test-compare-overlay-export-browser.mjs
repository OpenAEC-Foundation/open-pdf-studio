// Save the overlay of a comparison as a PDF, in the real app (#1362): two small
// PDFs are compared, the overlay is set up (colours, alignment, split line,
// markings) and saved through the toolbar button. The saved file is a
// download here; it is checked for its pages and their size, and rendered
// again to see the ink of both sides where the view shows it.
//   node scripts/test-compare-overlay-export-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, PDFName, PDFArray, decodePDFRawStream, rgb } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-overlay-export-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18491, strictPort: false, hmr: false } });

const PT_PER_MM = 72 / 25.4;
// Page 1 is 400 x 300 pt, page 2 is 500 x 350 pt. Positions below are in view
// coordinates (top-left origin): both files share a block, and each has a
// block of its own.
const SHARED = { x: 50, y: 60, w: 100, h: 40 };
const OLD_ONLY = { x: 50, y: 180, w: 60, h: 40 };
const NEW_ONLY = { x: 250, y: 180, w: 60, h: 40 };
async function bron(eigen) {
  const pdf = await PDFDocument.create();
  for (const [w, h] of [[400, 300], [500, 350]]) {
    const page = pdf.addPage([w, h]);
    for (const b of [SHARED, eigen]) page.drawRectangle({ x: b.x, y: h - b.y - b.h, width: b.w, height: b.h, color: rgb(0, 0, 0) });
  }
  return Array.from(await pdf.save());
}

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });

  await page.evaluate(async ({ oud, nieuw }) => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    for (const [naam, bytes] of [['/overlay-old.pdf', oud], ['/overlay-new.pdf', nieuw]]) {
      const tab = createTab(naam);
      await loadPDF(naam, tab.index, new Uint8Array(bytes));
      await getActiveDocument()._annotationCompletion;
    }
    const compare = await import('/js/compare/compare-store.js');
    compare.setCompareAutoAlign(false);
    compare.setCompareColourOverlay(false);
    compare.startCompare({ oldFilePath: '/overlay-old.pdf', newFilePath: '/overlay-new.pdf', mode: 'overlay', oldPageCount: 2, newPageCount: 2 });
    window.__ov = {
      compare,
      viewport: await import('/js/compare/compare-viewport.js'),
      sources: await import('/js/compare/compare-sources.js'),
    };
  }, { oud: await bron(OLD_ONLY), nieuw: await bron(NEW_ONLY) });
  await page.waitForSelector('.compare-view .compare-overlay-export');
  // The pairing and the first detection have finished.
  const klaar = () => page.waitForFunction(() => {
    const c = window.__ov.compare;
    return !c.compareDetecting() && !c.comparePairing() && !c.compareAlignPending();
  }, null, { timeout: 60000 });
  await page.waitForFunction(() => window.__ov.compare.comparePairs().length === 2, null, { timeout: 60000 });
  await page.waitForFunction(() => window.__ov.compare.compareChanges().length > 0, null, { timeout: 60000 });
  await klaar();

  // Save through the button and its menu: `welke` is 0 (the pair on screen) or 1 (all pairs).
  async function bewaar(welke) {
    await page.click('.compare-overlay-export');
    const item = page.locator('.compare-overlay-export-menu > div').nth(welke);
    const download = page.waitForEvent('download', { timeout: 120000 });
    await item.click();
    const d = await download;
    return { naam: d.suggestedFilename(), bytes: new Uint8Array(await readFile(await d.path())) };
  }
  // Render a page of a saved file with the pdf.js of the app (1 px per point) and read pixels.
  async function pixels(bytes, pageNo, punten) {
    return page.evaluate(async ({ bytes, pageNo, punten }) => {
      const { sources, viewport } = window.__ov;
      const key = sources.registerCompareSource({ kind: 'file', path: `/saved-${Math.random()}.pdf`, name: 'saved.pdf', bytes: new Uint8Array(bytes) });
      const doc = await viewport.getCompareDoc(key);
      const pg = await doc.getPage(pageNo);
      const vp = pg.getViewport({ scale: 1 });
      const c = document.createElement('canvas');
      c.width = Math.ceil(vp.width);
      c.height = Math.ceil(vp.height);
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      await pg.render({ canvasContext: ctx, viewport: vp }).promise;
      return punten.map(([x, y]) => Array.from(ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3)));
    }, { bytes: Array.from(bytes), pageNo, punten });
  }
  const lijkt = (kleur, [r, g, b], marge = 40) => Math.abs(kleur[0] - r) <= marge && Math.abs(kleur[1] - g) <= marge && Math.abs(kleur[2] - b) <= marge;
  const midden = (b, dx = 0) => [b.x + b.w / 2 + dx, b.y + b.h / 2];
  const inhoud = (pdfPage) => {
    const c = pdfPage.node.Contents();
    const stromen = c instanceof PDFArray ? c.asArray().map((r) => pdfPage.doc.context.lookup(r)) : [c];
    return stromen.map((s) => new TextDecoder().decode(decodePDFRawStream(s).decode())).join('\n').replace(/\s+/g, ' ');
  };
  const beelden = (doc) => doc.context.enumerateIndirectObjects().filter(([, o]) => o?.dict?.get?.(PDFName.of('Subtype'))?.toString() === '/Image').length;

  // 1. The plain overlay of the pair on screen: the new page with the markings of the view.
  const wijzigingen = await page.evaluate(() => window.__ov.compare.compareChanges().length);
  let uit = await bewaar(0);
  assert.equal(uit.naam, 'overlay-old - overlay-new-overlay.pdf', 'the name comes from both file names');
  let doc = await PDFDocument.load(uit.bytes);
  assert.equal(doc.getPageCount(), 1);
  assert.deepEqual(doc.getPage(0).getSize(), { width: 400, height: 300 });
  assert.equal(beelden(doc), 0, 'vectors, no page image');
  assert.equal((inhoud(doc.getPage(0)).match(/ re f/g) || []).length, 1 + wijzigingen, `white paper and a filled marking per change (${wijzigingen})`);
  let px = await pixels(uit.bytes, 1, [midden(NEW_ONLY), midden(OLD_ONLY), [380, 280]]);
  assert.ok(px[0][0] < 90 && px[0][1] < 120 && px[0][2] < 90, `plain: the ink of the new page is there (${px[0]})`);
  assert.ok(px[1][0] > 150 && px[1][1] > 150 && px[1][2] > 150, `plain: the old page is not drawn, only a marking lies there (${px[1]})`);
  assert.ok(lijkt(px[2], [255, 255, 255], 5), `plain: paper is white (${px[2]})`);

  // All pairs with markings: the export detects the pair that is not on screen itself.
  uit = await bewaar(1);
  doc = await PDFDocument.load(uit.bytes);
  assert.equal(doc.getPageCount(), 2, 'all pairs, with markings');
  assert.deepEqual(doc.getPage(1).getSize(), { width: 500, height: 350 });
  assert.equal((inhoud(doc.getPage(0)).match(/ re f/g) || []).length, 1 + wijzigingen, 'page 1: the markings on screen');
  assert.ok((inhoud(doc.getPage(1)).match(/ re f/g) || []).length >= 1 + 2, 'page 2: its own markings, one per block that differs');
  assert.deepEqual(await page.evaluate(() => { const c = window.__ov.compare; return [c.compareOldPage(), c.compareNewPage()]; }), [1, 1], 'the view stays on its pair');

  // 2. Coloured sides, the old page 10 mm to the right, markings off.
  await page.evaluate(() => {
    const c = window.__ov.compare;
    c.setCompareOldColour('#ff0000');
    c.setCompareNewColour('#0000ff');
    c.setCompareColourOverlay(true);
    c.setCompareShowBox(false);
    c.setCompareShowContour(false);
    c.setCompareOffset({ dx: 10 });
  });
  await page.waitForTimeout(600);
  await klaar();
  const dx = 10 * PT_PER_MM;
  const kleurPunten = [
    midden(NEW_ONLY),              // new only
    midden(OLD_ONLY, dx),          // old only, moved with the alignment
    [SHARED.x + dx + 30, 80],      // both: the shared block of old and new overlap here
    [SHARED.x + 10, 80],           // new only: left of the moved old block
    [SHARED.x + SHARED.w + dx - 8, 80], // old only: right of the new block
    [380, 280],                    // paper
    [400 + dx - 5, 150],           // paper of the old page beside the new one
  ];
  const kleurVerwacht = (punten, soort) => {
    assert.ok(lijkt(punten[0], [0, 0, 255]), `${soort}: new ink in the colour of new (${punten[0]})`);
    assert.ok(lijkt(punten[1], [255, 0, 0]), `${soort}: old ink in the colour of old, at its aligned place (${punten[1]})`);
    assert.ok(lijkt(punten[2], [0, 0, 0]), `${soort}: where both have ink the result is dark (${punten[2]})`);
    assert.ok(lijkt(punten[3], [0, 0, 255]), `${soort}: new beside old (${punten[3]})`);
    assert.ok(lijkt(punten[4], [255, 0, 0]), `${soort}: old beside new (${punten[4]})`);
    assert.ok(lijkt(punten[5], [255, 255, 255], 5) && lijkt(punten[6], [255, 255, 255], 5), `${soort}: paper is white (${punten[5]}, ${punten[6]})`);
  };
  uit = await bewaar(0);
  doc = await PDFDocument.load(uit.bytes);
  assert.equal(doc.getPageCount(), 1);
  let maat = doc.getPage(0).getSize();
  assert.ok(Math.abs(maat.width - (400 + dx)) < 0.01 && maat.height === 300, `the page is the union as shown (${JSON.stringify(maat)})`);
  assert.equal(beelden(doc), 0, 'vectors, no page image');
  assert.equal((inhoud(doc.getPage(0)).match(/ re f/g) || []).length, 1, 'markings are off: none in the file');
  kleurVerwacht(await pixels(uit.bytes, 1, kleurPunten), 'colours');

  // The view shows the same: the saved overlay is what is on screen.
  const scherm = await page.evaluate((punten) => {
    const nieuw = document.querySelector('.compare-body canvas');
    const oud = document.querySelectorAll('.compare-body canvas')[1];
    const k = nieuw.width / 400;
    const lees = (c, x, y) => (x < 0 || y < 0 || x >= c.width || y >= c.height ? [255, 255, 255]
      : Array.from(c.getContext('2d').getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3)));
    return punten.map(([x, y, dx]) => {
      const n = lees(nieuw, x * k, y * k);
      const o = lees(oud, (x - dx) * k, y * k);
      return n.map((v, i) => Math.round((v * o[i]) / 255));
    });
  }, kleurPunten.slice(0, 6).map(([x, y]) => [x, y, dx]));
  kleurVerwacht([...scherm, [255, 255, 255]], 'on screen');

  // 3. All compared pages: a page per pair, each with its own alignment and size.
  uit = await bewaar(1);
  doc = await PDFDocument.load(uit.bytes);
  assert.equal(doc.getPageCount(), 2, 'both pairs');
  maat = doc.getPage(0).getSize();
  assert.ok(Math.abs(maat.width - (400 + dx)) < 0.01 && maat.height === 300, 'pair 1 keeps its alignment');
  assert.deepEqual(doc.getPage(1).getSize(), { width: 500, height: 350 }, 'pair 2 has no alignment: the size of its pages');
  kleurVerwacht(await pixels(uit.bytes, 1, kleurPunten), 'all pages, page 1');
  px = await pixels(uit.bytes, 2, [midden(NEW_ONLY), midden(OLD_ONLY), midden(SHARED), [480, 330]]);
  assert.ok(lijkt(px[0], [0, 0, 255]) && lijkt(px[1], [255, 0, 0]) && lijkt(px[2], [0, 0, 0]) && lijkt(px[3], [255, 255, 255], 5),
    `all pages, page 2: new, old, both and paper (${JSON.stringify(px)})`);

  // 4. The same overlay as page images (the route for a source that cannot be placed as vectors).
  const download = page.waitForEvent('download', { timeout: 120000 });
  const res = await page.evaluate(async () => {
    const c = window.__ov.compare;
    const { saveOverlayPdf } = await import('/js/compare/overlay-export-run.js');
    return saveOverlayPdf({
      scope: 'current', images: true,
      oldPath: c.compareOldPath(), newPath: c.compareNewPath(),
      current: { old: c.compareOldPage(), new: c.compareNewPage() }, pairs: c.comparePairs(),
      mode: c.compareMode(), colours: c.compareColourOverlay(), oldColour: c.compareOldColour(), newColour: c.compareNewColour(),
      split: 0.5, showBox: c.compareShowBox(), showContour: c.compareShowContour(),
      visibleTypes: { added: true, removed: true, modified: true },
      currentAlignment: c.compareOffset(), currentChanges: c.compareChanges(),
    });
  });
  assert.deepEqual(res, { saved: true, images: true, pages: 1 });
  const beeld = new Uint8Array(await readFile(await (await download).path()));
  doc = await PDFDocument.load(beeld);
  assert.equal(doc.getPageCount(), 1);
  maat = doc.getPage(0).getSize();
  assert.ok(Math.abs(maat.width - (400 + dx)) < 0.01 && maat.height === 300, 'page images: the same page size');
  assert.equal(beelden(doc), 1, 'page images: one image');
  kleurVerwacht(await pixels(beeld, 1, kleurPunten), 'page images');

  // 5. Split line: the old page left of the line, the new page right of it.
  await page.evaluate(() => window.__ov.compare.setCompareMode('split'));
  await page.waitForTimeout(600);
  await klaar();
  uit = await bewaar(0);
  doc = await PDFDocument.load(uit.bytes);
  assert.deepEqual(doc.getPage(0).getSize(), { width: 400, height: 300 }, 'split line: the new page');
  px = await pixels(uit.bytes, 1, [midden(NEW_ONLY), midden(OLD_ONLY, dx), midden(OLD_ONLY, -20), [150, 280]]);
  assert.ok(lijkt(px[0], [0, 0, 0]), `split line: the new page right of the line (${px[0]})`);
  assert.ok(lijkt(px[1], [0, 0, 0]), `split line: the old page left of the line, aligned (${px[1]})`);
  assert.ok(lijkt(px[2], [255, 255, 255], 5) && lijkt(px[3], [255, 255, 255], 5), `split line: paper (${px[2]}, ${px[3]})`);

  // 6. Side by side has no overlay: the button is off.
  await page.evaluate(() => window.__ov.compare.setCompareMode('side'));
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.compare-overlay-export').isDisabled(), true, 'side by side: nothing to save');
  await page.evaluate(() => window.__ov.compare.setCompareMode('overlay'));
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.compare-overlay-export').isDisabled(), false);

  assert.deepEqual(errors, [], 'no uncaught browser errors');
  console.log('PASS: the overlay is saved as vectors for the pair on screen and for all pairs, with colours, alignment, split line and markings as in the view; page images give the same picture');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
