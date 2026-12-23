// Check the shared IFCX schema (#1606) and the separate .ifcreport download.
//   node scripts/test-ifcx-schema-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';

// The one place the version is set.
const versie = /SCHEMA_VERSION = '([^']+)'/.exec(await readFile(new URL('../js/pdf/ifcx-schema.js', import.meta.url), 'utf8'))[1];
const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-ifcx-schema-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18497, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1300, height: 800 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });

  const pdf = await PDFDocument.create();
  pdf.addPage([842, 595]).drawLine({ start: { x: 10, y: 10 }, end: { x: 200, y: 10 } });
  const bytes = Array.from(await pdf.save());
  await page.evaluate(async (bytes) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { index } = createTab('/schema.pdf');
    await loadPDF('/schema.pdf', index, new Uint8Array(bytes));
  }, bytes);
  await page.waitForTimeout(800);

  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { setList } = await import('/js/posten/app.js');
    const { normalizeList } = await import('/js/posten/model.js');
    const doc = getActiveDocument();
    setList(doc, normalizeList({ items: [{ id: 'w', code: 'W1', description: 'Wall', unit: 'm', quantity: 'length', price: 7771.13 }] }));
    doc.measureScale = { pixelsPerUnit: 72 / 25.4 / 100, unit: 'mm', scaleRatio: '1:100' };
    doc.annotations.push(createAnnotation({
      id: 'maat', type: 'measureDistance', page: 1, startX: 100, startY: 300, endX: 400, endY: 300,
      measureValue: 10583, measureUnit: 'mm', measureText: '10583 mm', itemId: 'w', color: '#ff0000', strokeColor: '#ff0000',
    }));
    doc.annotations.push(createAnnotation({
      id: 'noot', type: 'comment', page: 1, x: 100, y: 100, text: 'Check', status: 'accepted',
      replies: [{ id: 'r', author: 'B', text: 'OK', createdAt: new Date().toISOString() }],
    }));
  });

  const schrijf = async (naam, o) => {
    const wacht = page.waitForEvent('download', { timeout: 60000 });
    const uit = await page.evaluate(async ({ naam, o }) => {
      const { getActiveDocument } = await import('/js/core/state.ts');
      const { exporteerIfcx } = await import('/js/pdf/ifcx-export.js');
      const r = await exporteerIfcx(getActiveDocument(), { pad: naam, paginas: [], ...o });
      return { ok: r.ok, code: r.code || null, error: r.error || null };
    }, { naam, o });
    assert.ok(uit.ok, JSON.stringify(uit));
    const download = await wacht;
    assert.match(download.suggestedFilename(), /\.ifcx$/);
    const tekst = await readFile(await download.path(), 'utf8');
    const doc = JSON.parse(tekst);
    const problemen = await page.evaluate(async (tekst) => {
      const { valideerIfcx } = await import('/js/pdf/ifcx-document.js');
      return valideerIfcx(JSON.parse(tekst));
    }, tekst);
    assert.deepEqual(problemen, []);
    return doc;
  };
  const van = (doc, naam) => doc.data.filter((n) => n.attributes?.[naam]).map((n) => n.attributes[naam]);

  const gewoon = await schrijf('schema.ifcx', { opties: { raster: true, tekst: true, annotaties: true, prijzen: true } });
  assert.equal(gewoon.imports[0].uri, `https://github.com/OpenAEC-Foundation/ifcx-schema/releases/download/${versie}/openaec.ifcx`);
  assert.equal(van(gewoon, 'openaec::pdf::measurement')[0].scaleDenominator.toFixed(3), '100.000', 'the scale of the document');
  assert.equal(van(gewoon, 'openaec::cost::estimateItem')[0].rate, 7771.13);
  assert.equal(van(gewoon, 'openaec::issue')[0].status, 'accepted');
  assert.ok(van(gewoon, 'usd::usdgeom::basiscurves').length >= 2);

  const kaal = await schrijf('schema-kaal.ifcx', { opties: { raster: true, tekst: true, annotaties: true } });
  assert.ok(!JSON.stringify(kaal).includes('7771'), 'no price unless asked');

  const rapport = await schrijf('schema-report.ifcx', { opties: { inhoud: false, raster: false, tekst: false, annotaties: true }, metPdf: true });
  const [bestand] = van(rapport, 'openaec::source::embeddedFile');
  assert.equal(Buffer.from(bestand.data, 'base64').subarray(0, 5).toString(), '%PDF-');
  assert.equal(van(rapport, 'openaec::pdf::annotation').length, 2);

  // The export window: the price box is there, off.
  await page.evaluate(async () => (await import('/js/solid/stores/dialogStore.js')).openDialog('ifcx-export'));
  assert.equal(await page.locator('#ifcx-include-prices').isChecked(), false);
  await page.evaluate(async () => (await import('/js/solid/stores/dialogStore.js')).closeDialog('ifcx-export'));

  // The IFC report asks first; the default embeds the copy without prices.
  const wacht = page.waitForEvent('download', { timeout: 60000 });
  wacht.catch(() => {});
  await page.evaluate(async () => { (await import('/js/pdf/ifc-export.js')).exportIfcReport(); });
  await page.getByRole('button', { name: /^(Without prices|Zonder prijzen)$/ }).click({ timeout: 30000 });
  const gevraagd = JSON.parse(await readFile(await (await wacht).path(), 'utf8'));
  assert.match((await wacht).suggestedFilename(), /\.ifcreport$/);
  assert.equal(gevraagd.header.format, 'ifcx-report');
  assert.equal(gevraagd.header.version, '1.0');
  assert.ok(Array.isArray(gevraagd.entities));
  const inhoud = gevraagd.pdf;
  const pdfZonder = await PDFDocument.load(Buffer.from(inhoud.data, 'base64'));
  const { readItemList } = await import('../js/pdf/saver/posten-catalog.js');
  assert.deepEqual(readItemList(pdfZonder).items.map((i) => i.price), [null]);
  assert.ok(!JSON.stringify(gevraagd.entities).includes('7771.13'));

  // Right after opening, the list of the file is not in the model yet: the
  // export waits for it, and the price check sees it.
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { bouwMomentopname } = await import('/js/pdf/saver.js');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const bytes = new Uint8Array(await bouwMomentopname(getActiveDocument()));
    const { index } = createTab('/schema-terug.pdf');
    await loadPDF('/schema-terug.pdf', index, bytes);
  });
  await page.waitForFunction(async () => (await import('/js/core/state.ts')).getActiveDocument().postenlijst?.items?.length === 1);
  const vergeetLijst = () => page.evaluate(async () => { (await import('/js/core/state.ts')).getActiveDocument().postenlijst = undefined; });
  await vergeetLijst();
  const vroeg = await schrijf('schema-vroeg.ifcx', { opties: { raster: false, tekst: false, annotaties: true, prijzen: true } });
  assert.equal(van(vroeg, 'openaec::pdf::item').length, 1, 'the export waits for the item list');
  assert.equal(van(vroeg, 'openaec::cost::estimateItem')[0].rate, 7771.13);
  await vergeetLijst();
  assert.equal(await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    return (await import('/js/pdf/ifcx-export.js')).documentToontPrijzen(getActiveDocument());
  }), true);

  for (const venster of ['ifcx-export', 'about']) {
    await page.evaluate(async (naam) => (await import('/js/solid/stores/dialogStore.js')).openDialog(naam), venster);
    await page.getByText(versie).first().waitFor({ timeout: 30000 });
    await page.evaluate(async (naam) => (await import('/js/solid/stores/dialogStore.js')).closeDialog(naam), venster);
  }
  assert.deepEqual(errors, []);
  console.log('ifcx schema: all checks passed');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
