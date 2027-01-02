import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-quantities-area-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error',
  server: { host: '127.0.0.1', port: 18349, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  // What the page went through, printed when a step fails (CI only shows the timeout).
  const events = [];
  page.on('framenavigated', (f) => events.push(`navigated ${f.url()}`));
  page.on('pageerror', (e) => events.push(`error ${e.message}`));
  page.on('crash', () => events.push('page crashed'));
  page.on('console', (m) => { if (m.type() === 'error') events.push(`console ${m.text().slice(0, 300)}`); });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  const report = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const loader = await import('/js/pdf/loader.js');
    await loader.createBlankPDF(595, 842, 1);
    const doc = getActiveDocument();
    doc.measureScale = { pixelsPerUnit: 0.1, unit: 'mm' };
    const { createMeasureAreaAnnotation } = await import('/js/tools/annotation-creators.js');
    doc.annotations = [createMeasureAreaAnnotation([
      { x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 200 }, { x: 100, y: 200 },
    ])];
    const q = await import('/js/solid/stores/quantitiesStore.js');
    q.setScheduledFields(['area', 'length']); q.setSortLevels([]); q.setFormat({});
    q.setScheduleVisible(true);
    const before = JSON.parse(JSON.stringify(q.scheduleResult()));
    const { pdfDocLib } = await (await import('/js/pdf/saver.js')).bouwAnnotatieDocument(doc);
    const bytes = await pdfDocLib.save();
    const path = '/quantities-area-roundtrip.pdf';
    const { index } = (await import('/js/ui/chrome/tabs.js')).createTab(path);
    await loader.loadPDF(path, index, bytes.slice());
    await getActiveDocument()._annotationCompletion;
    const reopened = JSON.parse(JSON.stringify(q.scheduleResult()));
    q.setPropertiesVisible(true);
    return { before, reopened };
  });
  for (const result of [report.before, report.reopened]) {
    assert.equal(result.count, 1);
    assert.deepEqual(result.columns.map(c => c.unit), ['m²', 'mm']);
    const { area, length } = result.groups[0].rows[0].vals;
    assert.ok(Math.abs(area - 2) < 1e-9);
    assert.ok(Math.abs(length - 6000) < 1e-9);
  }
  // Change the actual Quantities Properties unit field, not the store API.
  await page.locator('.q-props-dialog .q-tab').nth(3).click();
  await page.locator('.q-format-table tbody tr').nth(1).locator('td').nth(2).locator('input').fill('m');
  await page.waitForFunction(() => document.querySelector('.schedule-table th:last-child')?.textContent.includes('(m)'));
  const formatted = await page.evaluate(async () => {
    const q = await import('/js/solid/stores/quantitiesStore.js');
    return JSON.parse(JSON.stringify(q.scheduleResult()));
  });
  assert.deepEqual(formatted.columns.map(c => c.unit), ['m²', 'm']);
  assert.ok(Math.abs(formatted.groups[0].rows[0].vals.area - 2) < 1e-9);
  assert.ok(Math.abs(formatted.groups[0].rows[0].vals.length - 6) < 1e-9);
  // #1535: the visible action must explain placement, in every shipped language.
  await page.evaluate(async () => (await import('/js/solid/stores/quantitiesStore.js')).setPropertiesVisible(false));
  for (const language of await readdir(path.join(root, 'js/i18n/locales'))) {
    const strings = JSON.parse(await readFile(path.join(root, 'js/i18n/locales', language, 'properties.json'), 'utf8'));
    // Also as the preference: a save of the preferences applies the language in
    // there, and went back to English halfway through this loop.
    await page.evaluate(async (lang) => {
      (await import('/js/core/state.ts')).state.preferences.language = lang;
      await (await import('/js/i18n/useTranslation.js')).changeLanguage(lang);
      const { savePreferences } = await import('/js/core/preferences.js');
      savePreferences();
    }, language);
    const place = page.locator('.schedule-modeless').getByTitle(strings.quantities.placeOnPdf, { exact: true });
    assert.equal(await place.textContent(), strings.quantities.placeOnPdf, `${language}: visible placement label`);
    assert.equal(await place.getAttribute('title'), strings.quantities.placeOnPdf);
    const fit = await place.evaluate(el => ({ width: el.scrollWidth <= el.clientWidth, height: el.scrollHeight <= el.clientHeight }), null, { timeout: 15000 }).catch(async (e) => {
      const now = await Promise.race([page.evaluate(() => ({ lang: document.documentElement.lang,
        panels: [...document.querySelectorAll('.schedule-modeless')].map(p => p.innerText.slice(0, 120)) })), new Promise(r => setTimeout(r, 5000, 'page does not answer'))]);
      console.error(`${language}: placement label lost`, now, events);
      throw e;
    });
    assert.ok(fit.width && fit.height, `${language}: placement label fits its button`);
  }
  await page.evaluate(async () => {
    (await import('/js/core/state.ts')).state.preferences.language = 'en';
    await (await import('/js/i18n/useTranslation.js')).changeLanguage('en');
  });
  const downloads = []; page.on('download', d => downloads.push(d));
  await page.locator('.schedule-modeless').getByRole('button', { name: 'Place on PDF', exact: true }).click();
  const placed = await page.evaluate(async () => {
    const doc = (await import('/js/core/state.ts')).getActiveDocument();
    return doc.annotations.filter(a => a.type === 'scheduleTable').map(a => ({ page: a.page, columns: a.columns, rows: a.rows }));
  });
  assert.equal(placed.length, 1, 'places one table in the current document');
  assert.equal(placed[0].page, 1);
  assert.equal(placed[0].columns.length, 2);
  assert.ok(placed[0].rows.length > 0);
  assert.equal(downloads.length, 0, 'placement is not a file export');
  const csvDownload = page.waitForEvent('download');
  await page.locator('.schedule-modeless').getByRole('button', { name: 'CSV', exact: true }).click();
  const csv = await csvDownload;
  assert.match(csv.suggestedFilename(), /\.csv$/i);
  assert.ok((await readFile(await csv.path(), 'utf8')).length > 0, 'CSV still exports a file');
  console.log('Quantities placement labels in all locales, table insertion and CSV download passed.');
  // #1746: keep the original snapshot and place a second, linked table.
  const link = page.locator('.schedule-link-option input');
  assert.equal(await link.isChecked(), false);
  await link.check();
  await page.locator('.schedule-modeless').getByRole('button', { name: 'Place on PDF', exact: true }).click();
  const linked = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const doc = getActiveDocument();
    const q = await import('/js/solid/stores/quantitiesStore.js');
    q.setScheduleVisible(false);
    q.setScheduledFields(['type']); // Must not affect an already placed table.
    const tables = () => getActiveDocument().annotations.filter(a => a.type === 'scheduleTable');
    const dynamic = () => tables().find(a => a.linkedQuantities);
    const snapshot = () => tables().find(a => !a.linkedQuantities);
    const count = t => t.rows.filter(r => !r.group && !r.total).length;
    const area = () => getActiveDocument().annotations.find(a => a.type === 'measureArea');
    dynamic().x = 90;
    dynamic().width = 320;
    // Use the full save path so the calibration travels with the measurements.
    doc.measureScale = { pixelsPerUnit: 0.1, unit: 'mm', method: 'reference', scaleRatio: 0 };
    const duplicate = { ...JSON.parse(JSON.stringify(area())), id: 'additional-area' };
    delete duplicate.pdfBron;
    doc.annotations.push(duplicate);
    const counts = [count(snapshot()), count(dynamic())];
    const values = () => dynamic().rows.filter(r => !r.group && !r.total).map(r => [...r.cells]);
    const before = values();
    const bytes = await (await import('/js/pdf/saver.js')).bouwMomentopname(doc);
    const path = '/linked-quantities.pdf';
    const { index } = (await import('/js/ui/chrome/tabs.js')).createTab(path);
    await (await import('/js/pdf/loader.js')).loadPDF(path, index, bytes.slice());
    await getActiveDocument()._annotationCompletion;
    counts.push(count(dynamic()));
    const after = values();
    getActiveDocument().annotations = getActiveDocument().annotations.filter(a => a.type !== 'measureArea');
    counts.push(count(snapshot()), count(dynamic()));
    const table = dynamic();
    q.setScheduleVisible(true);
    return { counts, before, after, x: table.x, width: table.width, columns: [...table.columns] };
  });
  assert.deepEqual(linked.counts, [1, 2, 2, 1, 0]);
  assert.deepEqual(linked.after, linked.before, 'calibrated values survive the full save');
  assert.equal(linked.x, 90);
  assert.equal(linked.width, 320);
  assert.deepEqual(linked.columns, placed[0].columns);
  console.log('Linked and static tables, closed panel, save and reopen, position and formatting passed.');
  // #1546: Engelse labels in lint, Eigenschappen en hoeveelheden; interne soort blijft gelijk.
  await page.evaluate(async () => {
    await (await import('/js/i18n/useTranslation.js')).changeLanguage('en');
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const doc = getActiveDocument();
    const ann = createAnnotation({ type: 'filledArea', page: 1,
      points: [{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 200 }, { x: 100, y: 200 }],
      color: '#000000', fillColor: '#dddddd', lineWidth: 1 });
    doc.annotations = [ann]; doc.selectedAnnotation = ann; doc.selectedAnnotations = [ann];
    const p = await import('/js/solid/stores/propertiesStore.js'); p.storeShowProperties(ann);
    if (p.collapsedSections().general) p.toggleSection('general');
    const q = await import('/js/solid/stores/quantitiesStore.js');
    q.setPropertiesVisible(false); q.setScheduledFields(['type', 'area']); q.setFormat({});
    (await import('/js/solid/stores/ribbonStore.js')).switchToTab('drawing');
  });
  assert.match(await page.locator('#dr-hatch').getAttribute('title'), /Fill Region.*graphic fill.*Measure Area/);
  assert.equal((await page.locator('#dr-hatch .ribbon-btn-label').innerText()).replace(/[\u00ad\u200b]/g, ''), 'Fill Region');
  assert.match(await page.locator('#dr-area').getAttribute('title'), /Measure Area.*measurement label.*quantities.*Fill Region/);
  assert.equal(await page.locator('#prop-general-section input').first().inputValue(), 'Fill Region');
  const fill = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const q = await import('/js/solid/stores/quantitiesStore.js');
    return { type: getActiveDocument().annotations[0].type, result: JSON.parse(JSON.stringify(q.scheduleResult())) };
  });
  assert.equal(fill.type, 'filledArea');
  assert.equal(fill.result.groups[0].rows[0].vals.type, 'Fill Region');
  assert.ok(fill.result.groups[0].rows[0].vals.area > 0);
  assert.ok((await page.locator('.schedule-table').innerText()).includes('Fill Region'));
  await page.evaluate(async () => (await import('/js/solid/stores/ribbonStore.js')).switchToTab('comment'));
  assert.match(await page.locator('#tool-measure-area').getAttribute('title'), /Measure Area.*measurement label.*Fill Region/);
  console.log('Fill Region labels, both measurement tooltips, Properties and quantities passed; internal filledArea type retained.');
  console.log('Quantities area reload and real unit field passed.', JSON.stringify({
    before: report.before.groups[0].rows[0].vals, reopened: report.reopened.groups[0].rows[0].vals,
    formatted: formatted.groups[0].rows[0].vals,
  }));
} finally {
  await browser?.close(); await server.close(); await rm(cache, { recursive: true, force: true });
}
