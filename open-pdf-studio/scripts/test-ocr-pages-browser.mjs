// #1698: real dialog and OCR orchestration, with only the native engine stubbed.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const cacheDir = await mkdtemp(path.join(tmpdir(), 'opds-ocr-pages-'));
const server = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)), cacheDir, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    await (await import('/js/pdf/loader.js')).createBlankPDF(600, 650, 5);
    const doc = getActiveDocument();
    doc.filePath = 'synthetic.pdf';
    doc.currentPage = 4;
    window.calls = [];
    (await import('/js/pdf/ocr-engines.js'))._zetOcrHost({
      ingebouwd: async ({ pageIndex }) => {
        window.calls.push(pageIndex + 1);
        return [{ text: 'word', left: 1, top: 2, width: 23, height: 11, confidence: 92 }];
      },
    });
    window.doc = doc;
    const { openDialog } = await import('/js/solid/stores/dialogStore.js');
    window.showOcr = () => openDialog('ocr-language', { totalPages: doc.pdfDoc.numPages });
    window.showOcr();
  });

  const select = page.locator('.crop-margins-form select').first();
  const run = page.locator('.crop-margins-footer .pref-btn-primary');
  await select.selectOption('current');
  // Change pages in the same task, before the lazy import resolves.
  await run.evaluate(button => { button.click(); window.doc.currentPage = 2; });
  await page.waitForFunction(() => Object.keys(window.doc.ocrResults).length > 0);
  assert.deepEqual(await page.evaluate(() => window.calls), [4]);

  await page.evaluate(async () => {
    const thumbs = await import('/js/solid/stores/panels/thumbnailStore.js');
    thumbs.selectPage(2);
    thumbs.togglePageSelection(3);
    thumbs.togglePageSelection(5);
    window.showOcr();
  });
  await select.selectOption('range');
  const field = page.locator('#ocr-pages');
  assert.equal((await field.inputValue()).replaceAll(' ', ''), '2-3,5');
  for (const bad of ['', '0', '2,,4', '1-6', '2,no', '7']) {
    await field.fill(bad);
    assert.ok(await run.isDisabled(), bad);
  }
  await field.fill('5, 2-3, 3');
  await run.click();
  await page.waitForFunction(() => window.doc.ocrResults[5]);
  const result = await page.evaluate(() => ({
    calls: window.calls, pages: Object.keys(window.doc.ocrResults), current: window.doc.currentPage,
  }));
  assert.deepEqual(result, { calls: [4, 2, 3, 5], pages: ['2', '3', '4', '5'], current: 2 });
} finally {
  await browser?.close();
  await server.close();
  await rm(cacheDir, { recursive: true, force: true });
}
