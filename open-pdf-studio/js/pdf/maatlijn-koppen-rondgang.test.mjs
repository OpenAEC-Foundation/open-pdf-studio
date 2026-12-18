// Maat opslaan -> laden: elke kop die het eigenschappenpaneel aanbiedt (ook
// 'none'), de standaard 'openCircle' en elke puntmaat komen identiek terug
// (#1413). Bestanden van voor /OPS_LineHeads (alleen /LE) laden als voorheen.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { PDFDocument, PDFName } from 'pdf-lib';

import { extractAnnotationColors } from './loader/color-extraction.js';
import { extraVoorAnnotatie } from './loader/extra-sleutel.js';
import { maatlijnUitBestand } from './loader/maatlijn-uit-bestand.js';
import { maatlijnAnnotatie } from './saver/maatlijn-opslaan.js';

const KOPPEN = ['none', 'square', 'circle', 'diamond', 'open', 'closed', 'butt',
  'openReversed', 'closedReversed', 'slash', 'openCircle'];
const MATEN = [1, 4, 5, 8, 12, 24, 40];

async function rondgang(ann, { zonderSleutel = false } = {}) {
  const doc = await PDFDocument.create();
  const p = doc.addPage([612, 792]);
  const context = doc.context;
  const d = maatlijnAnnotatie({
    ann, context, convertX: (x) => x, convertY: (y) => 792 - y, opacity: 1, borderWidth: ann.lineWidth ?? 2,
  });
  if (zonderSleutel) d.delete(PDFName.of('OPS_LineHeads'));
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
  return maatlijnUitBestand({ annot, extra, convertPoint: (x, y) => viewport.convertToViewportPoint(x, y) });
}

const maat = (extra) => ({
  type: 'measureDistance', startX: 100, startY: 200, endX: 300, endY: 200,
  leaderStartX: 100, leaderStartY: 240, leaderEndX: 300, leaderEndY: 240,
  strokeColor: '#ff0000', color: '#ff0000', lineWidth: 1, measureText: '2000 mm',
  measureScale: 10, measureUnit: 'mm', author: 'User', ...extra,
});

for (const kop of KOPPEN) {
  test(`kop ${kop} komt op beide uiteinden terug`, async () => {
    const m = await rondgang(maat({ startHead: kop, endHead: kop, headSize: 12 }));
    assert.equal(m.startHead, kop);
    assert.equal(m.endHead, kop);
  });
}

test('start en einde onafhankelijk, in elke combinatie', async () => {
  for (const a of KOPPEN) {
    for (const b of KOPPEN) {
      const m = await rondgang(maat({ startHead: a, endHead: b, headSize: 12 }));
      assert.deepEqual([m.startHead, m.endHead], [a, b]);
    }
  }
});

test('puntmaat komt terug, ook de standaard 12 en elke andere', async () => {
  for (const kop of ['circle', 'closed', 'none']) {
    for (const headSize of MATEN) {
      const m = await rondgang(maat({ startHead: kop, endHead: kop, headSize }));
      assert.equal(m.headSize, headSize, `kop ${kop} maat ${headSize}`);
    }
  }
});

test('zonder kop-eigenschappen (oude maat) is de standaard openCircle en maat 12', async () => {
  const m = await rondgang(maat({}));
  assert.deepEqual([m.startHead, m.endHead, m.headSize], ['openCircle', 'openCircle', 12]);
});

test('bestand van voor /OPS_LineHeads (alleen /LE) laadt als voorheen', async () => {
  const m = await rondgang(maat({ startHead: 'closed', endHead: 'circle' }), { zonderSleutel: true });
  assert.deepEqual([m.startHead, m.endHead], ['closed', 'openCircle']);
});

test('een /LE dat een ander programma wijzigde gaat voor een verouderde sleutel', async () => {
  const doc = await PDFDocument.create();
  const p = doc.addPage([612, 792]);
  const context = doc.context;
  const d = maatlijnAnnotatie({
    ann: maat({ startHead: 'circle', endHead: 'circle', headSize: 5 }), context,
    convertX: (x) => x, convertY: (y) => 792 - y, opacity: 1, borderWidth: 1,
  });
  d.set(PDFName.of('LE'), context.obj([PDFName.of('Square'), PDFName.of('Circle')]));
  p.node.set(PDFName.of('Annots'), context.obj([context.register(d)]));
  const bytes = await doc.save();
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0 }).promise;
  const [annot] = await (await pdf.getPage(1)).getAnnotations();
  await pdf.loadingTask.destroy();
  const kaart = await extractAnnotationColors(1, await PDFDocument.load(bytes.slice()));
  const m = maatlijnUitBestand({ annot, extra: extraVoorAnnotatie(kaart, annot) || {}, convertPoint: (x, y) => [x, y] });
  assert.deepEqual([m.startHead, m.endHead], ['square', 'circle']);
});

test('het eigenschappenpaneel biedt alle koppen aan die de maat opslaat', () => {
  const bron = readFileSync(new URL('../solid/components/properties-panel/LineEndingsSection.jsx', import.meta.url), 'utf8');
  for (const kop of KOPPEN) {
    assert.ok(bron.includes(`value="${kop}"`), `optie ${kop}`);
  }
});

// #1491: wijzigen van alleen een kop na heropenen mag de tekst niet verkleinen.
test('eigen tekstgrootte blijft behouden na laden, kop wijzigen en opnieuw opslaan', async () => {
  for (const fontSize of [7, 14, 24]) {
    const oorspronkelijk = maat({ startHead: 'circle', endHead: 'circle', fontSize });
    const geladen = await rondgang(oorspronkelijk);
    assert.equal(geladen.fontSize, fontSize);
    for (const kop of ['slash', 'square', 'open', 'openReversed']) {
      const kopie = { ...oorspronkelijk, ...geladen, startHead: kop, endHead: kop };
      const opnieuw = await rondgang(kopie);
      assert.equal(opnieuw.fontSize, fontSize, kop);
      const doc = await PDFDocument.create();
      const dict = maatlijnAnnotatie({ ann: kopie, context: doc.context,
        convertX: x => x, convertY: y => 792 - y, opacity: 1, borderWidth: 1 });
      const ap = doc.context.lookup(dict.lookup(PDFName.of('AP')).get(PDFName.of('N')));
      assert.match(Buffer.from(ap.getContents()).toString(), new RegExp(`/Helv ${fontSize} Tf`));
    }
  }
});
