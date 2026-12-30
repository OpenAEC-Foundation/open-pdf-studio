// Reproduce #1666 with horizontally condensed drawing labels, without user files.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-text-width-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error',
  server: { host: '127.0.0.1', port: 18374, strictPort: false, hmr: false } });
let browser;
try {
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([600, 800]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  sheet.node.setFontDictionary(PDFName.of('F1'), font.ref);
  sheet.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.flateStream(
    'q BT /F1 22 Tf 60 Tz 75 650 Td (Width 200 DD) Tj ET Q\n')));
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/', { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  await page.evaluate(async bytes => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    await loadPDF('Width.pdf', createTab('Width.pdf').index, new Uint8Array(bytes));
    const { state, getActiveDocument } = await import('/js/core/state.ts');
    window.doc = getActiveDocument();
    window.tool = await import('/js/tools/text-edit-tool.js');
    state.currentTool = 'editText';
    tool.activateEditTextTool();
  }, [...await pdf.save()]);
  const source = page.locator('.textLayer span[data-pdf-transform]').filter({ hasText: 'Width 200 DD' }).first();
  await source.waitFor({ state: 'attached' });
  const before = await source.evaluate(el => {
    const width = el.getBoundingClientRect().width;
    el.click();
    return { width, matrix: el.dataset.pdfTransform };
  });
  const row = page.locator('.pdf-text-editor > div').first();
  const width = () => row.evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect().width;
  });
  const editing = await width();
  console.log({ before, editing });
  assert.ok(Math.abs(editing - before.width) < 2, 'opening the editor must preserve the horizontal scale');
  await page.keyboard.press('End');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('E');
  await page.evaluate(() => tool.rondActievePdfTekstBewerkingAf());
  const record = await page.evaluate(() => doc.textEdits.at(-1));
  assert.equal(record.newText, 'Width 200 DE');
  assert.ok(Math.abs(record.lineScaleX[0] - 0.6) < 1e-6);
  await page.evaluate(() => tool.startTextEditEditing(doc.textEdits.at(-1), 1, document.getElementById('pdf-canvas') || document.querySelector('canvas.pdf-canvas')));
  assert.ok(Math.abs(await width() - editing) < 3, 'reopening should keep the condensed line');
  console.log('PASS horizontal scaling on edit, commit and reopen');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
