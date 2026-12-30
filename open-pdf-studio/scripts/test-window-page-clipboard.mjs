// Real Solid thumbnail events, PDF.js, pdf-lib, tab switches and undo. No Tauri mocks.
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
const cache = await mkdtemp(path.join(tmpdir(), 'opds-page-clipboard-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error',
  server: { host: '127.0.0.1', port: 18356, strictPort: false, hmr: false } });
let browser;
async function pdf(widths) {
  const doc = await PDFDocument.create();
  for (const width of widths) doc.addPage([width, 200]);
  return [...await doc.save()];
}
try {
  await server.listen(); browser = await chromium.launch({headless:true});
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  async function open(name, widths) {
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.stack || e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
    await page.waitForSelector('#tool-select', { timeout: 120000 });
    await page.evaluate(async ([name, bytes]) => {
      const { createTab } = await import('/js/ui/chrome/tabs.js');
      const { loadPDF } = await import('/js/pdf/loader.js');
      await loadPDF(name, createTab(name).index, new Uint8Array(bytes));
      window.doc = (await import('/js/core/state.ts')).getActiveDocument();
      window.pm = await import('/js/pdf/page-manager.js');
      (await import('/js/solid/stores/leftPanelStore.js')).switchToLeftPanelTab('thumbnails');
    }, [name, await pdf(widths)]);
    return page;
  }
  const tile = (page, n) => page.locator(`#thumbnails-container .thumbnail-item[data-page="${n}"]`);
  async function check(page, expected) {
    await page.waitForFunction(count => doc.pdfDoc.numPages === count && window.__pdfRenderInFlight === 0,
      expected.length, { timeout: 10000 });
    assert.deepEqual(await page.evaluate(async () => Promise.all(Array.from({ length: doc.pdfDoc.numPages },
      async (_, i) => (await doc.pdfDoc.getPage(i + 1)).view[2]))), expected);
  }
  async function press(page, shortcut) {
    // Let the thumbnail's asynchronous navigation finish before replacing its PDF.
    await page.evaluate(async () => { await import('/js/pdf/renderer.js'); });
    await page.waitForFunction(() => window.__pdfRenderInFlight === 0);
    await page.keyboard.press(shortcut);
  }
  const a = await open('A.pdf', [110, 120, 130]);
  const b = await open('B.pdf', [210, 220]);
  await a.bringToFront();
  await a.evaluate(async () => {
    await doc._annotationCompletion;
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { addLayer } = await import('/js/annotations/annotatie-lagen.js');
    addLayer(doc, { id: 'notes', name: 'Page notes' });
    doc.annotations.push(createAnnotation({ type: 'line', page: 3, startX: 10, startY: 10,
      endX: 75, endY: 80, strokeColor: '#ff0000', lineWidth: 2, layer: 'notes' }));
    doc.pageScales = { 3: { scaleRatio: '1:50', unit: 'mm' } };
    doc.modified = true;
  });
  await tile(a, 1).click();
  await tile(a, 3).click({ modifiers: ['Control'] });
  await press(a, 'Control+c');
  await a.waitForFunction(() => !!pm.getPageClipboard());
  await b.bringToFront();
  await tile(b, 1).click();
  await press(b, 'Control+v');
  await check(b, [210, 110, 130, 220]);
  await b.waitForFunction(() => doc.undoStack.at(-1)?.type === 'pageStructure');
  assert.equal(await b.evaluate(() => doc.pageScales?.[3]?.scaleRatio), '1:50');
  assert.ok(await b.evaluate(async () => {
    const { getLayers } = await import('/js/annotations/annotatie-lagen.js');
    return getLayers(doc).some(l => l.name === 'Page notes')
      && doc.annotations.some(a => a.page === 3 && a.type === 'line' && a.layer === 'notes');
  }), 'unsaved line and layer transferred');
  await b.evaluate(async () => (await import('/js/core/undo-manager.js')).undo());
  await check(b, [210, 220]);
  await tile(b, 2).click();
  await press(b, 'Control+c');
  await b.waitForFunction(() => pm.getPageClipboard()?.sourcePageNum === 2);
  await a.bringToFront();
  await tile(a, 1).click();
  await press(a, 'Control+v');
  await check(a, [110, 220, 120, 130]);
  await a.waitForFunction(() => doc.undoStack.at(-1)?.type === 'pageStructure');
  await a.evaluate(async () => (await import('/js/core/undo-manager.js')).undo());
  await check(a, [110, 120, 130]);
  await a.evaluate(async () => { doc.pdfaCompliance = 'PDF/A-2b'; await pm.pastePage(1); });
  await check(a, [110, 120, 130]);
  // Read-only cut and refused paste must not remove any source pages.
  await a.evaluate(async () => { await pm.cutPages([2]); });
  assert.equal(await a.evaluate(() => pm.getPageClipboard().cut), false);
  await b.bringToFront();
  await tile(b, 1).click();
  await press(b, 'Control+x');
  await b.waitForFunction(() => pm.getPageClipboard()?.cut);
  await a.waitForFunction(() => pm.getPageClipboard()?.cut);
  await a.evaluate(() => pm.pastePage(1));
  await check(b, [210, 220]);
  await a.evaluate(() => { doc.pdfaCompliance = null; });
  await a.bringToFront();
  await tile(a, 1).click();
  await press(a, 'Control+v');
  await check(a, [110, 210, 120, 130]);
  await check(b, [220]);
  for (const page of [a, b]) {
    await page.waitForFunction(() => doc.undoStack.at(-1)?.type === 'pageStructure');
    await page.evaluate(async () => (await import('/js/core/undo-manager.js')).undo());
  }
  await check(a, [110, 120, 130]);
  await check(b, [210, 220]);
  // Use real channels and PDF edits. Only the Windows hit-test coordinates
  // are supplied here, since headless Chromium has no native window handles.
  await a.evaluate(async () => {
    const { receivePageDrop } = await import('/js/ui/panels/window-page-drop.js');
    window.stopDrop = receivePageDrop(301, {
      locate: (x, y) => x === 20 && y === 10 ? { gap: 1 } : null,
      highlight() {},
      insert: ({ gap }, copy) => pm.pastePage(gap, copy),
    });
  });
  const drag = (cut, edit = false) => b.evaluate(async ([cut, edit]) => {
    const { sendPageDrop } = await import('/js/ui/panels/window-page-drop.js');
    const before = pm.getPageClipboard();
    const result = await sendPageDrop({ pid: 301, x: 20, y: 10 }, async () => {
      const transfer = await pm.preparePageTransfer([2], { cut });
      if (edit) doc.inhoudRevisie = (doc.inhoudRevisie || 0) + 1;
      return transfer;
    });
    return [result, pm.getPageClipboard() === before];
  }, [cut, edit]);
  await a.evaluate(() => { doc.pdfaCompliance = 'PDF/A-2b'; });
  assert.deepEqual(await drag(true), [false, true]);
  await check(b, [210, 220]);
  await a.evaluate(() => { doc.pdfaCompliance = null; });
  for (const [cut, edit] of [[false, false], [true, true], [true, false]]) {
    assert.deepEqual(await drag(cut, edit), [true, true]);
    await check(a, [110, 220, 120, 130]);
    await check(b, cut && !edit ? [210] : [210, 220]);
    await a.evaluate(async () => (await import('/js/core/undo-manager.js')).undo());
    await check(a, [110, 120, 130]);
  }
  await a.evaluate(() => stopDrop());
  assert.deepEqual(errors.filter(e => !e.startsWith('WebSocket closed without opened')), []);
  console.log('PASS cross-window page order, scales, latest copy in both directions, cut after paste, independent undo, read-only, drag transfer and changed source');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
