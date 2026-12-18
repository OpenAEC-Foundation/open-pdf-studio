// #1506: echte checkbox, canvas, multiselectie, gereedschapsstandaard en PDF-rondgang.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib';
const root = fileURLToPath(new URL('../', import.meta.url));
const cache = await mkdtemp(path.join(tmpdir(), 'opds-measure-label-'));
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
    doc.measureScale = { pixelsPerUnit: 1, unit: 'mm' };
    state.preferences.measureDecimalNotation = 'point';
    const c = await import('/js/tools/annotation-creators.js');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    doc.annotations = [
      createAnnotation(c.buildAnnotationProps('measureDistance', 100, 100, 300, 100, {})),
      c.createMeasurePerimeterAnnotation([{ x: 100, y: 200 }, { x: 300, y: 200 }, { x: 300, y: 300 }]),
      c.createMeasureAreaAnnotation([{ x: 100, y: 400 }, { x: 300, y: 400 }, { x: 300, y: 500 }]),
    ];
    window.labelTest = {
      async select(index) {
        const doc = getActiveDocument();
        doc.selectedAnnotation = doc.annotations[index];
        doc.selectedAnnotations = [doc.selectedAnnotation];
        (await import('/js/solid/stores/propertiesStore.js')).storeShowProperties(doc.selectedAnnotation);
      },
      async capture(index) {
        const ann = getActiveDocument().annotations[index];
        const ctx = document.createElement('canvas').getContext('2d');
        const labels = [];
        ctx.fillText = text => labels.push(String(text));
        (await import('/js/annotations/rendering.js')).drawAnnotation(ctx, ann);
        return { labels, value: ann.measureValue ?? null, text: ann.measureText,
          shown: ann.measureShowLabel !== false };
      },
      async quantities() {
        return JSON.stringify((await import('/js/solid/stores/quantitiesStore.js')).scheduleResult(),
          (key, value) => key === 'el' ? undefined : value);
      },
    };
  });
  const checkbox = page.locator('#prop-measure-show-label');
  const original = [];
  const quantities = await page.evaluate(() => window.labelTest.quantities());
  for (let i = 0; i < 3; i++) {
    await page.evaluate(i => window.labelTest.select(i), i);
    const before = await page.evaluate(i => window.labelTest.capture(i), i);
    original.push(before);
    assert.ok(before.labels.length > 0);
    await checkbox.uncheck();
    const hidden = await page.evaluate(i => window.labelTest.capture(i), i);
    assert.deepEqual(hidden, { ...before, labels: [], shown: false });
    assert.equal(await page.evaluate(() => window.labelTest.quantities()), quantities);
    await checkbox.check();
    assert.deepEqual(await page.evaluate(i => window.labelTest.capture(i), i), before);
  }
  await page.evaluate(async () => {
    const doc = (await import('/js/core/state.ts')).getActiveDocument();
    doc.annotations[0].measureShowLabel = false;
    doc.selectedAnnotations = [...doc.annotations]; doc.selectedAnnotation = null;
    (await import('/js/solid/stores/propertiesStore.js')).storeShowMultiSelection(doc.selectedAnnotations);
  });
  assert.equal(await checkbox.evaluate(el => el.indeterminate), true);
  assert.equal(await page.locator('#prop-measurement-section select').count(), 0, 'only shared visibility for mixed selection');
  await checkbox.uncheck();
  for (let i = 0; i < 3; i++) assert.deepEqual((await page.evaluate(i => window.labelTest.capture(i), i)).labels, []);
  await page.evaluate(async () => { await (await import('/js/core/undo-manager.js')).undo(); });
  assert.equal((await page.evaluate(() => window.labelTest.capture(1))).shown, true, 'bulk undo');
  await page.evaluate(async () => {
    const doc = (await import('/js/core/state.ts')).getActiveDocument();
    (await import('/js/solid/stores/propertiesStore.js')).storeShowMultiSelection(doc.selectedAnnotations);
  });
  await checkbox.uncheck();
  const saved = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    return [...await (await import('/js/pdf/saver.js')).bouwMomentopname(getActiveDocument())];
  });
  const pdf = await PDFDocument.load(new Uint8Array(saved));
  const annots = pdf.getPage(0).node.Annots();
  for (let i = 0; i < 3; i++) {
    const ann = annots.lookup(i);
    assert.ok(ann.lookup(PDFName.of('Contents')).decodeText());
    assert.ok(ann.has(PDFName.of('Measure')));
    assert.equal(ann.lookup(PDFName.of('OPS_NoLabel')).toString(), 'true');
    const ap = ann.lookup(PDFName.of('AP')).lookup(PDFName.of('N'));
    const stream = Buffer.from(decodePDFRawStream(ap).decode()).toString('latin1');
    assert.doesNotMatch(stream, /\b(?:Tj|TJ)\b/);
  }
  await page.evaluate(async bytes => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { index } = createTab('/measurement-visibility-roundtrip.pdf');
    await loadPDF('/measurement-visibility-roundtrip.pdf', index, new Uint8Array(bytes));
    await getActiveDocument()._annotationCompletion;
  }, saved);
  for (let i = 0; i < 3; i++) {
    await page.evaluate(i => window.labelTest.select(i), i);
    assert.equal(await checkbox.isChecked(), false);
    const hidden = await page.evaluate(i => window.labelTest.capture(i), i);
    assert.deepEqual(hidden.labels, []);
    assert.equal(hidden.text, original[i].text);
    const before = await page.evaluate(() => window.labelTest.quantities());
    await checkbox.check();
    const shown = await page.evaluate(i => window.labelTest.capture(i), i);
    assert.ok(shown.labels.length > 0);
    assert.equal(shown.text, hidden.text);
    assert.equal(await page.evaluate(() => window.labelTest.quantities()), before);
  }
  for (const [type, prefix] of [['measureDistance', 'measureDist'], ['measurePerimeter', 'measurePerim'], ['measureArea', 'measureArea']]) {
    await page.evaluate(async type => {
      const doc = (await import('/js/core/state.ts')).getActiveDocument();
      doc.selectedAnnotation = null; doc.selectedAnnotations = [];
      await (await import('/js/solid/stores/propertiesStore.js')).showToolDefaults(type);
    }, type);
    await checkbox.uncheck();
    await page.waitForFunction(async prefix => (await import('/js/core/state.ts')).state.preferences[prefix + 'ShowLabel'] === false, prefix);
    const created = await page.evaluate(async type => {
      const c = await import('/js/tools/annotation-creators.js');
      const points = [{ x: 10, y: 10 }, { x: 110, y: 10 }, { x: 110, y: 110 }];
      const a = type === 'measureDistance' ? c.buildAnnotationProps(type, 10, 10, 110, 10, {})
        : type === 'measureArea' ? c.createMeasureAreaAnnotation(points) : c.createMeasurePerimeterAnnotation(points);
      return { shown: a.measureShowLabel, text: a.measureText, value: a.measureValue };
    }, type);
    assert.equal(created.shown, false);
    assert.ok(created.text && created.value > 0);
    await page.evaluate(async type => (await import('/js/solid/stores/propertiesStore.js')).showToolDefaults(type), type);
    assert.equal(await checkbox.isChecked(), false);
  }
  console.log('PASS: checkbox/canvas/quantities for all three types; mixed selection + undo; PDF AP + reload + restore; tool defaults.');
} finally {
  await browser?.close(); await server.close(); await rm(cache, { recursive: true, force: true });
}
