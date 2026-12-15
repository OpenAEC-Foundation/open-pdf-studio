// The frame of the app never scrolls (#1389, #1449): switching to the
// continuous view scrolls a page into view, and that also moved the outer
// frame, which has no scrollbar to move it back. The top of the title bar then
// stayed cut off until the document was closed.
//   node scripts/test-app-frame-scroll-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-app-frame-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18510, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1090, height: 611 }, locale: 'en-US' });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 12; i++) pdf.addPage([595, 842]);
  const bytes = Array.from(await pdf.save());
  await page.evaluate(async (b) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { index } = createTab('/kader.pdf');
    await loadPDF('/kader.pdf', index, new Uint8Array(b));
    // Something that sticks out below the frame, as a status bar button with
    // its text on two lines did: that is the room the frame can scroll.
    const uitsteeksel = document.createElement('div');
    uitsteeksel.style.cssText = 'position:absolute;left:0;bottom:-12px;width:10px;height:12px';
    const kader = document.querySelector('#app-root');
    kader.style.position = 'relative';
    kader.appendChild(uitsteeksel);
  }, bytes);
  await page.waitForTimeout(800);
  const stand = () => page.evaluate(() => ({
    top: document.querySelector('.title-bar').getBoundingClientRect().top,
    kader: document.querySelector('#app-root').scrollTop, body: document.body.scrollTop, html: document.documentElement.scrollTop,
  }));
  const recht = { top: 0, kader: 0, body: 0, html: 0 };
  assert.deepEqual(await stand(), recht, 'the frame starts in place');
  for (const modus of ['continuous', 'single', 'continuous']) {
    await page.evaluate(async (m) => (await import('/js/pdf/renderer.js')).setViewMode(m), modus);
    await page.waitForTimeout(900);
    assert.deepEqual(await stand(), recht, `the frame stays in place in the ${modus} view`);
  }
  await page.evaluate(async () => (await import('/js/pdf/renderer.js')).goToPage(11));
  await page.waitForTimeout(900);
  assert.deepEqual(await stand(), recht, 'the frame stays in place when a page is scrolled into view');
  const pagina = await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument().currentPage);
  assert.equal(pagina, 11, 'the page itself still scrolls into view');
  console.log('OK: the title bar stays in place when the view scrolls');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
