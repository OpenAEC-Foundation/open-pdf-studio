// Exercise the real document strip and close path. Stub only desktop services.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const cacheDir = await mkdtemp(path.join(tmpdir(), 'opds-drop-'));
const server = await createServer({ root, cacheDir, logLevel: 'error', server: { host: '127.0.0.1', port: 18496, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 1.5 });
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port);
  await page.waitForSelector('#document-tabs', { timeout: 120000 });
  await page.evaluate(async () => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    createTab('/sheet.pdf');
    window.calls = [];
    window.__TAURI__ = {
      window: { getCurrentWindow: () => ({ innerPosition: async () => ({ x: 100, y: -200 }) }) },
      core: { invoke: async (cmd, args) => {
        if (['tab_drop_target', 'tab_drag_preview', 'spawn_window_with_pdf'].includes(cmd)) window.calls.push({ cmd, args });
        return null;
      } },
    };
  });
  const tab = page.locator('#document-tabs .document-tab').first();
  const start = await tab.boundingBox();
  async function drag() {
    await page.mouse.move(start.x + 12, start.y + 10);
    await page.mouse.down();
    await page.mouse.move(-300, 240);
  }
  const previewStates = () => page.evaluate(() => window.calls.filter(c => c.cmd === 'tab_drag_preview').map(c => c.args.visible));
  await drag();
  assert.deepEqual(await previewStates(), [true]);
  await page.mouse.move(start.x + 12, start.y + 10);
  assert.deepEqual(await previewStates(), [true, false]);
  await page.mouse.move(-200, 200);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.deepEqual(await previewStates(), [true, false, true, false]);
  assert.equal(await tab.count(), 1);
  await page.evaluate(() => { window.calls.length = 0; });
  await drag();
  await page.mouse.up();
  await page.waitForFunction(() => window.calls.some(x => x.cmd === 'spawn_window_with_pdf'), null, { timeout: 5000 });
  const calls = await page.evaluate(() => window.calls);
  const spawn = calls.filter(x => x.cmd === 'spawn_window_with_pdf');
  assert.deepEqual(spawn.map(x => x.args), [{ pdfPath: '/sheet.pdf', dropPoint: [-350, 160] }]);
  assert.deepEqual(calls.filter(x => x.cmd === 'tab_drag_preview').map(x => x.args.visible), [true, false]);
  console.log('PASS: physical release point, preview lifecycle, one detached process');
} finally {
  await browser?.close();
  await server.close();
  await rm(cacheDir, { recursive: true, force: true });
}
