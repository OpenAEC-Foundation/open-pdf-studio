// #1544: echte Properties- en Format-invoer via toetsen en zwevende knoppen.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-numeric-step-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await server.listen(); browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  await page.evaluate(async () => {
    await (await import('/js/pdf/loader.js')).createBlankPDF(595, 842, 1);
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { buildAnnotationProps } = await import('/js/tools/annotation-creators.js');
    const doc = getActiveDocument();
    const ann = createAnnotation(buildAnnotationProps('line', 100, 100, 300, 200, {}));
    ann.lineWidth = 0.6; doc.annotations.push(ann); doc.selectedAnnotation = ann; doc.selectedAnnotations = [ann];
    const p = await import('/js/solid/stores/propertiesStore.js'); p.storeShowProperties(ann);
    if (p.collapsedSections().appearance) p.toggleSection('appearance');
    const r = await import('/js/solid/stores/ribbonStore.js'); r.setContextualTabsVisible(true); r.switchToTab('format');
  });
  const properties = page.locator('#prop-appearance-section input[data-getal][data-max="20"]');
  const format = page.locator('#fmt-line-width');
  async function check(field, input, direction, expected, click) {
    await field.fill(input);
    if (click) {
      await field.hover(); await field.focus();
      await page.locator('.numeric-field-controls button').nth(direction > 0 ? 0 : 1).click();
    } else await field.press(direction > 0 ? 'ArrowUp' : 'ArrowDown');
    const actual = await field.evaluate(el => Number(el.value));
    assert.equal(actual, expected, `${input}/${direction}/${click ? 'button' : 'keyboard'}`);
    const saved = await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument().selectedAnnotation.lineWidth);
    assert.equal(saved, expected, 'control change reaches selected annotation');
  }
  for (const language of ['en', 'nl', 'ar']) {
    await page.evaluate(async language => {
      (await import('/js/core/state.ts')).state.preferences.language = language;
      await (await import('/js/i18n/useTranslation.js')).changeLanguage(language);
    }, language);
    for (const click of [false, true]) {
      for (const field of [properties, format]) {
        await check(field, language === 'ar' ? '٠٫٦' : '0,6', 1, 0.7, click);
        await check(field, '0.6', -1, 0.5, click);
      }
      await check(properties, '12.25', 1, 12.26, click);
      await check(properties, '12.25', -1, 12.24, click);
      await check(properties, '5', 1, 6, click);
      await check(properties, '0', -1, 0, click);
      await check(properties, '20', 1, 20, click);
    }
  }
  await page.evaluate(async () => {
    const p = await import('/js/solid/stores/propertiesStore.js'); p.getCurrentAnnotation().locked = true; p.storeShowProperties(p.getCurrentAnnotation());
  });
  assert.equal(await properties.isDisabled(), true);
  assert.deepEqual(errors, []);
  console.log('PASS: Properties and Format 0.6 ±0.1; implicit 12.25 ±0.01 and integer steps; keys/buttons; EN/NL/AR; annotation persistence, bounds and locked state.');
} finally { await browser?.close(); await server.close(); await rm(cache, { recursive: true, force: true }); }
