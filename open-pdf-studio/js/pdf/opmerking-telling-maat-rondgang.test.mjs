// Telmarkering en maat: de opmerking van de gebruiker (ann.text) en het
// onderwerp komen na opslaan -> laden terug (#1452). Bestanden van voor
// /OPS_Comment laden als voorheen.

import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName } from 'pdf-lib';

import { extractAnnotationColors } from './loader/color-extraction.js';
import { extraVoorAnnotatie } from './loader/extra-sleutel.js';
import { maatlijnUitBestand } from './loader/maatlijn-uit-bestand.js';
import { algemeneEigenschappen } from './loader/annotatie-algemeen.js';
import { maatlijnAnnotatie } from './saver/maatlijn-opslaan.js';
import { bouwTellingDict, tellingUitExtra } from './saver/telling.js';
import { schrijfAlgemeneSleutels } from './saver/annotatie-algemeen.js';

async function opslaanEnLezen(maakDict, { verwijder = [] } = {}) {
  const doc = await PDFDocument.create();
  const p = doc.addPage([612, 792]);
  const context = doc.context;
  const d = maakDict(context);
  for (const k of verwijder) d.delete(PDFName.of(k));
  p.node.set(PDFName.of('Annots'), context.obj([context.register(d)]));
  const bytes = await doc.save();
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0 }).promise;
  const pagina = await pdf.getPage(1);
  const viewport = pagina.getViewport({ scale: 1 });
  const [annot] = await pagina.getAnnotations();
  await pdf.loadingTask.destroy();
  const kaart = await extractAnnotationColors(1, await PDFDocument.load(bytes.slice()));
  const extra = extraVoorAnnotatie(kaart, annot) || {};
  return { annot, extra, viewport };
}

const telling = (extra) => ({
  type: 'count', x: 100, y: 200, number: 3, color: '#e11d48', author: 'User', ...extra,
});
const tellingLaden = ({ extra }) => {
  const m = tellingUitExtra(extra, { x: 90, y: 590, width: 20, height: 20 });
  return { ...m, ...algemeneEigenschappen(extra, m) };
};
const bouwTelling = (ann) => (context) => {
  const d = bouwTellingDict(context, ann, (x) => x, (y) => 792 - y);
  schrijfAlgemeneSleutels(d, ann);
  return d;
};

test('telling: opmerking en onderwerp komen allebei terug', async () => {
  const r = await opslaanEnLezen(bouwTelling(telling({ text: 'Controleer deze', subject: 'Kolom' })));
  assert.equal(r.annot.contentsObj.str, 'Controleer deze');
  const m = tellingLaden(r);
  assert.equal(m.text, 'Controleer deze');
  assert.equal(m.subject, 'Kolom');
});

test('telling: alleen een opmerking, het onderwerp blijft leeg', async () => {
  const m = tellingLaden(await opslaanEnLezen(bouwTelling(telling({ text: 'Alleen opmerking' }))));
  assert.equal(m.text, 'Alleen opmerking');
  assert.equal(m.subject, '');
});

test('telling: zonder opmerking is /Contents het onderwerp, zoals voorheen', async () => {
  const r = await opslaanEnLezen(bouwTelling(telling({ subject: 'Kolom' })));
  assert.equal(r.annot.contentsObj.str, 'Kolom');
  assert.equal(r.extra.opsComment, undefined);
  const m = tellingLaden(r);
  assert.equal(m.text, undefined);
  assert.equal(r.extra.subj, undefined);
});

test('telling: bestand van voor /OPS_Comment laadt als voorheen', async () => {
  const r = await opslaanEnLezen(bouwTelling(telling({ text: 'Opmerking', subject: 'Kolom' })),
    { verwijder: ['OPS_Comment'] });
  const m = tellingLaden(r);
  assert.equal(m.text, undefined);
  assert.equal(r.annot.contentsObj.str, 'Opmerking');
});

const maat = (extra) => ({
  type: 'measureDistance', startX: 100, startY: 200, endX: 300, endY: 200,
  strokeColor: '#ff0000', color: '#ff0000', lineWidth: 1, measureText: '2000 mm',
  measureScale: 10, measureUnit: 'mm', author: 'User', ...extra,
});
const bouwMaat = (ann) => (context) => {
  const d = maatlijnAnnotatie({
    ann, context, convertX: (x) => x, convertY: (y) => 792 - y, opacity: 1, borderWidth: 1,
  });
  schrijfAlgemeneSleutels(d, ann);
  return d;
};
const maatLaden = ({ annot, extra, viewport }) => {
  const m = maatlijnUitBestand({ annot, extra, convertPoint: (x, y) => viewport.convertToViewportPoint(x, y) });
  return { ...m, ...algemeneEigenschappen(extra, { ...m, subject: '' }) };
};

test('maat: opmerking en onderwerp komen terug, /Contents blijft de meettekst', async () => {
  const r = await opslaanEnLezen(bouwMaat(maat({ text: 'Let op de wand', subject: 'Kozijn' })));
  assert.match(r.annot.contentsObj.str, /^2000/);
  assert.doesNotMatch(r.annot.contentsObj.str, /Let op/);
  const m = maatLaden(r);
  assert.equal(m.text, 'Let op de wand');
  assert.equal(m.subject, 'Kozijn');
});

test('maat: zonder opmerking is /Contents ongewijzigd en blijft text leeg', async () => {
  const r = await opslaanEnLezen(bouwMaat(maat({})));
  assert.equal(r.annot.contentsObj.str, '2000 mm');
  assert.equal(r.extra.opsComment, undefined);
  assert.equal(maatLaden(r).text, undefined);
});

test('maat: een eigen meettekst blijft naast de opmerking bestaan', async () => {
  const r = await opslaanEnLezen(bouwMaat(maat({ measureText: 'ca. 2 m', text: 'Opmerking' })));
  const m = maatLaden(r);
  assert.equal(m.text, 'Opmerking');
  assert.equal(r.annot.contentsObj.str, 'ca. 2 m');
});

test('maat: bestand van voor /OPS_Comment laadt als voorheen', async () => {
  const r = await opslaanEnLezen(bouwMaat(maat({ text: 'Opmerking' })), { verwijder: ['OPS_Comment'] });
  assert.equal(maatLaden(r).text, undefined);
});
