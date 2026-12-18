// #1533: real preferences UI, persistence and keyboard dispatch in Chromium.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-cad-chords-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const start = async () => {
    await page.waitForSelector('#tool-select', { timeout: 120000 });
    await page.evaluate(async () => {
      const { state } = await import('/js/core/state.ts');
      const { openDialog } = await import('/js/bridge.js');
      const { setTool } = await import('/js/tools/manager.js');
      const { createBlankPDF } = await import('/js/pdf/loader.js');
      window.cadTest = { state, setTool, openDialog };
      await createBlankPDF(595, 842, 1);
    });
  };
  const open = async () => {
    await page.evaluate(() => window.cadTest.openDialog('preferences', { tab: 'shortcuts' }));
    await page.locator('.ks-page').waitFor();
  };
  const checkbox = page.locator('.ks-page input[type="checkbox"]');
  const close = async (save) => {
    await page.locator(`.preferences-footer .pref-footer-right .pref-btn-${save ? 'primary' : 'secondary'}`).click();
    await page.locator('.preferences-dialog').waitFor({ state: 'hidden' });
    await page.evaluate(() => document.activeElement?.blur());
  };
  const tool = () => page.evaluate(() => window.cadTest.state.currentTool);
  const reset = () => page.evaluate(() => window.cadTest.setTool('select'));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await start();
  await open();
  assert.equal(await checkbox.isChecked(), false, 'default off');
  await checkbox.check(); await close(false);
  assert.equal(await page.evaluate(() => window.cadTest.state.preferences.enableCadChords), false, 'Cancel discards draft');
  await reset(); await page.keyboard.press('t');
  assert.equal(await tool(), 'textbox', 'T activates immediately without waiting');
  await page.keyboard.press('r'); assert.equal(await tool(), 'textbox', 'TR does not trim while disabled');
  await open(); await checkbox.check(); await close(true);
  assert.equal(await page.evaluate(() => window.cadTest.state.preferences.enableCadChords), true);
  await reset(); await page.keyboard.press('t');
  assert.equal(await tool(), 'select', 'T waits when CAD commands are enabled');
  await page.keyboard.press('r'); assert.equal(await tool(), 'trim');
  await page.reload(); await start(); await open();
  assert.equal(await checkbox.isChecked(), true, 'enabled setting survives reload');
  await checkbox.uncheck(); await close(false); await open();
  assert.equal(await checkbox.isChecked(), true, 'Cancel also preserves enabled setting');
  await checkbox.uncheck(); await close(true);
  // User sequences are stored independently and remain active with CAD disabled.
  await page.evaluate(async () => {
    const { state } = window.cadTest;
    state.preferences.keyboardShortcuts = { 'tool.line': ['D L', 'T T'] };
    (await import('/js/core/preferences.js')).savePreferences();
  });
  await page.reload(); await start();
  assert.equal(await page.evaluate(() => window.cadTest.state.preferences.enableCadChords), false, 'disabled setting survives reload');
  await reset(); await page.keyboard.press('d'); await page.keyboard.press('l');
  assert.equal(await tool(), 'line');
  await reset(); await page.keyboard.press('t'); assert.equal(await tool(), 'select', 'custom T T still reserves T');
  await page.keyboard.press('t'); assert.equal(await tool(), 'line');
  console.log('PASS: default off, immediate T, opt-in TR, Cancel, Save/reload, independent D L and T T.');
} finally {
  await browser?.close(); await server.close(); await rm(cache, { recursive: true, force: true });
}
