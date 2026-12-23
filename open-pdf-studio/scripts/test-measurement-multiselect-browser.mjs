// #1566: echte Properties-bediening op drie meetvlakken, Mixed en bulk-undo.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-multi-area-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await server.listen(); browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1100 } });
  page.setDefaultTimeout(10000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const measurementRequests = [];
  page.on('request', r => { if (new URL(r.url()).pathname.endsWith('/MeasurementSection.jsx')) measurementRequests.push(r.url()); });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  assert.equal(measurementRequests.length, 0, 'measurement UI is not loaded during startup');
  await page.evaluate(async () => {
    await (await import('/js/pdf/loader.js')).createBlankPDF(595, 842, 1);
    const { state, getActiveDocument } = await import('/js/core/state.ts');
    const p = await import('/js/solid/stores/propertiesStore.js');
    const { createMeasureAreaAnnotation } = await import('/js/tools/annotation-creators.js');
    const doc = getActiveDocument(); doc.measureScale = { pixelsPerUnit: 1, unit: 'mm' };
    state.preferences.language = 'en';
    await (await import('/js/i18n/useTranslation.js')).changeLanguage('en');
    doc.annotations = [0,1,2].map(i => ({ ...createMeasureAreaAnnotation([
      { x: 30, y: 30 + 110*i }, { x: 130, y: 30 + 110*i }, { x: 130, y: 100 + 110*i }, { x: 30, y: 100 + 110*i },
    ]), measureName: `Area ${i}`, measureShowPerimeter: false, measurePrecision: i === 0 ? 1 : 2,
      measureShowEdgeLengths: i !== 0, measureEdgeFontSize: i === 0 ? 11 : 14,
      measureDepth: i === 0 ? undefined : 2, measureScale: i === 0 ? 1 : 2,
      measureAreaUnit: i === 0 ? '' : 'm²', measureUnit: i === 0 ? 'mm' : 'cm' }));
    doc.selectedAnnotation = null; doc.selectedAnnotations = doc.annotations;
    doc.undoStack = []; doc.redoStack = [];
    p.storeShowMultiSelection(doc.selectedAnnotations);
    if (p.collapsedSections().measurement) p.toggleSection('measurement');
    window.multiAreaTest = { p, doc, undo: (await import('/js/core/undo-manager.js')).undo,
      label: (await import('/js/annotations/vlak-label.js')).vlakLabelTekst };
  });
  const section = page.locator('#prop-measurement-section');
  await section.waitFor({ state: 'visible' });
  assert.equal(measurementRequests.length, 1, 'measurement UI loads on first use');
  const field = text => section.locator('.property-group').filter({ has: page.locator('label', { hasText: new RegExp(`^${text}(?:$|[ (])`) }) }).locator('input,select');
  const perimeter = field('Show perimeter in label');
  assert.equal(await perimeter.count(), 1, 'multi-area perimeter control is visible');
  for (const text of ['Name', 'Perimeter']) assert.equal(await field(text).count(), 0, `${text} is per-object`);
  assert.equal(await section.locator('#prop-measure-edge-reset').count(), 0);
  for (const text of ['Precision', 'Unit', 'Area unit']) {
    assert.equal(await field(text).inputValue(), 'mixed', text);
    assert.equal(await field(text).locator('option:checked').innerText(), 'Mixed');
    assert.equal(await field(text).locator('option[value="mixed"]').evaluate(e => e.disabled && e.hidden), true);
  }
  for (const text of ['Scale', 'Height / depth', 'Edge label size']) {
    assert.equal(await field(text).inputValue(), '', text);
    assert.equal(await field(text).getAttribute('placeholder'), 'Mixed');
  }
  assert.equal(await field('Show edge lengths').evaluate(e => e.indeterminate), true);
  if (process.env.OPDS_MULTI_AREA_SCREENSHOT) await section.screenshot({ path: process.env.OPDS_MULTI_AREA_SCREENSHOT });
  await perimeter.check();
  assert.deepEqual(await page.evaluate(() => {
    const { doc, label } = window.multiAreaTest;
    return { flags: doc.annotations.map(a => a.measureShowPerimeter), labels: doc.annotations.map(a => label(a).includes(' · P ')), undo: doc.undoStack.length };
  }), { flags: [true,true,true], labels: [true,true,true], undo: 1 });
  await page.evaluate(() => window.multiAreaTest.undo());
  assert.equal(await perimeter.isChecked(), false);
  assert.deepEqual(await page.evaluate(() => window.multiAreaTest.doc.annotations.map(a => a.measureShowPerimeter)), [false,false,false]);
  await field('Precision').selectOption('2');
  assert.deepEqual(await page.evaluate(() => window.multiAreaTest.doc.annotations.map(a => a.measurePrecision)), [2,2,2]);
  assert.equal(await field('Precision').inputValue(), '2');
  assert.equal(await field('Precision').locator('option[value="mixed"]').count(), 0);
  await page.evaluate(() => window.multiAreaTest.undo());
  assert.equal(await field('Precision').inputValue(), 'mixed');
  await field('Show edge lengths').check();
  for (const [text, value] of [['Edge label size','16'], ['Height / depth','3']]) {
    await field(text).fill(value); await field(text).press('Tab');
  }
  await field('Unit').selectOption('m');
  assert.equal(await field('Scale').inputValue(), '', 'converted distinct scales remain mixed');
  await field('Scale').fill('1:50'); await field('Scale').press('Tab');
  await field('Area unit').selectOption('ha');
  for (const text of ['Unit', 'Area unit']) assert.equal(await field(text).locator('option[value="mixed"]').count(), 0);
  assert.equal(await field('Unit').inputValue(), 'm');
  assert.equal(await field('Scale').inputValue(), '1:50', 'the shared scale shows as a ratio');
  assert.ok(await page.evaluate(() => window.multiAreaTest.doc.annotations.every(a => typeof a.measureScale === 'number' && a.measureScale === window.multiAreaTest.doc.annotations[0].measureScale)));
  assert.deepEqual(await page.evaluate(() => window.multiAreaTest.doc.annotations.map(a => [a.measureEdgeFontSize,a.measureDepth,a.measureAreaUnit])), [[16,3,'ha'],[16,3,'ha'],[16,3,'ha']]);
  await page.evaluate(() => { const { p, doc } = window.multiAreaTest; doc.annotations[1].locked = true; p.storeShowMultiSelection(doc.annotations); });
  assert.equal(await perimeter.isDisabled(), true); assert.equal(await field('Precision').isDisabled(), true);
  await page.evaluate(() => { const { p, doc } = window.multiAreaTest; doc.annotations[1].locked = false; doc.selectedAnnotations = [doc.annotations[0], { type: 'measurePerimeter', id: 'other' }]; p.storeShowMultiSelection(doc.selectedAnnotations); });
  assert.equal(await perimeter.count(), 0, 'mixed measurement types retain only the existing visibility control');
  assert.equal(await field('Show label').count(), 1);
  await page.evaluate(() => { const { p, doc } = window.multiAreaTest; doc.selectedAnnotations = [doc.annotations[0]]; doc.selectedAnnotation = doc.annotations[0]; p.storeShowProperties(doc.annotations[0]); });
  assert.equal(await field('Name').count(), 1); assert.equal(await section.locator('#prop-measure-edge-reset').count(), 1);
  assert.equal(measurementRequests.length, 1, 'selection changes reuse the loaded measurement UI');
  assert.deepEqual(errors, []);
  console.log('PASS: shared area fields, Mixed values, three perimeter labels, single undo, precision undo, dependent scale, lock and selection boundaries.');
} finally { await browser?.close(); await server.close(); await rm(cache, { recursive: true, force: true }); }
