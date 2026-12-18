// #1506: zichtbaarheid verandert de appearance, niet de meting.
import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';
import { PDFDocument, PDFName } from 'pdf-lib';

register('../core/app-test-hooks.mjs', import.meta.url);
register('./saver-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../core/app-test-hooks.mjs');
installeerBrowserStubs();
const { installeerCanvas } = await import('./tekstvak-canvas.testhulp.mjs');
installeerCanvas();

const { state } = await import('../core/state.js');
const { savePDF } = await import('./saver.js');
const { convertPdfAnnotation } = await import('./loader/annotation-converter.js');
const { extractAnnotationColors } = await import('./loader/color-extraction.js');
const { decodePdfTextObject } = await import('./saver/pdf-text.js');

const HOOGTE = 842;

async function leegBlad({ rotatie = 0 } = {}) {
  const doc = await PDFDocument.create();
  const pagina = doc.addPage([595, HOOGTE]);
  if (rotatie) pagina.node.set(PDFName.of('Rotate'), doc.context.obj(rotatie));
  return doc.save();
}

/** De modellen zoals js/pdf/loader.js ze aanmaakt. */
async function laad(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0 }).promise;
  const pagina = await doc.getPage(1);
  const viewport = pagina.getViewport({ scale: 1 });
  const kaart = await extractAnnotationColors(1, await PDFDocument.load(bytes.slice()));
  const modellen = [];
  for (const annot of await pagina.getAnnotations()) {
    modellen.push(await convertPdfAnnotation(annot, 1, viewport, new Map(), kaart));
  }
  await doc.loadingTask.destroy();
  return modellen.filter(Boolean);
}

function document(modellen) {
  state.documents = [{
    id: 'rondgang', filePath: 'C:/rondgang/bron.pdf', pdfDoc: {}, annotations: modellen,
    pageRotations: {}, _annotationPagesReady: new Set([1]), textEdits: [], currentPage: 1,
  }];
  state.activeDocumentIndex = 0;
}

/** Opslaan met de echte saver, op de bytes van het geopende bestand. */
async function opslaan(bronBytes, modellen) {
  let uit = null;
  globalThis.__saverTest = {
    impl: {
      getCachedPdfBytes: () => bronBytes,
      writeBinaryFile: (_pad, bytes) => { uit = bytes; return true; },
      writeBinaryFileAtomic: (_pad, bytes) => { uit = bytes; return true; },
    },
  };
  document(modellen);
  assert.equal(await savePDF('C:/rondgang/uit.pdf', { zonderHandtekeningVraag: true }), true, 'opslaan gelukt');
  return uit;
}


// De Line-lader bewaart schaal + geometrie; de hoeveelheid wordt daaruit berekend.
function value(ann) {
  return ann.type === 'measureDistance'
    ? Math.hypot(ann.endX - ann.startX, ann.endY - ann.startY) * ann.measureScale
    : ann.measureValue;
}

for (const type of ['measureDistance', 'measurePerimeter', 'measureArea']) {
  for (const inline of type === 'measureDistance' ? [false, true] : [false]) {
    test(`${type}${inline ? ' inline' : ''}: hide → save → reopen → show preserves quantities`, async () => {
      const ann = {
        id: 'visibility', type, page: 1, startX: 100, startY: 100, endX: 300, endY: 100,
        points: [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 200 }],
        color: '#ff0000', strokeColor: '#ff0000', lineWidth: 1, opacity: 1,
        borderStyle: 'solid', hatchPattern: 'none', fillColor: null,
        measureScale: 1, measureUnit: type === 'measureArea' ? 'mm²' : 'mm',
        measureValue: type === 'measureArea' ? 10000 : type === 'measurePerimeter' ? 300 : 200,
        measurePrecision: 2, measureShowLabel: false,
        ...(inline ? { dimTextPosition: 'inline' } : {}),
      };
      ann.measureText = `${ann.measureValue.toFixed(2)} ${ann.measureUnit}`;
      const quantity = { value: ann.measureValue, text: ann.measureText };
      let bytes = await opslaan(await leegBlad(), [ann]);
      async function inspect(bytes) {
        const doc = await PDFDocument.load(bytes);
        const dict = doc.getPage(0).node.Annots().lookup(0);
        const ap = dict.lookup(PDFName.of('AP')).lookup(PDFName.of('N'));
        return { dict, ap: new TextDecoder().decode(ap.getContents()) };
      }
      let saved = await inspect(bytes);
      assert.doesNotMatch(saved.ap, /\b(?:Tj|TJ)\b/, 'no visible measurement text in PDF appearance');
      assert.ok(saved.dict.has(PDFName.of('Measure')), 'measurement dictionary retained');
      assert.equal(decodePdfTextObject(saved.dict.lookup(PDFName.of('Contents'))), quantity.text);
      assert.equal(saved.dict.lookup(PDFName.of('OPS_NoLabel')).toString(), 'true');
      const [reopened] = await laad(bytes);
      assert.equal(reopened.type, type);
      assert.equal(reopened.measureShowLabel, false);
      assert.equal(reopened.measureText, quantity.text);
      assert.equal(value(reopened), quantity.value);
      reopened.measureShowLabel = true;
      bytes = await opslaan(bytes, [reopened]);
      saved = await inspect(bytes);
      assert.match(saved.ap, /\b(?:Tj|TJ)\b/, 'restored visible measurement text');
      assert.equal(saved.dict.has(PDFName.of('OPS_NoLabel')), false);
      const [shown] = await laad(bytes);
      assert.notEqual(shown.measureShowLabel, false);
      assert.equal(shown.measureText, quantity.text);
      assert.equal(value(shown), quantity.value);
    });
  }
}
