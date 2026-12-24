// Annotaties in een vectorknipsel (#1402), met de echte saver: de annotaties
// in het vak staan als vaste vectorinhoud in de mini-PDF, de rest niet, en het
// document zelf blijft zoals het was.
import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';
import { PDFDocument, degrees } from 'pdf-lib';

register('../core/app-test-hooks.mjs', import.meta.url);
register('./saver-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../core/app-test-hooks.mjs');
installeerBrowserStubs();
const { installeerCanvas } = await import('./tekstvak-canvas.testhulp.mjs');
installeerCanvas();

const { state } = await import('../core/state.js');
const { createAnnotation } = await import('../annotations/factory.js');
const { bytesVan } = await import('../annotations/vector-snippet-store.js');
const { knipselVanVak } = await import('../tools/tools/vector-snippet-tool.js');
const { annotatiesInVak } = await import('./knipsel-annotaties.js');

async function blad(rotatie = 0) {
  const doc = await PDFDocument.create();
  const p = doc.addPage([600, 800]);
  p.drawText('Sheet', { x: 40, y: 20, size: 10 });
  p.setRotation(degrees(rotatie));
  return new Uint8Array(await doc.save());
}

const vorm = (id, x, y, extra) => createAnnotation({ id, page: 1, type: 'box', x, y, width: 60, height: 40,
  color: '#cc0000', strokeColor: '#cc0000', fillColor: '#00ff00', lineWidth: 1, borderStyle: 'solid', opacity: 1, ...extra });

function open(bytes, annotations, extra) {
  globalThis.__saverTest = { impl: { getCachedPdfBytes: () => bytes } };
  state.documents = [{ id: 'k', filePath: 'C:/k/bron.pdf', fileName: 'bron.pdf', pdfDoc: { numPages: 1 }, annotations,
    pageRotations: {}, _annotationPagesReady: new Set([1]), textEdits: [], currentPage: 1, ...extra }];
  state.activeDocumentIndex = 0;
}

/** Wat een andere lezer op de mini-PDF tekent: hoeveel formulieren en waar het eerste staat. */
async function getekend(mini) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: mini.slice(), isEvalSupported: false, verbosity: 0 }).promise;
  const p = await doc.getPage(1);
  const ops = await p.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });
  const uit = {
    vormen: ops.fnArray.filter((f) => f === pdfjs.OPS.paintFormXObjectBegin).length,
    annots: (await p.getAnnotations()).length, rotatie: p.rotate,
  };
  await doc.loadingTask.destroy();
  return uit;
}

test('de annotatie in het vak gaat mee, die ernaast niet', async () => {
  open(await blad(), [vorm('binnen', 100, 100), vorm('buiten', 400, 600)]);
  state.preferences.snippetWithAnnotations = true;
  const voor = JSON.stringify(state.documents[0].annotations);
  const r = await knipselVanVak({ x: 80, y: 80, width: 120, height: 90 }, null);
  assert.equal(r.fout, undefined);
  assert.equal(r.annotaties, 1);
  assert.deepEqual(await getekend(bytesVan(r.snippetKey)), { vormen: 1, annots: 0, rotatie: 0 });
  assert.equal(JSON.stringify(state.documents[0].annotations), voor, 'het document verandert niet');
});

test('voorkeur uit, of niets in het vak: het knipsel van voorheen', async () => {
  open(await blad(), [vorm('binnen', 100, 100)]);
  state.preferences.snippetWithAnnotations = false;
  const uit = await knipselVanVak({ x: 80, y: 80, width: 120, height: 90 }, null);
  assert.equal(uit.annotaties, 0);
  assert.equal((await getekend(bytesVan(uit.snippetKey))).vormen, 0);
  state.preferences.snippetWithAnnotations = true;
  const leeg = await knipselVanVak({ x: 300, y: 500, width: 120, height: 90 }, null);
  assert.equal(leeg.annotaties, 0);
});

test('een pagina die in de app gedraaid is, draait niet dubbel', async () => {
  open(await blad(), [vorm('binnen', 100, 100)], { pageRotations: { 1: 90 } });
  state.preferences.snippetWithAnnotations = true;
  const r = await knipselVanVak({ x: 80, y: 80, width: 120, height: 90 }, null);
  assert.equal(r.annotaties, 1);
  assert.deepEqual(await getekend(bytesVan(r.snippetKey)), { vormen: 1, annots: 0, rotatie: 90 });
});

test('keuze: verborgen, andere pagina en schaalgebied blijven achter; een gedraaide gaat ruim mee', () => {
  const vak = { x: 0, y: 0, width: 50, height: 50 };
  const regels = { grenzen: (a) => a, verborgen: (a) => !!a.hidden };
  const a = (id, extra) => ({ id, page: 1, type: 'box', x: 10, y: 10, width: 10, height: 10, ...extra });
  const uit = annotatiesInVak([a('ja'), a('verborgen', { hidden: true }), a('p2', { page: 2 }),
    a('schaal', { type: 'scaleRegion' }), a('ver', { x: 300 }), a('gedraaid', { x: 300, rotation: 45 })], 1, vak, regels);
  assert.deepEqual(uit.map((x) => x.id), ['ja', 'gedraaid']);
});
