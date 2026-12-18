// #1493: systeemtaal, echte taalkeuze, maatlabel, getalinvoer en CSV-download.
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
const root = fileURLToPath(new URL('../', import.meta.url));
const cache = await mkdtemp(path.join(tmpdir(), 'opds-es-mx-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await server.listen(); browser = await chromium.launch({ headless: true });
  const url = `http://127.0.0.1:${server.httpServer.address().port}/`;
  const errors = [];
  const ready = p => p.waitForSelector('#tool-select', { timeout: 120000 });
  const language = p => p.evaluate(async () => (await import('/js/i18n/useTranslation.js')).language());
  async function choose(p, label, expected) {
    await p.evaluate(async () => (await import('/js/core/preferences.js')).showPreferencesDialog('general'));
    await p.locator('.preferences-dialog .pref-select-display').first().click();
    const options = p.locator('.lang-select-dropdown.show .pref-combo-option');
    const labels = await options.allTextContents();
    assert.equal(labels.indexOf('Spanish (Mexico) (Español (México))'), labels.indexOf('Spanish (Español)') + 1);
    await options.filter({ hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }).click();
    await p.locator('.preferences-dialog .pref-footer-right .pref-btn-primary').click();
    await p.waitForFunction(async lng => (await import('/js/i18n/useTranslation.js')).language() === lng, expected);
  }
  // Eerste start zonder opgeslagen taal volgt de volledige systeemcode.
  const mexican = await browser.newContext({ locale: 'es-MX' });
  const first = await mexican.newPage(); first.on('pageerror', e => errors.push(e.message));
  await first.goto(url, { timeout: 120000 }); await ready(first);
  assert.equal(await language(first), 'es-MX');
  await choose(first, 'Spanish (Español)', 'es');
  await first.reload(); await ready(first);
  assert.equal(await language(first), 'es', 'explicit Spain overrides Mexican system after restart');
  await choose(first, 'Auto-detect', 'es-MX');
  await mexican.close();

  // Vanuit een Engelse sessie moeten zowel de regio als Spaans lazy laden.
  const english = await browser.newContext({ locale: 'en-US', viewport: { width: 1400, height: 1000 } });
  const page = await english.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(url, { timeout: 120000 }); await ready(page);
  assert.equal(await language(page), 'en');
  await choose(page, 'Spanish (Mexico) (Español (México))', 'es-MX');
  await page.reload(); await ready(page);
  assert.equal(await language(page), 'es-MX', 'stored Mexican choice survives restart on English system');
  const formatted = await page.evaluate(async () => {
    const { state, getActiveDocument } = await import('/js/core/state.ts');
    const { default: i18n } = await import('/js/i18n/config.js');
    state.preferences.measureDecimalNotation = 'auto'; state.preferences.measureDigitGrouping = true;
    state.preferences.measureAreaDimPrecision = 2;
    await (await import('/js/pdf/loader.js')).createBlankPDF(595, 842, 1);
    const doc = getActiveDocument();
    doc.measureScale = { pixelsPerUnit: Math.sqrt(20000 / 1234.5), unit: 'm' };
    const { createMeasureAreaAnnotation } = await import('/js/tools/annotation-creators.js');
    doc.annotations = [createMeasureAreaAnnotation([
      { x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 200 }, { x: 100, y: 200 },
    ])];
    const q = await import('/js/solid/stores/quantitiesStore.js');
    q.setSelectedCategories(['area']); q.setScheduledFields(['label', 'area']);
    q.setSortLevels([]); q.setFormat({ area: { unit: 'm²', decimals: 2 } });
    q.setScheduleVisible(true);
    return { caption: doc.annotations[0].measureText, cancel: i18n.t('cancel'),
      vocabulary: i18n.t('schedules.tpl.bendingSchedule', { ns: 'properties' }) };
  });
  assert.equal(formatted.caption, '1,234.50 m²');
  assert.equal(formatted.cancel, 'Cancelar'); assert.equal(formatted.vocabulary, 'Despiece de acero');
  for (const [grouping, expected] of [[true, '1,234.50'], [false, '1234.50']]) {
    await page.evaluate(async enabled => { (await import('/js/core/state.ts')).state.preferences.measureDigitGrouping = enabled; }, grouping);
    await page.waitForFunction(value => document.querySelector('.schedule-table')?.textContent.includes(value), expected);
    const downloadPromise = page.waitForEvent('download');
    await page.locator('.schedule-header-btn').filter({ hasText: /^CSV$/ }).click();
    const csv = await readFile(await (await downloadPromise).path(), 'utf8');
    assert.ok(csv.includes(grouping ? '"1,234.50"' : ',1234.50'), csv);
  }
  await page.evaluate(async () => {
    const doc = (await import('/js/core/state.ts')).getActiveDocument();
    (await import('/js/solid/stores/quantitiesStore.js')).setScheduleVisible(false);
    doc.selectedAnnotation = doc.annotations[0]; doc.selectedAnnotations = [doc.annotations[0]];
    (await import('/js/solid/stores/propertiesStore.js')).storeShowProperties(doc.annotations[0]);
  });
  const depth = page.locator('#prop-measurement-section input[data-getal][min="0"][step="1"]');
  for (const text of ['1234.5', '1,234.5']) {
    await depth.fill(text); await depth.press('Tab');
    assert.equal(await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument().annotations[0].measureDepth), 1234.5);
  }
  await choose(page, 'Spanish (Español)', 'es');
  const spain = await page.evaluate(async () => {
    const { state } = await import('/js/core/state.ts'); state.preferences.measureDigitGrouping = true;
    return (await import('/js/core/maat-notatie.js')).formatMaat(1234.5, 'm²', 2);
  });
  assert.equal(spain, '1234,50 m²');
  assert.deepEqual(errors, [], 'geen browserfouten');
  console.log('es-MX: OS detection, real language selection, persistence, Spanish fallback, measurement caption, grouping, CSV download and both number-input forms passed; Spain unchanged.');
} finally { await browser?.close(); await server.close(); await rm(cache, { recursive: true, force: true }); }
