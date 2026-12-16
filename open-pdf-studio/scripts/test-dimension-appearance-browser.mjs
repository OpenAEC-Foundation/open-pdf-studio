// #1491: opslaan/heropenen, echt kopiëren/plakken en de puntkeuze wijzigen.
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib';
const root = fileURLToPath(new URL('../', import.meta.url));
const cache = await mkdtemp(path.join(tmpdir(), 'opds-dimension-ap-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  const save = () => page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    return [...await (await import('/js/pdf/saver.js')).bouwMomentopname(getActiveDocument())];
  });
  const load = bytes => page.evaluate(async bytes => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { index } = createTab('/dimension-roundtrip.pdf');
    await (await import('/js/pdf/loader.js')).loadPDF('/dimension-roundtrip.pdf', index, new Uint8Array(bytes));
    await (await import('/js/core/state.ts')).getActiveDocument()._annotationCompletion;
  }, bytes);
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    await (await import('/js/pdf/loader.js')).createBlankPDF(595, 842, 1);
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const doc = getActiveDocument();
    doc.annotations = [createAnnotation({ type: 'measureDistance', page: 1,
      startX: 100, startY: 120, endX: 300, endY: 120,
      leaderStartX: 100, leaderStartY: 150, leaderEndX: 300, leaderEndY: 150,
      startHead: 'circle', endHead: 'circle', headSize: 10, fontSize: 14,
      strokeColor: '#ff4600', lineWidth: 1, measureText: '200', measureUnit: 'mm',
      measureScale: 1, dimLineOvershootMm: 0, dimExtGapMm: 0, dimExtOvershootMm: 0 })];
  });
  await load(await save());
  const styles = ['circle', 'slash', 'square', 'open', 'openReversed'];
  for (const kop of styles.slice(1)) {
    await page.evaluate(async () => {
      const { getActiveDocument } = await import('/js/core/state.ts');
      const { copyAnnotation, pasteAnnotation } = await import('/js/annotations/clipboard.js');
      copyAnnotation(getActiveDocument().annotations.at(-1), { geschiedenis: false });
      await pasteAnnotation({ bijMuis: false, _synced: true });
    });
    const choices = page.locator('#prop-line-endings-section select');
    await choices.nth(0).selectOption(kop);
    await choices.nth(1).selectOption(kop);
  }
  const bytes = await save();
  const pdf = await PDFDocument.load(new Uint8Array(bytes));
  const annotations = pdf.getPage(0).node.lookup(PDFName.of('Annots'));
  assert.equal(annotations.size(), 5);
  for (let i = 0; i < annotations.size(); i++) {
    const ann = annotations.lookup(i);
    const ap = ann.lookup(PDFName.of('AP')).lookup(PDFName.of('N'));
    const stream = Buffer.from(decodePDFRawStream(ap).decode()).toString('latin1');
    assert.match(stream, /\/Helv 14 Tf/, styles[i]);
    assert.equal(ann.lookup(PDFName.of('OPS_FontSize')).asNumber(), 14);
    assert.match(stream, /q\n10 M\n[\s\S]+Q\n/, `${styles[i]} heeft getekende punten`);
    assert.equal(ap.dict.lookup(PDFName.of('BBox')).toString(), ann.lookup(PDFName.of('Rect')).toString());
  }
  await load(bytes);
  assert.deepEqual(await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument()
    .annotations.map(a => [a.startHead, a.endHead, a.fontSize])), styles.map(s => [s, s, 14]));
  if (process.env.OPS_DIMENSION_SAMPLE) {
    await load([...await readFile(process.env.OPS_DIMENSION_SAMPLE)]);
    // Het oude bestand bevat geen OPS_FontSize; kies expliciet 14 pt zoals
    // bij het maken van de maat. Een eerder verloren grootte is niet afleidbaar.
    await page.evaluate(async () => {
      const doc = (await import('/js/core/state.ts')).getActiveDocument();
      for (const a of doc.annotations) {
        a.fontSize = 14; a.modifiedAt = new Date().toISOString();
      }
    });
    const sample = await save();
    if (process.env.OPS_DIMENSION_OUTPUT) await writeFile(process.env.OPS_DIMENSION_OUTPUT, new Uint8Array(sample));
    await load(sample);
    assert.equal(await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument()
      .annotations.filter(a => a.fontSize === 14).length), 5);
  }
  assert.deepEqual(errors, [], 'geen browserfouten');
  console.log('Dimension appearance: save/reopen, copy/paste, five actual ending choices, font size and AP bounds passed.');
} finally {
  await browser?.close(); await server.close(); await rm(cache, { recursive: true, force: true });
}
