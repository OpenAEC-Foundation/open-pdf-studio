// De hoek van een gedraaide rechthoek in de sleutel /Rotation (#1330, #1439,
// #1456; saver/draaiing-sleutel.js), met de echte saver en lader.
//
// Een ander programma bouwt een vorm die je selecteert opnieuw op uit /Rect en
// zijn eigen hoek. De sleutel moet dus steeds de hoek van de appearance zijn:
// nieuw, gewijzigd, geerfd uit een ander programma, en weg bij 0.

import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName, PDFArray, PDFNumber } from 'pdf-lib';
import { leegBlad, opslaan, laad, woordenboeken } from './rondgang.testhulp.mjs';
import { draaiSleutelWaarde, vulDraaiSleutelAan } from './saver/draaiing-sleutel.js';

const N = (n) => PDFName.of(n);
const norm = (g) => ((g % 360) + 360) % 360;
const dichtbij = (a, b, tol, wat) => assert.ok(Math.abs(a - b) <= tol, `${wat}: ${a} i.p.v. ${b}`);
const getal = (ctx, v) => { const o = ctx.lookup(v); return o instanceof PDFNumber ? o.asNumber() : undefined; };
const getallen = (ctx, v) => { const o = ctx.lookup(v); return o instanceof PDFArray ? o.asArray().map((x) => x.asNumber()) : null; };
const subtype = (d) => d.get(N('Subtype'))?.toString();

const LW = 6;
const basis = { page: 1, color: '#0000ff', strokeColor: '#0000ff', lineWidth: LW, borderStyle: 'solid', opacity: 1, author: 'User' };
const VAK = { ...basis, id: 'vak', type: 'box', x: 120, y: 150, width: 160, height: 60 };

/** Wat het bestand over elke annotatie van een soort zegt. */
async function lees(bytes, soort = '/Square') {
  const lijst = await woordenboeken(bytes);
  const ctx = lijst.doc.context;
  return lijst.filter(({ dict }) => subtype(dict) === soort).map(({ dict }) => {
    const ap = ctx.lookup(dict.get(N('AP')));
    const vorm = ap ? ctx.lookup(ap.get(N('N'))).dict : null;
    return {
      sleutel: getal(ctx, dict.get(N('Rotation'))), rect: getallen(ctx, dict.get(N('Rect'))), rd: getallen(ctx, dict.get(N('RD'))),
      bbox: vorm && getallen(ctx, vorm.get(N('BBox'))), matrix: vorm && getallen(ctx, vorm.get(N('Matrix'))), tekst: dict.toString(),
    };
  });
}

/** De structuur van het andere programma: hoek, /Matrix, /BBox en /Rect kloppen samen. */
function toetsVorm(v, hoek, { w, h }, wat) {
  if (norm(hoek) === 0) {
    assert.equal(v.sleutel, undefined, `${wat}: geen /Rotation bij 0`);
    return;
  }
  dichtbij(v.sleutel, norm(hoek), 1e-3, `${wat}: /Rotation`);
  assert.ok(v.sleutel > 0 && v.sleutel < 360, `${wat}: bereik`);
  // Met de klok mee: de /Matrix is [cos -sin sin cos].
  const r = v.sleutel * Math.PI / 180;
  [Math.cos(r), -Math.sin(r), Math.sin(r), Math.cos(r)].forEach((x, i) => dichtbij(v.matrix[i], x, 1e-4, `${wat}: /Matrix ${i}`));
  // Hartlijn = /BBox − /RD − W/2, /Rect = omhullende van de gedraaide /BBox.
  const bw = v.bbox[2] - v.bbox[0], bh = v.bbox[3] - v.bbox[1];
  const rd = v.rd || [0, 0, 0, 0];
  dichtbij(bw - rd[0] - rd[2] - LW, w, 0.01, `${wat}: breedte`);
  dichtbij(bh - rd[1] - rd[3] - LW, h, 0.01, `${wat}: hoogte`);
  const c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r));
  dichtbij(v.rect[2] - v.rect[0], bw * c + bh * s, 0.01, `${wat}: /Rect-breedte`);
  dichtbij(v.rect[3] - v.rect[1], bw * s + bh * c, 0.01, `${wat}: /Rect-hoogte`);
}

/** Een rechthoek of ellips zoals een ander programma hem gedraaid opslaat (gemeten in #1456). */
async function vreemd({ soort = 'Square', hoek = 45, sleutel = hoek, zonderMatrix = false, extra = {} } = {}) {
  const doc = await PDFDocument.create();
  const pagina = doc.addPage([595, 842]);
  const ctx = doc.context;
  const x = 200, y = 500, w = 160, h = 60, rand = LW; // /RD 3 + W/2
  const r = zonderMatrix ? 0 : hoek * Math.PI / 180;
  const cos = Math.cos(r), sin = Math.sin(r);
  const bbox = [x, y, x + w + 2 * rand, y + h + 2 * rand];
  const bw = bbox[2] - bbox[0], bh = bbox[3] - bbox[1];
  const W = bw * Math.abs(cos) + bh * Math.abs(sin), H = bw * Math.abs(sin) + bh * Math.abs(cos);
  const ap = ctx.register(ctx.stream(`0 0 1 RG ${LW} w ${x + rand} ${y + rand} ${w} ${h} re S`, {
    Type: 'XObject', Subtype: 'Form', BBox: bbox, Matrix: [cos, -sin, sin, cos, -30, -40],
  }));
  pagina.node.set(N('Annots'), ctx.obj([ctx.register(ctx.obj({
    Type: 'Annot', Subtype: soort, Rect: [300 - W / 2, 400 - H / 2, 300 + W / 2, 400 + H / 2], RD: [3, 3, 3, 3],
    C: [0, 0, 1], F: 4, BS: ctx.obj({ W: LW, S: 'S' }), Rotation: sleutel, AP: ctx.obj({ N: ap }), ...extra,
  }))]));
  return doc.save();
}

test('draaiSleutelWaarde: elke hoek naar [0, 360)', () => {
  for (const [uit, w] of [[0, 0], [360, 0], [-360, 0], [45, 45], [-20, 340], [350, 350], [-315, 45], [405, 45], [-1e-9, 0], [359.99999, 0], [NaN, 0], [undefined, 0]]) {
    assert.equal(draaiSleutelWaarde(uit), w, String(uit));
  }
  dichtbij(draaiSleutelWaarde(-356.341125), 3.6589, 1e-9, 'uit een echt bestand');
});

for (const rotatie of [0, 90]) {
  for (const hoek of [0, 30, 45, 90, -20, 350]) {
    test(`rechthoek @${hoek}° op /Rotate ${rotatie}: nieuw, tweede save, groter, andere hoek, terug naar 0`, async () => {
      const maat = (b) => (rotatie ? { w: 60, h: b } : { w: b, h: 60 });
      const eerste = await opslaan(await leegBlad({ rotatie }), [{ ...VAK, ...(hoek ? { rotation: hoek } : {}) }]);
      toetsVorm((await lees(eerste))[0], hoek, maat(160), 'nieuw');

      const m = await laad(eerste);
      const tweede = await opslaan(eerste, m);
      assert.equal((await lees(tweede))[0].tekst, (await lees(eerste))[0].tekst, 'tweede save: niets veranderd');

      const groter = await opslaan(tweede, m.map((a) => ({ ...a, width: a.width + 20 })));
      toetsVorm((await lees(groter))[0], hoek, maat(180), 'groter');

      const anders = await opslaan(tweede, m.map((a) => ({ ...a, rotation: 65 })));
      toetsVorm((await lees(anders))[0], 65, maat(160), 'andere hoek');
      const [na] = await laad(anders);
      assert.equal(na.rotation, 65);
      dichtbij(na.width, 160, 0.02, 'heropend: breedte');

      const nul = await opslaan(anders, [{ ...na, rotation: 0 }]);
      toetsVorm((await lees(nul))[0], 0, maat(160), 'terug naar 0');
      assert.equal((await laad(nul))[0].rotation || 0, 0);
    });
  }
}

test('uit een ander programma: onaangeroerd en verplaatst blijft de sleutel zoals hij was, ook buiten [0, 360)', async () => {
  const bron = await vreemd({ hoek: 45, sleutel: -315 });
  const m = await laad(bron);
  assert.equal(m[0].rotation, 45);
  const zelfde = await opslaan(bron, m);
  assert.equal((await lees(zelfde))[0].tekst, (await lees(bron))[0].tekst);
  const [v] = await lees(await opslaan(bron, m.map((a) => ({ ...a, x: a.x + 12 }))));
  assert.equal(v.sleutel, -315);
  assert.deepEqual(v.rd, [3, 3, 3, 3]);
});

test('uit een ander programma: een nieuwe hoek, een nieuwe maat en 0 komen in de sleutel', async () => {
  const bron = await vreemd({ hoek: 45 });
  const m = await laad(bron);
  const maat = { w: m[0].width, h: m[0].height };
  const gedraaid = await opslaan(bron, m.map((a) => ({ ...a, rotation: 30 })));
  toetsVorm((await lees(gedraaid))[0], 30, maat, 'gedraaid');
  // Nog een keer, uit wat de app zelf schreef.
  const m2 = await laad(gedraaid);
  toetsVorm((await lees(await opslaan(gedraaid, m2.map((a) => ({ ...a, rotation: -20 })))))[0], -20, maat, 'nog eens gedraaid');
  // Alleen groter: de appearance is van de app, dus zonder de oude /RD.
  const [groter] = await lees(await opslaan(bron, m.map((a) => ({ ...a, width: a.width + 10 }))));
  toetsVorm(groter, 45, { w: maat.w + 10, h: maat.h }, 'groter');
  const nul = await opslaan(bron, m.map((a) => ({ ...a, rotation: 0 })));
  toetsVorm((await lees(nul))[0], 0, maat, 'terug naar 0');
});

test('een sleutel zonder gedraaide appearance: opent ongedraaid, en verdwijnt zodra de app de vorm tekent', async () => {
  const bron = await vreemd({ hoek: 45, zonderMatrix: true });
  const m = await laad(bron);
  assert.equal(m[0].rotation || 0, 0);
  assert.equal((await lees(await opslaan(bron, m)))[0].sleutel, 45, 'onaangeroerd blijft hij staan');
  for (const wijzig of [{ width: m[0].width + 10 }, { strokeColor: '#ff0000', color: '#ff0000' }]) {
    const uit = await opslaan(bron, [{ ...m[0], ...wijzig }]);
    assert.equal((await lees(uit))[0].sleutel, undefined);
    assert.equal((await laad(uit))[0].rotation || 0, 0);
  }
});

test('een gedraaide rechthoek van een eerdere versie krijgt de sleutel bij opslaan, ook zonder wijziging', async () => {
  const doc = await PDFDocument.load(await opslaan(await leegBlad(), [{ ...VAK, rotation: 30 }]));
  const dict = doc.context.lookup(doc.getPage(0).node.Annots().get(0));
  dict.delete(N('Rotation'));
  const oud = await doc.save();
  const m = await laad(oud);
  const eerste = await opslaan(oud, m);
  toetsVorm((await lees(eerste))[0], 30, { w: 160, h: 60 }, 'aangevuld');
  assert.deepEqual((await laad(eerste)).map((a) => [a.x, a.y, a.width, a.height, a.rotation]), m.map((a) => [a.x, a.y, a.width, a.height, a.rotation]));
  assert.equal((await lees(await opslaan(eerste, await laad(eerste))))[0].tekst, (await lees(eerste))[0].tekst, 'daarna niets meer');

  // Alleen als /OPS_Rotation en de appearance hetzelfde zeggen.
  dict.set(N('OPS_Rotation'), PDFNumber.of(50));
  assert.equal(vulDraaiSleutelAan(doc.context, dict), false);
  dict.delete(N('OPS_Rotation'));
  assert.equal(vulDraaiSleutelAan(doc.context, dict), false);
  assert.equal(dict.get(N('Rotation')), undefined);
});

test('alleen verplaatst: de appearance houdt haar precieze hoek, dus /OPS_Rotation ook, en de maat blijft', async () => {
  for (const type of ['box', 'circle']) {
    const bron = await opslaan(await leegBlad(), [{ ...VAK, type, rotation: 12.5 }]);
    const [m] = await laad(bron);
    const uit = await opslaan(bron, [{ ...m, x: m.x + 15 }]);
    assert.equal((await woordenboeken(uit))[0].dict.get(N('OPS_Rotation')).asNumber(), 12.5, type);
    const [na] = await laad(uit);
    dichtbij(na.width, 160, 0.02, `${type}: breedte`);
    dichtbij(na.height, 60, 0.02, `${type}: hoogte`);
    dichtbij(na.x, m.x + 15, 0.02, `${type}: x`);
  }
});

test('andere soorten: maskeervlak en ellips wel; tekstvak en veelhoek niet', async () => {
  const bytes = await opslaan(await leegBlad(), [
    { ...VAK, id: 'm', type: 'mask', rotation: 30 },
    { ...VAK, id: 'e', type: 'circle', y: 300, rotation: 30 },
    { ...VAK, id: 'p', type: 'polygon', y: 450, sides: 5, rotation: 30 },
    { ...basis, id: 't', type: 'textbox', x: 100, y: 600, width: 150, height: 40, text: 'Tekst', fontSize: 12, rotation: 30 },
  ]);
  assert.equal((await lees(bytes))[0].sleutel, 30, 'maskeervlak');
  toetsVorm((await lees(bytes, '/Circle'))[0], 30, { w: VAK.width, h: VAK.height }, 'ellips');
  for (const soort of ['/Polygon', '/FreeText']) {
    const [v] = await lees(bytes, soort);
    assert.ok(v, soort);
    assert.equal(v.sleutel, undefined, soort);
  }
  const ellips = await vreemd({ soort: 'Circle' });
  const m = await laad(ellips);
  const maat = { w: m[0].width, h: m[0].height };
  toetsVorm((await lees(await opslaan(ellips, [{ ...m[0], rotation: 100 }]), '/Circle'))[0], 100, maat, 'geerfde ellips');
  toetsVorm((await lees(await opslaan(ellips, [{ ...m[0], rotation: 0 }]), '/Circle'))[0], 0, maat, 'geerfde ellips op 0');
});
