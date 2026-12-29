// Vanuit de appmap: node scripts/test-meerkeuze-ongedaan-browser.mjs
// Een echte PDF.js-lijst en de documentgeschiedenis, zonder bestanden te openen.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { PDFDocument } from 'pdf-lib';
import { createServer } from 'vite';

const pdf = await PDFDocument.create();
const blad = pdf.addPage([600, 650]);
const lijst = pdf.getForm().createOptionList('Keuze');
lijst.setOptions(['A', 'B', 'C']);
lijst.enableMultiselect();
lijst.select(['A', 'C']);
lijst.addToPage(blad, { x: 50, y: 350, width: 200, height: 100 });

const server = await createServer({
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector('#tool-select', { timeout: 90000 });
  await page.evaluate(async bytes => {
    const { createBlankPDF } = await import('/js/pdf/loader.js');
    await createBlankPDF(600, 650, 1, bytes);
  }, Array.from(await pdf.save()));

  const vak = page.locator('.formLayer select[multiple]');
  const selectie = () => vak.evaluate(el => Array.from(el.selectedOptions, o => o.value));
  const opgeslagen = async () => {
    const bytes = await page.evaluate(async () => {
      const { getActiveDocument } = await import('/js/core/state.ts');
      const { bouwMomentopname } = await import('/js/pdf/saver.js');
      return Array.from(await bouwMomentopname(getActiveDocument()));
    });
    const kopie = await PDFDocument.load(Uint8Array.from(bytes));
    return kopie.getForm().getOptionList('Keuze').getSelected();
  };
  const stappen = () => page.evaluate(async () =>
    (await import('/js/core/state.ts')).getActiveDocument().undoStack.length);
  const herstel = actie => page.evaluate(async naam =>
    (await import('/js/core/undo-manager.js'))[naam](), actie);

  assert.deepEqual(await selectie(), ['A', 'C']);
  const begin = await stappen();
  await vak.selectOption(['A', 'B']);
  assert.equal(await stappen(), begin + 1, 'ook als de eerste keuze gelijk blijft');
  await vak.selectOption(['A', 'B']);
  assert.equal(await stappen(), begin + 1, 'geen extra stap voor dezelfde selectie');
  await vak.selectOption([]);
  assert.equal(await stappen(), begin + 2);
  await herstel('undo');
  assert.deepEqual(await selectie(), ['A', 'B']);
  await herstel('undo');
  assert.deepEqual(await selectie(), ['A', 'C']);
  await herstel('redo');
  assert.deepEqual(await selectie(), ['A', 'B']);
  assert.deepEqual(await opgeslagen(), ['A', 'B']);
  await herstel('redo');
  assert.deepEqual(await selectie(), []);
  assert.deepEqual(await opgeslagen(), []);
  await vak.selectOption(['C']);
  await herstel('undo');
  assert.deepEqual(await selectie(), []);
  console.log('Meerkeuzelijst hersteld, inclusief de lege selectie.');
} finally {
  await browser?.close();
  await server.close();
}
