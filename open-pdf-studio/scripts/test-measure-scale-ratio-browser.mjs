// #1529: echte schaalinvoer, canvaslabel en PDF-rondgang.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib';
const root = fileURLToPath(new URL('../', import.meta.url));
const cache = await mkdtemp(path.join(tmpdir(), 'opds-measure-ratio-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  page.on('pageerror', e => console.error('PAGEERROR', e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  await page.evaluate(async () => {
    const { getActiveDocument, state } = await import('/js/core/state.ts');
    const loader = await import('/js/pdf/loader.js');
    await loader.createBlankPDF(595, 842, 1);
    const doc = getActiveDocument();
    doc.measureScale = { pixelsPerUnit: 72 / 2540, unit: 'mm' };
    state.preferences.measureAreaDimPrecision = 2;
    // The perimeter next to the area (#1464) has a scenario of its own.
    state.preferences.measureAreaShowPerimeter = false;
    state.preferences.measureDecimalNotation = 'point';
    const { createMeasureAreaAnnotation } = await import('/js/tools/annotation-creators.js');
    doc.annotations = [createMeasureAreaAnnotation([
      { x: 100, y: 100 }, { x: 172, y: 100 }, { x: 172, y: 172 }, { x: 100, y: 172 },
    ])];
    const ann = doc.annotations[0];
    doc.selectedAnnotation = ann; doc.selectedAnnotations = [ann];
    const props = await import('/js/solid/stores/propertiesStore.js');
    props.storeShowProperties(ann);
    window.__areaLabels = [];
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
      window.__areaLabels.push(String(text));
      return fillText.call(this, text, ...args);
    };
  });
  const scale = page.locator('#prop-measurement-section input[placeholder*="1:500"]');
  await scale.waitFor({ state: 'visible' });
  await scale.fill('');
  await scale.pressSequentially('1:500'); // beforeinput moet de dubbele punt doorlaten
  await scale.press('Tab');
  const expected = 500 * 25.4 / 72;
  const actual = await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument().annotations[0].measureScale);
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
  const precision = page.locator('#prop-measurement-section select').filter({ has: page.locator('option[value="9"]') });
  await precision.selectOption('3');
  await page.waitForFunction(() => window.__areaLabels.includes('161.290 m²'));
  await scale.fill('1:0'); await scale.press('Tab');
  assert.ok(Math.abs(Number(await scale.inputValue()) - expected) < 1e-9, 'ongeldige verhouding herstelt het veld');
  const saved = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    return [...await (await import('/js/pdf/saver.js')).bouwMomentopname(getActiveDocument())];
  });
  const pdf = await PDFDocument.load(new Uint8Array(saved));
  const annots = pdf.getPage(0).node.lookup(PDFName.of('Annots'));
  const ann = annots.lookup(0);
  assert.equal(ann.lookup(PDFName.of('Contents')).decodeText(), '161.290 m²');
  const ap = ann.lookup(PDFName.of('AP')).lookup(PDFName.of('N'));
  const stream = Buffer.from(decodePDFRawStream(ap).decode()).toString('latin1');
  assert.ok(stream.includes('161.290') || stream.toLowerCase().includes('3136312e323930'), 'de opgeslagen appearance bevat het label');
  const reopened = await page.evaluate(async bytes => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const loader = await import('/js/pdf/loader.js');
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { index } = createTab('/scale-ratio-roundtrip.pdf');
    await loader.loadPDF('/scale-ratio-roundtrip.pdf', index, new Uint8Array(bytes));
    await getActiveDocument()._annotationCompletion;
    const ann = getActiveDocument().annotations.find(a => a.type === 'measureArea');
    const before = ann.measureText;
    (await import('/js/annotations/measurement.js')).herberekenVlakMaat(ann);
    return { before, after: ann.measureText, precision: ann.measurePrecision, scale: ann.measureScale };
  }, saved);
  assert.ok(Math.abs(reopened.scale - expected) < 1e-7);
  assert.equal(reopened.before, '161.290 m²');
  assert.equal(reopened.after, '161.290 m²');
  assert.equal(reopened.precision, 3);
  console.log('Scale ratio: actual typing → canvas → PDF Contents/AP → reopen/recompute passed.', reopened);
} finally {
  await browser?.close(); await server.close(); await rm(cache, { recursive: true, force: true });
}
