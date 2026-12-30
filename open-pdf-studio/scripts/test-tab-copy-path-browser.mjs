// Exercise the real tab context menu with an isolated clipboard and no native file IO.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-tab-path-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error',
  server: { host: '127.0.0.1', port: 18373, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('opds:pdfEditorPreferences', JSON.stringify({ language: 'en' })));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  const network = String.raw`\\server\Équipe A\Façade 2.pdf`;
  const local = String.raw`C:\Plans\Étage 1.pdf`;
  await page.evaluate(async ([network, local]) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { state } = await import('/js/core/state.ts');
    const tabs = [network, local, '/tmp/new.pdf', '__memory__42', '/tmp/work.pdf', '/tmp/decrypted.pdf'];
    const docs = tabs.map(p => state.documents[createTab(p, false).index]);
    docs[2].isUntitled = true;
    docs[4].saveTargetPath = network;
    docs[4]._renderTemp = true;
    docs[5].originalFilePath = local;
    state.activeDocumentIndex = 1;
    window.__TAURI__ = { os: { type: () => 'windows' } };
    window.copiedPaths = [];
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async text => window.copiedPaths.push(text),
    } });
  }, [network, local]);
  const menu = page.locator('.document-tab-ctxmenu');
  const copy = menu.locator('[data-cmd="menu:tab.copyFilePath"]');
  for (const [i, expected] of [network, local, null, null, network, local].entries()) {
    await page.locator(`.document-tab[data-index="${i}"] .document-tab-title`).click({ button: 'right' });
    await menu.waitFor();
    assert.equal(await copy.count(), expected ? 1 : 0, 'path command on tab ' + i);
    if (expected) {
      assert.equal(await copy.innerText(), 'Copy File Path');
      assert.equal(await copy.evaluate(el => el.previousElementSibling.innerText), 'Show in Explorer');
      await copy.click();
      assert.equal(await page.evaluate(() => window.copiedPaths.at(-1)), expected);
      await menu.waitFor({ state: 'hidden' });
    } else await page.keyboard.press('Escape');
    assert.equal(await page.locator('.document-tab.active').getAttribute('data-index'), '1');
  }
  assert.deepEqual(await page.evaluate(() => window.copiedPaths), [network, local, network, local]);
  // Some desktop webviews deny the modern API. Check the fallback selection
  // without writing to the system clipboard or leaving an editor in the DOM.
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw new Error('denied'); };
    document.execCommand = cmd => {
      if (cmd !== 'copy') return false;
      const el = document.activeElement;
      window.selectedPath = el.value.slice(el.selectionStart, el.selectionEnd);
      return true;
    };
  });
  const editors = await page.locator('textarea').count();
  await page.locator('.document-tab[data-index="0"] .document-tab-title').click({ button: 'right' });
  await copy.click();
  assert.equal(await page.evaluate(() => window.selectedPath), network);
  assert.equal(await page.locator('textarea').count(), editors);
  assert.deepEqual(errors.filter(e => !e.startsWith('WebSocket closed without opened')), []);
  console.log('PASS: clicked tab, paths, working copies, unsaved tabs and active tab');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
