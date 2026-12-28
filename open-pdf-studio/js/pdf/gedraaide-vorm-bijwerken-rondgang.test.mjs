// A rotated rectangle or ellipse of an earlier version of the app, saved
// again without a change (#1330, #1439; saver/gedraaide-vorm-bijwerken.js).
//
// Before, the /BBox of its appearance was the bare outline [0 0 w h]: every
// reader clips to the /BBox, so the outer half of the border and the corners
// were cut off. An annotation the user does not change keeps its dictionary
// on save, so such a shape stayed cut until somebody changed it. Now the
// saver gives it room: /BBox half a line width around the outline, /Rect the
// bounding box of that rotated /BBox around the same centre. The app opens
// the shape exactly as before: same place, size and angle.

import assert from 'node:assert/strict';
import test from 'node:test';
import zlib from 'node:zlib';
import { PDFDocument, PDFName, PDFArray, PDFNumber, PDFRef } from 'pdf-lib';
import { opslaan, laad, woordenboeken } from './rondgang.testhulp.mjs';
import { werkOudeGedraaideVormBij } from './saver/gedraaide-vorm-bijwerken.js';
import { padOmhullende } from './loader/elders-gedraaid.js';

const N = (n) => PDFName.of(n);
const dichtbij = (a, b, tol, wat) => assert.ok(Math.abs(a - b) <= tol, `${wat}: ${a} instead of ${b}`);
const LW = 6;
const W = 160, H = 60, CX = 200, CY = 600;
const OP_PAGINA = [CX - (W + LW) / 2, CY - (H + LW) / 2, CX + (W + LW) / 2, CY + (H + LW) / 2];

function getallen(ctx, v) {
  const a = v instanceof PDFRef ? ctx.lookup(v) : v;
  return a instanceof PDFArray ? a.asArray().map((x) => (x instanceof PDFNumber ? x.asNumber() : NaN)) : null;
}
function appearance(ctx, dict) {
  const n = ctx.lookup(ctx.lookup(dict.get(N('AP'))).get(N('N')));
  let bytes = n.contents;
  if (n.dict.get(N('Filter'))?.toString() === '/FlateDecode') bytes = zlib.inflateSync(Buffer.from(bytes));
  return {
    bbox: getallen(ctx, n.dict.get(N('BBox'))),
    matrix: getallen(ctx, n.dict.get(N('Matrix'))),
    inhoud: Buffer.from(bytes).toString('latin1'),
  };
}
const door = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
function omhullende(punten) {
  const xs = punten.map((p) => p[0]), ys = punten.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
const hoeken = ([x0, y0, x1, y1]) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

/** The dictionary a version before the margin wrote for a rotated shape. */
function oudeVorm(ctx, { soort = 'Square', hoek, lw = LW, extra = {}, rectMarge = 0, matrixStaart = [0, 0] }) {
  const r = -hoek * Math.PI / 180;
  const cos = Math.cos(r), sin = Math.sin(r);
  const bw = W * Math.abs(cos) + H * Math.abs(sin) + 2 * rectMarge;
  const bh = W * Math.abs(sin) + H * Math.abs(cos) + 2 * rectMarge;
  const ap = ctx.register(ctx.stream(`${lw} w 0 0 1 RG 0 0 ${W} ${H} re S`, {
    Type: 'XObject', Subtype: 'Form', BBox: [0, 0, W, H],
    Matrix: [cos, sin, -sin, cos, ...matrixStaart].map((v) => parseFloat(v.toFixed(6))),
  }));
  return ctx.obj({
    Type: 'Annot', Subtype: soort, Rect: [CX - bw / 2, CY - bh / 2, CX + bw / 2, CY + bh / 2],
    C: [0, 0, 1], BS: ctx.obj({ W: lw, S: 'S' }), OPS_Rotation: hoek, AP: ctx.obj({ N: ap }), ...extra,
  });
}
async function oudBestand({ soort, hoek, paginaRotatie = 0 }) {
  const doc = await PDFDocument.create();
  const pagina = doc.addPage([595, 842]);
  if (paginaRotatie) pagina.node.set(N('Rotate'), doc.context.obj(paginaRotatie));
  const ctx = doc.context;
  pagina.node.set(N('Annots'), ctx.obj([ctx.register(oudeVorm(ctx, { soort, hoek }))]));
  return doc.save();
}
const maat = (m) => ({ x: m.x, y: m.y, width: m.width, height: m.height, rotation: m.rotation, lineWidth: m.lineWidth });
function zelfdeMaat(a, b, wat) {
  for (const k of ['x', 'y', 'width', 'height', 'rotation', 'lineWidth']) dichtbij(a[k], b[k], 0.001, `${wat}: ${k}`);
}

/** The geometry every reader needs (ISO 32000-1, 12.5.5). */
function toetsRuimte(ctx, dict, wat) {
  const ap = appearance(ctx, dict);
  const rect = getallen(ctx, dict.get(N('Rect')));
  const half = LW / 2;
  // Every painted corner of the border, mitre included, lies within /BBox.
  const [x0, y0] = padOmhullende(ap.inhoud);
  for (const [x, y] of hoeken([x0 - half, y0 - half, x0 + W + half, y0 + H + half])) {
    assert.ok(x >= ap.bbox[0] - 1e-9 && x <= ap.bbox[2] + 1e-9 && y >= ap.bbox[1] - 1e-9 && y <= ap.bbox[3] + 1e-9,
      `${wat}: painted corner (${x}, ${y}) within /BBox ${ap.bbox}`);
  }
  // /Rect is the bounding box of the /BBox through the /Matrix: the reader
  // only shifts the appearance, it does not stretch it.
  const t = omhullende(hoeken(ap.bbox).map((p) => door(ap.matrix, p)));
  dichtbij(rect[2] - rect[0], t[2] - t[0], 0.001, `${wat}: width of /Rect`);
  dichtbij(rect[3] - rect[1], t[3] - t[1], 0.001, `${wat}: height of /Rect`);
  // The centre stays where it was, so the shape is drawn at the same place.
  dichtbij((rect[0] + rect[2]) / 2, CX, 0.001, `${wat}: centre x`);
  dichtbij((rect[1] + rect[3]) / 2, CY, 0.001, `${wat}: centre y`);
  return { ap, rect };
}

for (const paginaRotatie of [0, 90]) {
  for (const soort of ['Square', 'Circle']) {
    for (const hoek of [30, 45, 90, 135, 342]) {
      test(`${soort} of before @${hoek}° on /Rotate ${paginaRotatie}: saved unchanged, the border fits and the shape stays`, async () => {
        const bron = await oudBestand({ soort, hoek, paginaRotatie });
        const voor = await laad(bron);
        assert.equal(voor.length, 1);
        const bronAp = appearance((await woordenboeken(bron)).doc.context, (await woordenboeken(bron))[0].dict);

        const eerste = await opslaan(bron, voor);
        const lijst = await woordenboeken(eerste);
        const { ap, rect } = toetsRuimte(lijst.doc.context, lijst[0].dict, 'first save');
        // In page coordinates (#1439): the unrotated box around the centre.
        assert.deepEqual(ap.bbox, OP_PAGINA);
        // What draws stays: the same content at its new place, the same angle.
        assert.equal(ap.inhoud, bronAp.inhoud.replace('0 0 160 60 re', `${CX - W / 2} ${CY - H / 2} 160 60 re`));
        assert.deepEqual(ap.matrix.slice(0, 4), bronAp.matrix.slice(0, 4));

        const na = await laad(eerste);
        assert.equal(na.length, 1);
        assert.equal(na[0].type, voor[0].type);
        zelfdeMaat(maat(na[0]), maat(voor[0]), 'reopened');

        // A second save changes nothing any more.
        const tweede = await opslaan(eerste, na);
        const lijst2 = await woordenboeken(tweede);
        const ctx2 = lijst2.doc.context;
        assert.deepEqual(appearance(ctx2, lijst2[0].dict).bbox, ap.bbox);
        getallen(ctx2, lijst2[0].dict.get(N('Rect'))).forEach((v, i) => dichtbij(v, rect[i], 1e-6, `second save /Rect ${i}`));
        zelfdeMaat(maat((await laad(tweede))[0]), maat(voor[0]), 'reopened twice');
      });
    }
  }
}

test('a rotated rectangle of before that is only moved gets the room as well', async () => {
  const bron = await oudBestand({ soort: 'Square', hoek: 30 });
  const voor = await laad(bron);
  const verplaatst = voor.map((m) => ({ ...m, x: m.x + 40, y: m.y + 25 }));
  const lijst = await woordenboeken(await opslaan(bron, verplaatst));
  const ctx = lijst.doc.context;
  const ap = appearance(ctx, lijst[0].dict);
  assert.deepEqual(ap.bbox, OP_PAGINA.map((v, i) => v + (i % 2 ? -25 : 40)));
  const rect = getallen(ctx, lijst[0].dict.get(N('Rect')));
  const t = omhullende(hoeken(ap.bbox).map((p) => door(ap.matrix, p)));
  dichtbij(rect[2] - rect[0], t[2] - t[0], 0.001, 'width of /Rect');
  dichtbij(rect[3] - rect[1], t[3] - t[1], 0.001, 'height of /Rect');
  dichtbij((rect[0] + rect[2]) / 2, CX + 40, 0.001, 'centre x');
  dichtbij((rect[1] + rect[3]) / 2, CY - 25, 0.001, 'centre y');
  const [na] = await laad(await opslaan(bron, verplaatst));
  zelfdeMaat(maat(na), maat(verplaatst[0]), 'reopened');
});

test('werkOudeGedraaideVormBij leaves everything else alone', async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const zelfde = (dict, wat) => {
    const voor = dict.toString() + ctx.lookup(ctx.lookup(dict.get(N('AP'))).get(N('N'))).dict.toString();
    assert.equal(werkOudeGedraaideVormBij(ctx, dict), false, wat);
    assert.equal(dict.toString() + ctx.lookup(ctx.lookup(dict.get(N('AP'))).get(N('N'))).dict.toString(), voor, wat);
  };
  // The form of before: changed once, and then no more.
  const oud = oudeVorm(ctx, { hoek: 30 });
  assert.equal(werkOudeGedraaideVormBij(ctx, oud), true);
  toetsRuimte(ctx, oud, 'in place');
  zelfde(oud, 'already has the room');

  const zonderSleutel = oudeVorm(ctx, { hoek: 30 });
  zonderSleutel.delete(N('OPS_Rotation'));
  zelfde(zonderSleutel, 'not rotated by the app');
  zelfde(oudeVorm(ctx, { hoek: 30, lw: 0 }), 'no border');
  zelfde(oudeVorm(ctx, { hoek: 30, rectMarge: 4 }), 'a /Rect of another size');
  zelfde(oudeVorm(ctx, { hoek: 30, matrixStaart: [12, 5] }), 'a /Matrix that also moves');
  zelfde(oudeVorm(ctx, { hoek: 30, soort: 'Polygon' }), 'another kind of annotation');
  const zonderAp = oudeVorm(ctx, { hoek: 30 });
  zonderAp.delete(N('AP'));
  assert.equal(werkOudeGedraaideVormBij(ctx, zonderAp), false);
  assert.equal(werkOudeGedraaideVormBij(ctx, null), false);
});
