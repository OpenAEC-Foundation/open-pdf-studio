// #1513: exercise measurement unit preferences in an isolated browser.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
const cache = await mkdtemp(path.join(tmpdir(), 'opds-measure-rounding-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const errors = [];
  page.on('pageerror', e => {
    if (!e.message.includes('ResizeObserver loop')) errors.push(e.message);
  });
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.continue() : route.abort());
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  await page.evaluate(async () => {
    await (await import('/js/i18n/useTranslation.js')).changeLanguage('en');
    (await import('/js/core/state.ts')).state.preferences.language = 'en';
  });
  const pdf = await PDFDocument.create();
  pdf.addPage([612, 792]);
  await page.evaluate(async data => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { index } = createTab('/rounding.pdf');
    await loadPDF('/rounding.pdf', index, new Uint8Array(data));
    const { getActiveDocument } = await import('/js/core/state.ts');
    const doc = getActiveDocument();
    doc.measureScale = { pixelsPerUnit: 0.05, unit: 'mm', method: 'reference', scaleRatio: 0 };
    const { createAnnotation } = await import('/js/annotations/factory.js');
    doc.annotations.push(createAnnotation({ type: 'measureDistance', page: 1,
      startX: 100, startY: 100, endX: 200, endY: 100, measureScale: 20, measureUnit: 'mm' }));
  }, [...await pdf.save()]);
  const documentGeometry = () => page.evaluate(async () => {
    const doc = (await import('/js/core/state.ts')).getActiveDocument();
    return { scale: JSON.parse(JSON.stringify(doc.measureScale)), annotations: doc.annotations.map(a => ({
      type: a.type, startX: a.startX, endX: a.endX, startY: a.startY, endY: a.endY,
      measureScale: a.measureScale, measureUnit: a.measureUnit,
    })) };
  });
  const originalGeometry = await documentGeometry();
  const open = async () => {
    await page.evaluate(async () => (await import('/js/core/preferences.js')).showPreferencesDialog('annotations'));
    await page.locator('.preferences-content').waitFor();
    await page.getByRole('button', { name: 'Measurement', exact: true }).click();
  };
  const choose = async (id, label) => {
    await page.locator(`#${id} .pref-combo-arrow`).click();
    await page.locator('.pref-combo-dropdown.show').getByText(label, { exact: true }).click();
  };
  const displayed = id => page.locator(`#${id} .pref-select-display`).textContent();
  const save = async () => {
    await page.locator('.pref-btn-primary').click();
    await page.locator('.preferences-content').waitFor({ state: 'detached' });
  };
  const saved = () => page.evaluate(async () => {
    const { leesOpslag, VOORKEUREN_NAAM } = await import('/js/core/opslag.js');
    return JSON.parse(leesOpslag(VOORKEUREN_NAAM));
  });
  await open();
  await choose('pref-units-measurement', 'Imperial (feet and inches)');
  assert.equal(await page.locator('#pref-measure-rounding button').isDisabled(), true);
  assert.equal(await displayed('pref-measure-rounding'), 'Smallest fraction');
  for (const tool of ['measureDist', 'measureArea', 'measurePerim']) {
    assert.equal(await displayed(`pref-${tool}-unit`), 'in');
  }
  await choose('pref-imperial-format', 'Decimal feet (12.53 ft)');
  await choose('pref-measure-rounding', '0.1 in');
  await choose('pref-measureDist-unit', 'ft');
  await save();
  let prefs = await saved();
  assert.equal(prefs.measureRounding, '0.1in');
  assert.equal(prefs.measureDistDimSystem, false);
  assert.equal(prefs.measureAreaDimScale, 1 / 72);
  await open();
  assert.equal(await displayed('pref-measure-rounding'), '0.1 in');
  assert.equal(await displayed('pref-measureDist-unit'), 'ft');
  await choose('pref-units-measurement', 'Metric');
  assert.equal(await displayed('pref-measureDist-unit'), 'ft', 'explicit tool unit survives');
  assert.equal(await displayed('pref-measureArea-unit'), 'mm');
  assert.equal(await displayed('pref-measurePerim-unit'), 'mm');
  assert.equal(await displayed('pref-measure-rounding'), '0.1 in', 'saved increment is never silently relabelled');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await open();
  assert.equal(await displayed('pref-measureArea-unit'), 'in', 'Cancel discards the draft system change');
  await save();
  assert.deepEqual(await documentGeometry(), originalGeometry, 'system changes preserve drawing scales and existing annotation geometry');
  await page.reload();
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  await open();
  assert.equal(await displayed('pref-measure-rounding'), '0.1 in');
  assert.equal(await displayed('pref-measureDist-unit'), 'ft');
  assert.equal(await displayed('pref-measureArea-unit'), 'in');
  await choose('pref-imperial-format', "Feet-inch-fraction (12'-6 3/8\")");
  assert.equal(await page.locator('#pref-measure-rounding button').isDisabled(), true);
  await save();
  assert.equal((await saved()).measureRounding, '0.1in', 'fractional display preserves the decimal rounding choice');
  assert.deepEqual(errors, []);
  console.log('PASS rounding units, fraction mode, three defaults, explicit choice, Save/reopen, Cancel, reload and existing drawing scales');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
