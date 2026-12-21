// #1539: native zoom list and custom sharpening list use the same typography.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-pref-font-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await server.listen(); browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1100 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  await page.evaluate(async () => {
    await (await import('/js/i18n/useTranslation.js')).changeLanguage('en');
    (await import('/js/core/preferences.js')).showPreferencesDialog('pageDisplay');
  });
  const zoom = page.locator('#pref-initial-zoom');
  const rendering = page.locator('.pref-fieldset').filter({ has: zoom });
  const sharpening = rendering.locator('.pref-select-display');
  for (const scale of [100, 150, 200]) {
    await page.evaluate(async scale => (await import('/js/core/ui-scale.js')).pasUiSchaalToe(scale), scale);
    const fonts = await rendering.evaluate(el => {
      const style = selector => { const s = getComputedStyle(el.querySelector(selector)); return { size: s.fontSize, family: s.fontFamily }; };
      return { native: style('select'), option: style('select option'), custom: style('.pref-select-display'), label: style('label') };
    });
    console.log('Typography', scale, JSON.stringify(fonts));
    assert.deepEqual(fonts.native, fonts.custom, 'native and custom dropdowns match');
    assert.deepEqual(fonts.option, fonts.custom, 'native choices match');
    assert.deepEqual(fonts.label, fonts.custom, 'controls match dialog labels');
    await sharpening.click();
    const customOption = page.locator('.pref-combo-dropdown.show .pref-combo-option').first();
    // Options can be replaced during the reactive preference update.
    const optionSize = await page.waitForFunction(() => {
      const el = document.querySelector('.pref-combo-dropdown.show .pref-combo-option');
      return el?.isConnected && el.getClientRects().length && getComputedStyle(el).fontSize;
    });
    assert.equal(await optionSize.jsonValue(), fonts.native.size);
    await customOption.dispatchEvent('mousedown');
  }
  await page.evaluate(async () => (await import('/js/core/ui-scale.js')).pasUiSchaalToe(100));
  await zoom.selectOption('percent');
  await page.locator('#pref-initial-zoom-percent').fill('125');
  await page.locator('#pref-initial-zoom-percent').press('Tab');
  await sharpening.click();
  await page.locator('.pref-combo-dropdown.show .pref-combo-option').nth(3).dispatchEvent('mousedown');
  await page.locator('.preferences-footer .pref-btn-primary').click();
  assert.deepEqual(await page.evaluate(async () => {
    const { state } = await import('/js/core/state.ts'); return { zoom: state.preferences.initialZoom, sharpen: state.preferences.pageSharpen };
  }), { zoom: 125, sharpen: 3 });
  await page.evaluate(async () => (await import('/js/core/preferences.js')).showPreferencesDialog('pageDisplay'));
  assert.equal(await zoom.inputValue(), 'percent');
  assert.equal(await page.locator('#pref-initial-zoom-percent').inputValue(), '125');
  await zoom.selectOption('page');
  await page.locator('.preferences-footer .pref-btn-secondary').last().click();
  assert.equal(await page.evaluate(async () => (await import('/js/core/state.ts')).state.preferences.initialZoom), 125, 'Cancel keeps saved zoom');
  assert.deepEqual(errors, []);
  console.log('PASS: native/custom Preferences dropdowns and options match at 100/150/200%; settings save, reopen and cancel unchanged.');
} finally { await browser?.close(); await server.close(); await rm(cache, { recursive: true, force: true }); }
