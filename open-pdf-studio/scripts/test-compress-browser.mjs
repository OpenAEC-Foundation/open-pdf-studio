// #1738: the raster options select the resolutions actually used by compressPDF.
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as createSocket } from 'node:net';

const cacheDir = await mkdtemp(join(tmpdir(), 'opds-compress-'));
let server, browser;
try {
  const host = '127.0.0.1';
  const port = await new Promise((resolve, reject) => {
    const socket = createSocket().on('error', reject).listen(0, host, () => {
      const { port } = socket.address();
      socket.close(() => resolve(port));
    });
  });
  server = await createServer({ cacheDir, logLevel: 'error', server: { host, hmr: false, port } });
  await server.listen();
  browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(server.resolvedUrls.local[0], { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  await page.evaluate(async () => {
    await (await import('/js/pdf/loader.js')).createBlankPDF(72, 144, 1);
    (await import('/js/solid/stores/dialogStore.js')).openDialog('compress');
  });
  const selects = page.locator('.crop-margins-dialog select');
  const mode = selects.first();
  const quality = selects.nth(1);
  assert.equal(await quality.inputValue(), 'medium');
  const options = await quality.locator('option').evaluateAll(async (items) => {
    const { COMPRESS_PRESETS } = await import('/js/pdf/compress.js');
    return items.map(({ value, textContent }) => {
      const { dpi, quality } = COMPRESS_PRESETS[value];
      return [dpi, quality, textContent.endsWith(dpi + ' DPI')];
    });
  });
  assert.deepEqual(options, [[100, 0.55, true], [150, 0.72, true], [200, 0.85, true], [300, 0.85, true]]);
  await quality.selectOption('print');
  await mode.selectOption('lossless');
  assert.equal(await selects.count(), 1);
  await mode.selectOption('raster');
  assert.equal(await quality.inputValue(), 'print');
  // Only the save dialog and the filesystem are mocked. Check the actual
  // embedded image and the physical page size after clicking Compress.
  await page.evaluate(() => {
    window.__opdsUitvoerMotor = 'pdfjs';
    window.__TAURI__ = {
      dialog: { save: async () => 'compressed.pdf' },
      fs: { writeFile: async (_, data) => { window.savedPdf = Array.from(data); } },
    };
  });
  await page.locator('.crop-margins-dialog .pref-btn-primary').click();
  await page.waitForFunction(() => window.savedPdf);
  const pdf = await PDFDocument.load(Uint8Array.from(await page.evaluate(() => window.savedPdf)));
  const [sheet] = pdf.getPages();
  assert.deepEqual(sheet.getSize(), { width: 72, height: 144 });
  const [[, ref]] = sheet.node.Resources().lookup(pdf.context.obj('XObject')).entries();
  const image = pdf.context.lookup(ref);
  assert.deepEqual(['Width', 'Height'].map(k => image.dict.lookup(pdf.context.obj(k)).asNumber()), [300, 600]);
  console.log('OK: 100/150/200/300 DPI, default 150, lossless has no DPI setting, raster choice retained');
} finally {
  await browser?.close();
  await server?.close();
  await rm(cacheDir, { recursive: true, force: true });
}
