// Flatten one vector snippet through the real menu, then undo and redo (#1711).
// node scripts/test-flatten-selection-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';
import { leesFlattenSnapshot } from '../js/pdf/flatten-bytes.js';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-flatten-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18261, strictPort: false, hmr: false } });
let browser;
let stap = 'start';
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, locale: 'en-US' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text().slice(0, 300)); });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });

  const pdf = await PDFDocument.create();
  pdf.addPage([842, 595]);
  const open = (bytes, name) => page.evaluate(async ({ bytes, name }) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { index } = createTab(`/${name}`);
    await loadPDF(`/${name}`, index, new Uint8Array(bytes));
  }, { bytes, name });
  await open(Array.from(await pdf.save()), 'selection.pdf');



  stap = 'select a vector snippet beside a second editable markup';
  const src = await PDFDocument.create();
  src.addPage([100, 100]).drawText('3/16', { x: 10, y: 30, size: 25 });
  await page.evaluate(async (bytes) => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { bewaar } = await import('/js/annotations/vector-snippet-store.js');
    const { showAnnotationMenu } = await import('/js/solid/stores/contextMenuStore.js');
    const doc = getActiveDocument();
    window.testDoc = doc;
    const snippetKey = bewaar(new Uint8Array(bytes));
    doc.annotations.push(createAnnotation({ type: 'vectorSnippet', page: 1, x: 100, y: 100,
      width: 100, height: 100, opacity: 1, snippetKey, srcBox: { left: 0, bottom: 0, right: 100, top: 100 } }));
    doc.annotations.push(createAnnotation({ type: 'box', page: 1, x: 240, y: 140,
      width: 100, height: 50, strokeColor: '#ff0000', lineWidth: 2 }));
    doc.selectedAnnotation = doc.annotations[0];
    doc.selectedAnnotations = [doc.selectedAnnotation];
    showAnnotationMenu(300, 180, doc.selectedAnnotation);
  }, Array.from(await src.save()));

  stap = 'flatten only the target';
  await page.click('[data-cmd="menu:annotation.flatten"]');
  const status = () => page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { getCachedPdfBytes } = await import('/js/pdf/loader.js');
    const doc = getActiveDocument();

    return {
      editable: doc.annotations.map(a => a.type),
      selected: doc.selectedAnnotation?.type ?? null,
      history: doc.undoStack.at(-1)?.type,
      bytes: Array.from(getCachedPdfBytes(doc.filePath)),
    };
  });
  await page.waitForFunction(() => window.testDoc.undoStack.at(-1)?.type === 'pageStructure',
    null, { timeout: 15000 });
  const { bytes, ...result } = await status();

  assert.deepEqual(result.editable, ['box']);
  assert.equal(result.selected, null);
  assert.equal(result.history, 'pageStructure');
  const snapshot = leesFlattenSnapshot(await PDFDocument.load(new Uint8Array(bytes)));
  assert.deepEqual(snapshot.batches.flatMap(b => b.annotations.map(a => a.type)), ['vectorSnippet']);
  stap = 'undo and redo';
  await page.evaluate(async () => (await import('/js/core/undo-manager.js')).undo());
  assert.deepEqual((await status()).editable, ['vectorSnippet', 'box']);
  await page.evaluate(async () => (await import('/js/core/undo-manager.js')).redo());
  const redone = await status();
  assert.deepEqual(redone.editable, result.editable);
  assert.deepEqual(redone.bytes, bytes);
  stap = 'restore the flattened snippet';
  const restored = await page.evaluate(async () => (await import('/js/pdf/flatten-all.js')).unflattenAllMarkups());
  assert.equal(restored.ok, true);
  assert.deepEqual((await status()).editable.sort(), ['box', 'vectorSnippet']);
  assert.deepEqual(errors, []);
  console.log('OK: selected snippet flattened, box editable, recovery, undo and redo');
} catch (e) {
  console.error(`failed at: ${stap}`);
  throw e;
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
