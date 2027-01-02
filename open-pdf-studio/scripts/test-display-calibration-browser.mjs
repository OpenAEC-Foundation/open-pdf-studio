// #1741: keep the scale shown in Page Display and the saved calibration in sync.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-display-calibration-'));
const server = await createServer({
  root, cacheDir: cache, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1.25 });
  const session = await page.context().newCDPSession(page);
  const moveTo = deviceScaleFactor => session.send('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 900, deviceScaleFactor, mobile: false,
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  await page.evaluate(async () => {
    await (await import('/js/i18n/useTranslation.js')).changeLanguage('en');
    const { state } = await import('/js/core/state.ts');
    state.preferences.screenCalibration = { '1.25': 93, '2': 115 };
    (await import('/js/core/preferences.js')).showPreferencesDialog('pageDisplay');
  });
  const group = page.locator('.pref-fieldset').filter({ has: page.locator('#pref-zoom-dpi') });
  const status = group.getByRole('status');
  const buttons = group.locator('.pref-inline-buttons button');
  const remove = buttons.last();
  await status.filter({ hasText: /125%.*93/ }).waitFor();
  assert.match(await group.innerText(), /110.*96/);
  await moveTo(2);
  await status.filter({ hasText: /200%.*115/ }).waitFor();
  await buttons.first().click();
  const dialog = page.locator('.screen-calibration-dialog');
  await dialog.locator('.screen-cal-number').first().fill('122');
  await dialog.locator('.screen-cal-number').first().press('Tab');
  await moveTo(1.5);
  await status.filter({ hasText: /150%/ }).waitFor();
  await dialog.locator('.pref-footer-right .pref-btn-primary').click();
  assert.ok(await remove.isDisabled(), 'no calibration at 150%');
  await moveTo(2);
  await status.filter({ hasText: /200%.*122/ }).waitFor();
  await remove.click();
  assert.ok(await remove.isDisabled());
  await moveTo(1.25);
  await status.filter({ hasText: /125%.*93/ }).waitFor();
  assert.deepEqual(errors, []);
  console.log('Display calibration follows scale changes and edits the displayed scale.');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
