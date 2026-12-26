// The continuous view against the real renderer (#1644, #1645, #1649, #1653,
// #1656): saved markups are painted once they are loaded, an extension edit
// is repainted, the annotation canvas sits on whole pixels, the page box keeps
// the page the user went to, and a page gets its snap points.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, PDFName, StandardFonts, rgb } from 'pdf-lib';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const cache = await mkdtemp(path.join(tmpdir(), 'opds-continuous-'));
const server = await createServer({ cacheDir: cache, server: { host: '127.0.0.1', port: 3207, strictPort: true, hmr: false } });
await server.listen();
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 1 });
  const errors = [];
  // Every check runs, so one run shows all that is wrong.
  const fouten = [];
  const probeer = async (controle) => { try { await controle(); } catch (e) { fouten.push(e.message); } };
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(server.resolvedUrls.local[0], { timeout: 120000 });
  await page.waitForSelector('#document-tabs', { timeout: 120000 });

  // Twelve pages; page 1 has a drawing line, a red square markup and a highlight.
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 12; i++) {
    const p = pdf.addPage([612, 792]);
    p.drawText(`Page ${i} text under a highlight`, { x: 72, y: 700, size: 12, font });
    p.drawLine({ start: { x: 100, y: 300 }, end: { x: 400, y: 300 }, thickness: 1, color: rgb(0, 0, 0) });
    if (i === 1) {
      const square = pdf.context.obj({ Type: 'Annot', Subtype: 'Square', Rect: [200, 400, 300, 500],
        C: [1, 0, 0], IC: [1, 0, 0], Border: [0, 0, 2], F: 4 });
      const highlight = pdf.context.obj({ Type: 'Annot', Subtype: 'Highlight', Rect: [72, 696, 260, 714],
        QuadPoints: [72, 714, 260, 714, 72, 696, 260, 696], C: [1, 1, 0], F: 4 });
      p.node.set(PDFName.of('Annots'), pdf.context.obj([pdf.context.register(square), pdf.context.register(highlight)]));
    }
  }
  await page.evaluate(async bytes => {
    const { state, getActiveDocument } = await import('/js/core/state.ts');
    state.preferences.defaultViewMode = 'continuous';
    state.preferences.snapToPdfContent = true;
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const tab = createTab('/continuous-test.pdf');
    await loadPDF('/continuous-test.pdf', tab.index, new Uint8Array(bytes));
    await getActiveDocument()._annotationCompletion;
  }, Array.from(await pdf.save()));
  await page.waitForSelector('.page-wrapper[data-page="1"] .annotation-canvas', { timeout: 30000 });
  await page.waitForTimeout(600);

  // Red pixels of the square on the annotation canvas of page 1, counted in
  // a box round page point (x, y), top-left origin.
  const rood = (x, y) => page.evaluate(async ({ x, y }) => {
    const doc = (await import('/js/core/state.ts')).getActiveDocument();
    const canvas = document.querySelector('.page-wrapper[data-page="1"] .annotation-canvas');
    const dpr = parseFloat(canvas.dataset.backingScale) || 1;
    const cx = Math.round((x * doc.scale - (parseFloat(canvas.dataset.clipX) || 0)) * dpr);
    const cy = Math.round((y * doc.scale - (parseFloat(canvas.dataset.clipY) || 0)) * dpr);
    const d = canvas.getContext('2d').getImageData(Math.max(0, cx - 6), Math.max(0, cy - 6), 12, 12).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 180 && d[i + 1] < 90 && d[i + 2] < 90 && d[i + 3] > 100) n++;
    return n;
  }, { x, y });

  const stand = await page.evaluate(async () => {
    const doc = (await import('/js/core/state.ts')).getActiveDocument();
    const { docInfo } = await import('/js/solid/stores/propertiesStore.js');
    return { viewMode: doc.viewMode, types: doc.annotations.map(a => a.type).sort(), telling: docInfo.annotCount };
  });
  await probeer(async () => assert.equal(stand.viewMode, 'continuous'));
  await probeer(async () => assert.equal(stand.types.length, 2, 'both markups are loaded'));
  // #1653: painted without a zoom or a scroll, and the panel counts them.
  // The square spans page points x 200..300, y 292..392 from the top.
  await probeer(async () => assert.ok(await rood(250, 342) > 100, '#1653: the saved square is on the page right after loading'));
  await probeer(async () => assert.equal(stand.telling, '2', '#1653: the document info counts the loaded markups'));

  // #1649: an edit through the extension API is repainted in the continuous view.
  await page.evaluate(async () => {
    const doc = (await import('/js/core/state.ts')).getActiveDocument();
    const { createPluginApi } = await import('/js/plugins/plugin-api.js');
    const vierkant = doc.annotations.find(a => a.type !== 'textHighlight');
    const api = createPluginApi('test-continuous');
    api.applyAnnotationBatch([{ op: 'update', id: vierkant.id, changes: { x: vierkant.x + 200 } }]);
  });
  await probeer(async () => assert.ok(await rood(450, 342) > 100, '#1649: the moved square is painted at its new place'));
  await probeer(async () => assert.equal(await rood(250, 342), 0, '#1649: and no longer at the old place'));

  // #1656: at zoom levels that give the page a fractional size, the annotation
  // canvas keeps a CSS size and place on whole device pixels.
  for (const zoom of [0.67, 0.75, 1.1]) {
    const maten = await page.evaluate(async zoom => {
      const { setZoom } = await import('/js/pdf/renderer.js');
      await setZoom(zoom);
      await new Promise(r => setTimeout(r, 500));
      return [...document.querySelectorAll('.page-wrapper .annotation-canvas')].slice(0, 3).map(c => {
        const dpr = parseFloat(c.dataset.backingScale) || 1;
        return { w: c.width, h: c.height, cssW: parseFloat(c.style.width) * dpr, cssH: parseFloat(c.style.height) * dpr,
          left: parseFloat(c.style.left) * dpr, top: parseFloat(c.style.top) * dpr };
      });
    }, zoom);
    await probeer(async () => assert.ok(maten.length > 0));
    for (const m of maten) {
      await probeer(async () => assert.equal(m.cssW, m.w, `#1656 zoom ${zoom}: CSS width equals the backing store`));
      await probeer(async () => assert.equal(m.cssH, m.h, `#1656 zoom ${zoom}: CSS height equals the backing store`));
      await probeer(async () => assert.ok(Number.isInteger(m.left) && Number.isInteger(m.top), `#1656 zoom ${zoom}: placed on whole pixels`));
    }
  }
  await probeer(async () => assert.ok(await rood(450, 342) > 20, 'the square is still painted after zooming'));

  // #1644: a page shown only in the continuous view gets its snap points.
  await page.waitForFunction(async () => (await import('/js/tools/pdf-snap-extractor.js')).isPdfSnapLoaded(1), null, { timeout: 30000 });

  // #1645: with several pages in the window the page box keeps the page the
  // user went to, until they scroll.
  const na = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { setZoom, goToPage } = await import('/js/pdf/renderer.js');
    await setZoom(0.3);
    await new Promise(r => setTimeout(r, 600));
    await goToPage(5);
    await new Promise(r => setTimeout(r, 2200));
    const container = document.getElementById('pdf-container');
    const box = container.getBoundingClientRect();
    const zichtbaar = [...document.querySelectorAll('.page-wrapper')].filter(w => {
      const r = w.getBoundingClientRect();
      return r.bottom > box.top && r.top < box.bottom;
    }).length;
    const naSprong = getActiveDocument().currentPage;
    container.dispatchEvent(new WheelEvent('wheel', { deltaY: 400, bubbles: true }));
    container.scrollTop += 900;
    await new Promise(r => setTimeout(r, 500));
    return { zichtbaar, naSprong, naScrollen: getActiveDocument().currentPage };
  });
  await probeer(async () => assert.ok(na.zichtbaar >= 2, `several pages are in the window (${na.zichtbaar})`));
  await probeer(async () => assert.equal(na.naSprong, 5, '#1645: the page box keeps the page the user went to'));
  await probeer(async () => assert.notEqual(na.naScrollen, 5, '#1645: scrolling by hand lets the page box follow again'));

  assert.deepEqual(fouten, []);
  assert.deepEqual(errors, []);
  console.log('PASS: continuous view paints loaded markups and extension edits, keeps whole pixels, the chosen page and snap points');
} catch (e) { console.error(e); process.exitCode = 1; } finally {
  await browser.close(); await Promise.race([server.close(), new Promise(r => setTimeout(r, 2000))]); await rm(cache, { recursive: true, force: true });
}
process.exit(process.exitCode || 0);
