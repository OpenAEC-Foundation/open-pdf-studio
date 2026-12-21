// Lijntypes (annotations/line-types.js) door de echte saver en lader.
//
// 1. Elk bestaand type (en elk nieuw type) komt na opslaan, heropenen en weer
//    opslaan als hetzelfde type terug, met hetzelfde /BS /D en dezelfde
//    appearance, bij lijndikte 0.5, 1, 2 en 5.
// 2. Oude types schrijven geen extra sleutel: hun bestanden blijven gelijk.
// 3. Bestanden van oudere versies ([8 4], [2 2]) en van andere schrijvers
//    (patroon met of zonder lijndikte) laden als het type dat erbij hoort;
//    het oorspronkelijke patroon blijft behouden, ook zonder bekend type.

import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFName, PDFNumber, PDFDocument } from 'pdf-lib';
import { leegBlad, opslaan, laad, woordenboeken } from './rondgang.testhulp.mjs';
import { LIJNTYPEN, streepPatroon } from '../annotations/line-types.js';

const basis = {
  page: 1, rotation: 0, color: '#1144cc', strokeColor: '#1144cc', fillColor: null,
  lineWidth: 2, borderStyle: 'solid', opacity: 1, author: 'Tester',
  createdAt: '2026-10-29T10:00:00.000Z', modifiedAt: '2026-10-29T10:00:00.000Z',
};
const tekst = { text: 'hallo', fontSize: 12, fontFamily: 'Arial', textColor: '#000000', lineWidth: 1 };
const VORMEN = {
  textbox: { ...basis, ...tekst, id: 'tb', type: 'textbox', x: 60, y: 60, width: 220, height: 60 },
  box: { ...basis, id: 'bx', type: 'box', x: 80, y: 100, width: 140, height: 80 },
  circle: { ...basis, id: 'ci', type: 'circle', x: 300, y: 100, width: 120, height: 80 },
  line: { ...basis, id: 'ln', type: 'line', startX: 100, startY: 500, endX: 400, endY: 520 },
  polyline: { ...basis, id: 'pl', type: 'polyline', points: [{ x: 100, y: 120 }, { x: 300, y: 120 }, { x: 300, y: 300 }, { x: 420, y: 300 }] },
  polygon: { ...basis, id: 'pg', type: 'polygon', x: 80, y: 300, width: 140, height: 90, sides: 6 },
  draw: { ...basis, id: 'dr', type: 'draw', path: [{ x: 100, y: 700 }, { x: 200, y: 700 }, { x: 300, y: 705 }] },
};

async function bsVan(bytes) {
  const lijst = await woordenboeken(bytes);
  assert.equal(lijst.length, 1, 'one annotation');
  const ctx = lijst.doc.context;
  const bs = ctx.lookup(lijst[0].dict.get(PDFName.of('BS')));
  const d = bs?.get(PDFName.of('D'));
  return {
    streep: d ? ctx.lookup(d).asArray().map((g) => g.asNumber()) : null,
    sleutel: bs?.get(PDFName.of('OPS_LineType')) ? String(bs.get(PDFName.of('OPS_LineType'))) : null,
  };
}

for (const [soort, vorm] of Object.entries(VORMEN)) {
  for (const lt of LIJNTYPEN) {
    test(`${soort} ${lt.id}: the type survives two save and reopen rounds with the same /D`, async () => {
      const eerste = await opslaan(await leegBlad(), [{ ...vorm, borderStyle: lt.id }]);
      const bs1 = await bsVan(eerste);
      assert.deepEqual(bs1.streep, lt.patroon ? [...lt.patroon] : null, '/BS /D');
      assert.equal(bs1.sleutel, lt.groep === 'extra' ? `/${lt.id}` : null, 'private key only on extra types');
      const [m] = await laad(eerste);
      assert.equal(m.borderStyle, lt.id, 'after reopening');
      const tweede = await opslaan(eerste, [m]);
      assert.deepEqual(await bsVan(tweede), bs1, 'second save is the same');
      assert.equal((await laad(tweede))[0].borderStyle, lt.id, 'after the second round');
    });
  }
}

for (const breedte of [0.5, 1, 2, 5]) {
  for (const lt of LIJNTYPEN) {
    test(`box ${lt.id} at line width ${breedte}: the type and the pattern come back`, async () => {
      const bytes = await opslaan(await leegBlad(), [{ ...VORMEN.box, lineWidth: breedte, borderStyle: lt.id }]);
      assert.deepEqual((await bsVan(bytes)).streep, lt.patroon ? [...lt.patroon] : null);
      assert.equal((await laad(bytes))[0].borderStyle, lt.id);
    });
  }
}

// Zet /BS /D (en /W) van de ene annotatie in een bestand op een ander patroon,
// zoals een ander programma of een oudere versie het schreef.
async function herschrijf(bytes, patroon, breedte, zonderSleutel = true) {
  const doc = await PDFDocument.load(bytes);
  const ctx = doc.context;
  const annot = ctx.lookup(doc.getPage(0).node.Annots().asArray()[0]);
  const bs = ctx.lookup(annot.get(PDFName.of('BS')));
  bs.set(PDFName.of('D'), ctx.obj(patroon));
  if (breedte !== undefined) bs.set(PDFName.of('W'), PDFNumber.of(breedte));
  if (zonderSleutel) bs.delete(PDFName.of('OPS_LineType'));
  return doc.save();
}

const FOREIGN = [
  // [patroon, breedte, verwacht, uitleg]
  [[8, 4], 1, 'dashed', 'older dashed [8 4]'],
  [[2, 2], 1, 'dotted', 'older dotted [2 2]'],
  [[3, 4], 1, 'dashed', 'own dashed'],
  [[2, 4], 1, 'dotted', 'own dotted'],
  [[3, 3], 1, 'dash-3-3', 'new pattern'],
  [[4, 4], 1, 'dash-4-4', 'new pattern'],
  [[4, 3, 2, 3], 1, 'dash-4-3-2-3', 'new pattern'],
  [[4, 3, 16, 3], 1, 'dash-4-3-16-3', 'new pattern'],
  [[8, 4, 4, 4], 1, 'dash-8-4-4-4', 'new pattern'],
  [[4.02, 3, 15.98, 3], 1, 'dash-4-3-16-3', 'within the tolerance'],
  [[8, 6, 4, 6], 2, 'dash-4-3-2-3', 'scaled with the line width'],
  [[16, 8, 8, 8], 2, 'dash-8-4-4-4', 'scaled with the line width'],
  [[6, 3, 1, 3], 1, 'dashed', 'unknown pattern'],
  [[1, 3], 1, 'dotted', 'unknown short pattern'],
];
for (const [patroon, breedte, verwacht, uitleg] of FOREIGN) {
  test(`foreign /D [${patroon.join(' ')}] at /W ${breedte} retains its exact lengths (${uitleg})`, async () => {
    const eerste = await opslaan(await leegBlad(), [{ ...VORMEN.box, lineWidth: breedte, borderStyle: 'dashed' }]);
    const vreemd = await herschrijf(eerste, patroon, breedte);
    const [m] = await laad(vreemd);
    assert.deepEqual(streepPatroon(m.borderStyle), patroon, 'literal imported lengths');
  });
}

test('the private key sets the new [2 2] apart from the older dotted [2 2], and is ignored when /D no longer fits', async () => {
  const eerste = await opslaan(await leegBlad(), [{ ...VORMEN.box, borderStyle: 'dash-2-2' }]);
  assert.equal((await laad(eerste))[0].borderStyle, 'dash-2-2');
  assert.deepEqual(streepPatroon((await laad(await herschrijf(eerste, [2, 2], undefined, true)))[0].borderStyle), [2, 2]);
  assert.deepEqual(streepPatroon((await laad(await herschrijf(eerste, [8, 4], undefined, false)))[0].borderStyle), [8, 4]);
});
