// Form fields in the real app (#1442):
//  - a field with a standard number format shows the formatted text when it
//    is not being edited and the plain number while it is;
//  - the saved file keeps the number as the value and shows the formatted
//    text in the field's appearance;
//  - a committed edit is one undo step.
//   node scripts/test-form-number-format-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-form-format-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18483, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });

  // A form with one currency field ($, thousands comma, two decimals) and one plain field.
  const pdf = await PDFDocument.create();
  const blad = pdf.addPage([595, 842]);
  const form = pdf.getForm();
  const bedrag = form.createTextField('bedrag');
  bedrag.addToPage(blad, { x: 60, y: 700, width: 200, height: 24 });
  const actie = pdf.context.obj({ S: PDFName.of('JavaScript'), JS: PDFString.of('AFNumber_Format(2, 0, 0, 0, "$", true);') });
  bedrag.acroField.dict.set(PDFName.of('AA'), pdf.context.obj({ F: actie }));
  const naam = form.createTextField('naam');
  naam.addToPage(blad, { x: 60, y: 650, width: 200, height: 24 });
  const bytes = Array.from(await pdf.save());

  await page.evaluate(async (bytes) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { index } = createTab('/formulier.pdf');
    await loadPDF('/formulier.pdf', index, new Uint8Array(bytes));
  }, bytes);
  await page.waitForSelector('.formLayer input[type="text"]', { timeout: 30000 });
  const velden = page.locator('.formLayer input[type="text"]');
  assert.equal(await velden.count(), 2, 'both fields are on the page');
  // The order in the layer is not fixed: find each field by its name.
  const veld = (n) => page.locator(`.formLayer input[type="text"][name="${n}"]`);
  assert.equal(await veld('bedrag').count(), 1, 'the amount field is found by name');

  // ── Typing a number: plain while editing, formatted after leaving ──
  await veld('bedrag').click();
  await page.keyboard.type('1234');
  assert.equal(await veld('bedrag').inputValue(), '1234', 'the plain number while the field has the focus');
  await veld('naam').click();
  await page.waitForTimeout(200);
  assert.equal(await veld('bedrag').inputValue(), '$1,234.00', 'the formatted text after leaving the field');
  await veld('bedrag').click();
  await page.waitForTimeout(150);
  assert.equal(await veld('bedrag').inputValue(), '1234', 'the plain number again when editing');
  await veld('naam').click();
  await page.keyboard.type('Jansen');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(200);
  assert.equal(await veld('naam').inputValue(), 'Jansen', 'a field without a format stays as typed');

  // ── The saved file: value is the number, the appearance shows the format ──
  const opgeslagen = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { bouwMomentopname } = await import('/js/pdf/saver.js');
    return Array.from(await bouwMomentopname(getActiveDocument()));
  });
  const terug = await PDFDocument.load(new Uint8Array(opgeslagen));
  const f = terug.getForm().getTextField('bedrag');
  assert.equal(f.getText(), '1234', 'the saved value is the number');
  const widget = f.acroField.getWidgets()[0];
  const stroom = widget.getNormalAppearance ? null : null;
  const ap = widget.dict.lookup(PDFName.of('AP')).lookup(PDFName.of('N'));
  const { decodePDFRawStream } = await import('pdf-lib');
  const inhoud = Buffer.from(decodePDFRawStream(ap).decode()).toString('latin1');
  void stroom;
  // The text is written as one or more strings; take out the PDF string syntax.
  const tekst = [...inhoud.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj|<([0-9A-Fa-f]+)>\s*Tj/g)]
    .map((m) => (m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : Buffer.from(m[2], 'hex').toString('latin1'))).join('');
  assert.equal(tekst, '$1,234.00', `the appearance shows the formatted text (stream: ${inhoud.slice(0, 200)})`);
  assert.equal(terug.getForm().getTextField('naam').getText(), 'Jansen', 'the plain field is saved as typed');

  // ── Undo: one step per committed edit ──
  const ongedaan = async () => page.evaluate(async () => {
    const m = await import('/js/core/undo-manager.js');
    await (m.undo ? m.undo() : m.undoManager.undo());
  });
  await ongedaan();
  await page.waitForTimeout(200);
  assert.equal(await veld('naam').inputValue(), '', 'undo takes back the last field edit');
  assert.equal(await veld('bedrag').inputValue(), '$1,234.00', 'and leaves the edit before it');
  await ongedaan();
  await page.waitForTimeout(200);
  assert.equal(await veld('bedrag').inputValue(), '', 'a second undo takes back the first edit');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: number format in a form field on screen and in the saved file, and undo per edit');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
