// #1551/#1552: real Properties defaults, creation and checkbox label layout.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-area-perimeter-'));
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
    const { state, getActiveDocument } = await import('/js/core/state.ts');
    getActiveDocument().measureScale = { pixelsPerUnit: 1, unit: 'mm' };
    state.preferences.measureAreaShowPerimeter = true;
    const p = await import('/js/solid/stores/propertiesStore.js');
    await p.showToolDefaults('measureArea');
    if (p.collapsedSections().measurement) p.toggleSection('measurement');
  });
  for (const language of ['en', 'nl', 'ar']) {
    const text = await page.evaluate(async language => {
      const i18n = (await import('/js/i18n/config.js')).default;
      (await import('/js/core/state.ts')).state.preferences.language = language;
      await (await import('/js/i18n/useTranslation.js')).changeLanguage(language);
      return i18n.t('properties:measurement.showPerimeter');
    }, language);
    const label = page.locator('#prop-measurement-section label').filter({ hasText: text });
    for (const width of [300, 200]) {
      await page.evaluate(width => document.documentElement.style.setProperty('--properties-panel-width', `${width}px`), width);
      await page.waitForTimeout(100);
      const m = await label.evaluate(label => {
        const row = label.parentElement.getBoundingClientRect(), walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT), rects = [];
        for (let n; (n = walker.nextNode());) {
          if (!n.textContent.trim()) continue;
          const range = document.createRange(); range.selectNodeContents(n); rects.push(...range.getClientRects());
        }
        return { lines: new Set(rects.map(r => Math.round(r.top))).size,
          inside: rects.every(r => r.left >= row.left - 1 && r.right <= row.right + 1) };
      });
      if (language === 'en' && width === 300 && process.env.OPDS_PERIMETER_SCREENSHOT) {
        await page.locator('#prop-measurement-section').screenshot({ path: process.env.OPDS_PERIMETER_SCREENSHOT });
      }
      assert.ok(m.inside, `${language}/${width}: label stays inside panel`);
      if (width === 300) assert.ok(m.lines <= 2, `${language}: perimeter label occupies ${m.lines} lines`);
    }
  }
  const checkbox = page.locator('#prop-measure-show-perimeter');
  assert.equal(await checkbox.isChecked(), true, 'initial tool choice follows preference');
  for (const choice of [false, true, false]) {
    await checkbox.setChecked(choice);
    await page.waitForFunction(async choice => (await import('/js/core/state.ts')).state.preferences.measureAreaShowPerimeter === choice, choice);
    const result = await page.evaluate(async () => {
      const { getActiveDocument } = await import('/js/core/state.ts'); const doc = getActiveDocument();
      const ann = (await import('/js/tools/annotation-creators.js')).createMeasureAreaAnnotation([
        { x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 200 }, { x: 100, y: 200 },
      ]);
      doc.annotations.push(ann); doc.selectedAnnotation = ann; doc.selectedAnnotations = [ann];
      (await import('/js/solid/stores/propertiesStore.js')).storeShowProperties(ann);
      const label = (await import('/js/annotations/vlak-label.js')).vlakLabelTekst(ann);
      return { shown: ann.measureShowPerimeter === true, label, value: ann.measureValue };
    });
    assert.equal(result.shown, choice); assert.ok(result.value > 0);
    assert.equal(await checkbox.isChecked(), choice, 'new selection checkbox agrees');
    assert.equal(result.label.includes(' · P '), choice, 'perimeter appears in label only when enabled');
    await page.evaluate(async () => {
      const doc = (await import('/js/core/state.ts')).getActiveDocument();
      doc.selectedAnnotation = null; doc.selectedAnnotations = [];
      await (await import('/js/solid/stores/propertiesStore.js')).showToolDefaults('measureArea');
    });
    assert.equal(await checkbox.isChecked(), choice, 'reselected tool remembers choice');
  }
  await checkbox.locator('..').click(); assert.equal(await checkbox.isChecked(), true);
  await checkbox.focus(); await page.keyboard.press('Space'); assert.equal(await checkbox.isChecked(), false);
  await page.evaluate(async () => {
    const p = await import('/js/solid/stores/propertiesStore.js');
    p.getCurrentAnnotation().locked = true; p.storeShowProperties(p.getCurrentAnnotation());
  });
  assert.equal(await checkbox.isDisabled(), true); assert.deepEqual(errors, []);
  console.log('PASS: perimeter tool defaults off/on, created area labels and selection, reselection, EN/NL/AR layout, label click, keyboard and locked state.');
} finally { await browser?.close(); await server.close(); await rm(cache, { recursive: true, force: true }); }
