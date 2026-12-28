// New markups sized to the sheet (#1652): the option in Preferences, and then
// with the mouse a dimension and an arrow on a sheet with printed dimensions
// and on a larger sheet without them.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const cache = await mkdtemp(path.join(tmpdir(), 'opds-sheet-size-'));
const vrij = process.env.OPDS_TEST_FREE_PORT === '1';
const server = await createServer({ cacheDir: cache, server: { host: '127.0.0.1', port: vrij ? 0 : 3209, strictPort: !vrij, hmr: false } });
await server.listen();
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1300, height: 800 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(server.resolvedUrls.local[0], { timeout: 120000 });
  await page.waitForSelector('#document-tabs', { timeout: 120000 });

  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const klein = pdf.addPage([17 * 72, 11 * 72]);
  ['34"', '7 9/16"', '2\'-10 1/16"', '12\'-0"'].forEach((t, i) => klein.drawText(t, { x: 60 + i * 90, y: 60, size: 6.5, font }));
  for (let i = 0; i < 9; i++) klein.drawText('36"', { x: 60 + i * 60, y: 700, size: 10, font });
  pdf.addPage([36 * 72, 24 * 72]);
  await page.evaluate(async bytes => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const tab = createTab('/sheet-size.pdf');
    await loadPDF('/sheet-size.pdf', tab.index, new Uint8Array(bytes));
    await getActiveDocument()._annotationCompletion;
  }, Array.from(await pdf.save()));

  // The option, with its size field that follows it.
  await page.evaluate(async () => {
    await (await import('/js/i18n/useTranslation.js')).changeLanguage('en');
    (await import('/js/core/state.ts')).state.preferences.language = 'en';
  });
  await page.evaluate(async () => (await import('/js/core/preferences.js')).showPreferencesDialog('behavior'));
  const vink = page.locator('label', { hasText: 'Size new markups to match the sheet' }).locator('input');
  await vink.waitFor({ timeout: 15000 });
  assert.equal(await vink.isChecked(), false, 'off by default');
  const maatVeld = page.locator('.pref-row', { hasText: 'Overall size of new markups' }).locator('input');
  assert.equal(await maatVeld.isDisabled(), true);
  await vink.check();
  assert.equal(await maatVeld.isDisabled(), false);
  assert.equal(await maatVeld.inputValue(), '100');
  await page.locator('.pref-btn-primary').click();
  await page.locator('.preferences-content').waitFor({ state: 'detached' });
  await page.evaluate(async () => {
    const { state } = await import('/js/core/state.ts');
    if (state.preferences.matchSheetSize !== true) throw new Error('Save did not store the option');
    Object.assign(state.preferences, { enableObjectSnap: false, enableGridSnap: false, autoSelectAfterCreate: false });
    Object.assign(state.preferences, { arrowHeadSize: 10, measureDistFontSize: 5 });
  });

  const teken = async (tool, punten) => {
    const voor = await page.evaluate(async (t) => {
      const { getActiveDocument } = await import('/js/core/state.ts');
      const { setTool } = await import('/js/tools/manager.js');
      setTool(t);
      const { bereidBladmaatVoor } = await import('/js/annotations/bladmaat-app.js');
      await bereidBladmaatVoor().klaar;
      return getActiveDocument().annotations.length;
    }, tool);
    const vak = await page.evaluate(async () => {
      const r = document.getElementById('annotation-canvas').getBoundingClientRect();
      const h = document.querySelector('.main-view').getBoundingClientRect();
      return { x: Math.max(r.x, h.x), y: Math.max(r.y, h.y) };
    });
    const p = punten.map(([x, y]) => [vak.x + x, vak.y + y]);
    for (const q of p) { await page.mouse.move(...q); await page.mouse.click(...q); }
    for (let poging = 0; poging < 50; poging++) {
      const a = await page.evaluate(async (n) => {
        const a = (await import('/js/core/state.ts')).getActiveDocument().annotations[n];
        return a ? { type: a.type, page: a.page, fontSize: a.fontSize, headSize: a.headSize, lineWidth: a.lineWidth } : null;
      }, voor);
      if (a) return a;
      await page.waitForTimeout(100);
    }
    throw new Error(`${tool} was not drawn`);
  };
  const maatpunten = [[60, 60], [220, 60], [220, 90]];
  const maat1 = await teken('measureDistance', maatpunten);
  const pijl1 = await teken('arrow', [[60, 140], [220, 140]]);
  assert.deepEqual([maat1.type, maat1.fontSize, maat1.headSize], ['measureDistance', 6.5, 6.5], 'as high as the printed dimensions');
  assert.deepEqual([pijl1.type, pijl1.headSize], ['arrow', 10], 'the 6.5 pt reference sheet keeps the configured arrow size');

  // Changing the dimension style alone must not resize new arrows (#1670).
  await page.evaluate(async () => {
    (await import('/js/core/state.ts')).state.preferences.measureDistFontSize = 8;
  });
  const pijlAnderFont = await teken('arrow', [[60, 190], [220, 190]]);
  assert.equal(pijlAnderFont.headSize, pijl1.headSize, 'arrow size is independent of the dimension font');

  await page.evaluate(async () => (await import('/js/pdf/renderer.js')).goToPage(2));
  await page.waitForTimeout(500);
  const maat2 = await teken('measureDistance', maatpunten);
  assert.deepEqual([maat2.page, maat2.fontSize, maat2.headSize], [2, 9, 9], 'the larger sheet without dimensions goes by the paper');
  const pijl2 = await teken('arrow', [[60, 140], [220, 140]]);
  assert.deepEqual([pijl2.page, pijl2.headSize], [2, 13.8], 'the larger sheet scales the arrow by 9 / 6.5');
  const eerste = await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument().annotations[0].fontSize);
  assert.equal(eerste, 6.5, 'an existing markup is not changed');

  assert.deepEqual(errors, []);
  console.log('PASS: new markups take their size from the sheet they are drawn on');
} catch (e) { console.error(e); await browser.contexts()[0]?.pages()[0]?.screenshot({ path: process.env.OPDS_SHOT || path.join(tmpdir(), 'sheet-size-failure.png') }).catch(() => {}); process.exitCode = 1; } finally {
  await browser.close(); await Promise.race([server.close(), new Promise(r => setTimeout(r, 2000))]); await rm(cache, { recursive: true, force: true });
}
process.exit(process.exitCode || 0);
