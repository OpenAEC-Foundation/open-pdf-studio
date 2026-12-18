// #1512: the real preferences checkbox must persist both choices and control
// markup creation. Run in an isolated browser; never touch a user's session.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const cache = await mkdtemp(path.join(tmpdir(), 'opds-markup-preference-'));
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
  const open = async () => {
    await page.evaluate(async () => (await import('/js/core/preferences.js')).showPreferencesDialog('behavior'));
    await page.locator('.preferences-content').waitFor();
  };
  const box = page.getByLabel('Auto-scale markups', { exact: true });
  const save = async () => {
    await page.locator('.pref-btn-primary').click();
    await page.locator('.preferences-content').waitFor({ state: 'detached' });
  };
  const saved = () => page.evaluate(async () => {
    const { leesOpslag, VOORKEUREN_NAAM } = await import('/js/core/opslag.js');
    return JSON.parse(leesOpslag(VOORKEUREN_NAAM)).dynamicMarkupScaling;
  });
  await open();
  assert.equal(await box.isChecked(), true, 'default matches the existing on-by-default tool behavior');
  for (const enabled of [false, true, false]) {
    await box.setChecked(enabled);
    await save();
    assert.equal(await saved(), enabled, 'Save writes the key read by the tool');
    await open();
    assert.equal(await box.isChecked(), enabled, 'reopening restores the saved checkbox');
  }
  // Cancel must discard the draft value.
  await box.check();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await open();
  assert.equal(await box.isChecked(), false);
  await save();
  await page.reload();
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  await open();
  assert.equal(await box.isChecked(), false, 'saved off survives a fresh app load');
  // Reset restores the default in the dialog; only Save commits it.
  page.once('dialog', d => d.accept());
  await page.getByRole('button', { name: 'Reset to Defaults', exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('.pref-checkbox-label')]
    .find(el => el.textContent.includes('Auto-scale markups'))?.querySelector('input')?.checked);
  assert.equal(await saved(), false, 'Reset does not save before confirmation with Save');
  await save();
  assert.equal(await saved(), true);
  assert.deepEqual(errors, []);
  console.log('PASS default, on/off Save/reopen, Cancel, reload and Reset/Save');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
