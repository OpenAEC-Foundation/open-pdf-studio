// #1443: de echte precisiekeuze, het canvaslabel en opslaan/heropenen.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib';
const root = fileURLToPath(new URL('../', import.meta.url));
const cache = await mkdtemp(path.join(tmpdir(), 'opds-area-precision-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  // Vertraag de eerste meetpaneel-import om de asynchrone weergave mee te testen.
  await page.route('**/MeasurementSection.jsx*', async route => {
    await new Promise(resolve => setTimeout(resolve, 800));
    await route.continue();
  });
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
      { x: 100, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 150 }, { x: 100, y: 150 },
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
  // Kies de keuzelijst op haar unieke precisie-opties, niet de store-API.
  const precision = page.locator('#prop-measurement-section select').filter({ has: page.locator('option[value="9"]') });
  await precision.waitFor({ state: 'visible', timeout: 10000 });
  assert.equal(await precision.count(), 1);
  for (const [digits, label] of [['0', '6 m²'], ['3', '6.223 m²']]) {
    await page.evaluate(() => { window.__areaLabels = []; });
    await precision.selectOption(digits);
    try { await page.waitForFunction(label => window.__areaLabels.includes(label), label); } catch (error) {
      console.error(await page.evaluate(async () => ({ labels: window.__areaLabels, doc: JSON.stringify((await import('/js/core/state.ts')).getActiveDocument().annotations) })));
      throw error;
    }
    assert.equal(await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument().annotations[0].measureText), label);
  }
  const saved = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    return [...await (await import('/js/pdf/saver.js')).bouwMomentopname(getActiveDocument())];
  });
  const pdf = await PDFDocument.load(new Uint8Array(saved));
  const annots = pdf.getPage(0).node.lookup(PDFName.of('Annots'));
  const ann = annots.lookup(0);
  assert.equal(ann.lookup(PDFName.of('Contents')).decodeText(), '6.223 m²');
  const ap = ann.lookup(PDFName.of('AP')).lookup(PDFName.of('N'));
  const stream = Buffer.from(decodePDFRawStream(ap).decode()).toString('latin1');
  assert.ok(stream.includes('6.223') || stream.toLowerCase().includes('362e323233'), 'de opgeslagen appearance bevat het label');
  const reopened = await page.evaluate(async bytes => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const loader = await import('/js/pdf/loader.js');
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { index } = createTab('/area-precision-roundtrip.pdf');
    await loader.loadPDF('/area-precision-roundtrip.pdf', index, new Uint8Array(bytes));
    await getActiveDocument()._annotationCompletion;
    const ann = getActiveDocument().annotations.find(a => a.type === 'measureArea');
    const before = ann.measureText;
    (await import('/js/annotations/measurement.js')).herberekenVlakMaat(ann);
    return { before, after: ann.measureText, precision: ann.measurePrecision };
  }, saved);
  assert.deepEqual(reopened, { before: '6.223 m²', after: '6.223 m²', precision: 3 });
  console.log('Area precision: actual select → canvas → PDF Contents/AP → reopen/recompute passed.', reopened);
} finally {
  await browser?.close(); await server.close(); await rm(cache, { recursive: true, force: true });
}
