// Vanuit de appmap: node scripts/test-radio-ongedaan-browser.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { createServer } from 'vite';

const pdf = await PDFDocument.create();
const blad = pdf.addPage([600, 650]);
for (const [rij, naam] of ['Keuze', 'Leeg'].entries()) {
  const groep = pdf.getForm().createRadioGroup(naam);
  for (const [i, optie] of ['A', 'B', 'C'].entries()) {
    groep.addOptionToPage(optie, blad, { x: 50 + 60 * i, y: 450 - 80 * rij, width: 25, height: 25 });
  }
  if (!rij) {
    groep.select('C');
    // Twee verschillende widgets met dezelfde exporttekst.
    groep.acroField.dict.set(PDFName.of('Opt'), pdf.context.obj(['X', 'X', 'C'].map(PDFString.of)));
  }
}

const verdeeld = pdf.getForm().createRadioGroup('Verdeeld');
verdeeld.addOptionToPage('Een', blad, { x: 50, y: 200, width: 25, height: 25 });
verdeeld.addOptionToPage('Twee', pdf.addPage([600, 650]), { x: 50, y: 450, width: 25, height: 25 });
verdeeld.select('Twee');

const server = await createServer({
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(server.resolvedUrls.local[0], { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 90000 });
  await page.evaluate(async bytes => {
    const { createBlankPDF } = await import('/js/pdf/loader.js');
    await createBlankPDF(600, 650, 2, bytes);
    await (await import('/js/pdf/renderer.js')).setViewMode('single');
  }, Array.from(await pdf.save()));

  const knoppen = page.locator('.formLayer input[type="radio"]:not([name="Verdeeld"])');
  await knoppen.nth(5).waitFor({ state: 'attached' });
  const kies = i => knoppen.nth(i).evaluate(el => el.click());
  const selectie = () => knoppen.evaluateAll(els => els.flatMap((el, i) => el.checked ? [i] : []));
  const stappen = () => page.evaluate(async () =>
    (await import('/js/core/state.ts')).getActiveDocument().undoStack.length);
  const herstel = actie => page.evaluate(async naam =>
    (await import('/js/core/undo-manager.js'))[naam](), actie);

  async function controleerOpslag(verwacht, nieuweBasis = false) {
    const bytes = await page.evaluate(async vervang => {
      const { getActiveDocument } = await import('/js/core/state.ts');
      const { bouwMomentopname } = await import('/js/pdf/saver.js');
      const doc = getActiveDocument();
      const data = await bouwMomentopname(doc);
      if (vervang) (await import('/js/pdf/loader.js')).setCachedPdfBytes('__memory__' + doc.id, data.slice());
      return Array.from(data);
    }, nieuweBasis);
    const kopie = await PDFDocument.load(Uint8Array.from(bytes));
    const standen = ['Keuze', 'Leeg'].flatMap(naam =>
      kopie.getForm().getRadioGroup(naam).acroField.getWidgets().map(w => w.getAppearanceState() === w.getOnValue()));
    assert.deepEqual(standen.flatMap((aan, i) => aan ? [i] : []), verwacht);
  }

  assert.deepEqual(await selectie(), [2]);
  const begin = await stappen();
  await kies(1);
  await kies(1);
  assert.equal(await stappen(), begin + 1, 'een groepswissel is één stap');
  await kies(0);
  await kies(4);
  assert.equal(await stappen(), begin + 3);
  assert.deepEqual(await selectie(), [0, 4]);
  await controleerOpslag([0, 4], true);
  await herstel('undo');
  assert.deepEqual(await selectie(), [0]);
  await controleerOpslag([0]);
  await herstel('undo');
  assert.deepEqual(await selectie(), [1]);
  await controleerOpslag([1]);
  await herstel('undo');
  assert.deepEqual(await selectie(), [2]);
  await herstel('redo');
  assert.deepEqual(await selectie(), [1]);
  await herstel('redo');
  await herstel('redo');
  assert.deepEqual(await selectie(), [0, 4]);
  await controleerOpslag([0, 4]);
  const anderBlad = page.locator('.formLayer input[name="Verdeeld"]');
  assert.equal(await anderBlad.isChecked(), false);
  await anderBlad.evaluate(el => el.click());
  await page.evaluate(async () => (await import('/js/pdf/renderer.js')).goToPage(2));
  await page.locator('.formLayer[data-page="2"] input[name="Verdeeld"]').waitFor({ state: 'attached' });
  assert.equal(await anderBlad.isChecked(), false);
  await herstel('undo');
  assert.equal(await anderBlad.isChecked(), true);
  await herstel('redo');
  assert.equal(await anderBlad.isChecked(), false);
  console.log('Keuzerondjes, lege groep, dubbele exportwaarden en paginawissel hersteld.');
} finally {
  await browser?.close();
  await server.close();
}
