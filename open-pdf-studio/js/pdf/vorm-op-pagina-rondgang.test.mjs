// A rectangle and ellipse drawn in page coordinates (#1439; saver/vorm-op-pagina.js),
// and shapes of the app that another editor turned further, with the real saver
// and loader. That editor takes the /BBox of the appearance for the place of the
// unrotated shape on the page; its files are rebuilt here from what it wrote.

import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName, PDFArray, PDFNumber, decodePDFRawStream } from 'pdf-lib';
import { leegBlad, opslaan, laad, woordenboeken } from './rondgang.testhulp.mjs';
import { verschuifInhoud, zetVormOpPagina } from './saver/vorm-op-pagina.js';
import { eigenBBoxInzet } from './vorm-rand-inzet.js';

const N = (n) => PDFName.of(n);
const dichtbij = (a, b, tol, wat) => assert.ok(Math.abs(a - b) <= tol, `${wat}: ${a} instead of ${b}`);
const getallen = (ctx, v) => { const o = ctx.lookup(v); return o instanceof PDFArray ? o.asArray().map((x) => x.asNumber()) : null; };
const LW = 4;
const basis = { page: 1, color: '#0000ff', strokeColor: '#0000ff', lineWidth: LW, borderStyle: 'solid', opacity: 1, author: 'User' };
const VORM = { ...basis, id: 'v', x: 120, y: 150, width: 160, height: 60 };
const HOEK = { ...basis, id: 'p', type: 'polygon', x: 200, y: 200, width: 100, height: 80, sides: 4,
  points: [{ x: 200, y: 200 }, { x: 300, y: 210 }, { x: 290, y: 280 }, { x: 210, y: 270 }] };

function vormVan(ctx, dict) {
  const s = ctx.lookup(ctx.lookup(dict.get(N('AP'))).get(N('N')));
  return {
    dict: s.dict, bbox: getallen(ctx, s.dict.get(N('BBox'))), matrix: getallen(ctx, s.dict.get(N('Matrix'))) || [1, 0, 0, 1, 0, 0],
    inhoud: Buffer.from(decodePDFRawStream(s).decode()).toString('latin1'), rect: getallen(ctx, dict.get(N('Rect'))),
    hoek: ctx.lookup(dict.get(N('Rotation')))?.asNumber?.(),
  };
}
async function eerste(bytes) {
  const lijst = await woordenboeken(bytes);
  return vormVan(lijst.doc.context, lijst[0].dict);
}
const door = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
function omhullende(m, [x0, y0, x1, y1]) {
  const p = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => door(m, x, y));
  return [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))];
}
/** /BBox around the centre of /Rect; the turned box starts at 0,0 and is as large as /Rect. */
function toetsOpPagina(v, wat) {
  for (const i of [0, 1]) dichtbij((v.bbox[i] + v.bbox[i + 2]) / 2, (v.rect[i] + v.rect[i + 2]) / 2, 0.01, `${wat}: centre ${i}`);
  [0, 0, v.rect[2] - v.rect[0], v.rect[3] - v.rect[1]].forEach((x, i) => dichtbij(omhullende(v.matrix, v.bbox)[i], x, 0.01, `${wat}: turned box ${i}`));
}
const zelfde = (a, b, wat) => ['x', 'y', 'width', 'height', 'rotation', 'lineWidth'].forEach((k) => dichtbij(a[k] || 0, b[k] || 0, 0.02, `${wat}: ${k}`));

for (const type of ['box', 'circle', 'mask']) {
  for (const rotatie of [0, 90]) {
    for (const rotation of [0, 12, 90, 200]) {
      test(`${type} @${rotation} on a page with /Rotate ${rotatie}: in page coordinates, same shape back`, async () => {
        const bron = { ...VORM, type, ...(rotation ? { rotation } : {}) };
        const een = await opslaan(await leegBlad({ rotatie }), [bron]);
        const v = await eerste(een);
        toetsOpPagina(v, 'new');
        assert.equal(v.hoek, rotation || undefined, '/Rotation');
        const m = await laad(een);
        zelfde(m[0], bron, 'reopened');
        const twee = await opslaan(een, m);
        assert.deepEqual((await eerste(twee)).bbox, v.bbox, 'saved again: nothing changes');
        zelfde((await laad(twee))[0], bron, 'after a second save');
        const verplaatst = await opslaan(een, m.map((a) => ({ ...a, x: a.x + 40, y: a.y + 15 })));
        if (rotation) toetsOpPagina(await eerste(verplaatst), 'moved');
        zelfde((await laad(verplaatst))[0], { ...bron, x: bron.x + 40, y: bron.y + 15 }, 'moved');
      });
    }
  }
}

test('without a border, and with a cross', async () => {
  for (const extra of [{ noStroke: true, fillColor: '#ff0000' }, { cross: true }]) {
    const bytes = await opslaan(await leegBlad(), [{ ...VORM, type: 'box', rotation: 25, ...extra }]);
    toetsOpPagina(await eerste(bytes), JSON.stringify(extra));
    const [m] = await laad(bytes);
    for (const k of ['x', 'y', 'width', 'height', 'rotation']) dichtbij(m[k], { ...VORM, rotation: 25 }[k], 0.02, `${JSON.stringify(extra)}: ${k}`);
  }
});

/** The form of 2026.52.7: drawn from the origin, with the border in the /BBox. */
async function vanafNul(soort, hoek, { extra = {} } = {}) {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const r = -hoek * Math.PI / 180, cos = Math.cos(r), sin = Math.sin(r), w = 160, h = 60, half = LW / 2;
  const W = (w + LW) * Math.abs(cos) + (h + LW) * Math.abs(sin), H = (w + LW) * Math.abs(sin) + (h + LW) * Math.abs(cos);
  const ap = ctx.register(ctx.stream(`${LW} w 0 0 1 RG 0 0 ${w} ${h} re S`, { Type: 'XObject', Subtype: 'Form', BBox: [-half, -half, w + half, h + half], Matrix: [cos, sin, -sin, cos, 0, 0] }));
  doc.addPage([595, 842]).node.set(N('Annots'), ctx.obj([ctx.register(ctx.obj({
    Type: 'Annot', Subtype: soort, Rect: [200 - W / 2, 600 - H / 2, 200 + W / 2, 600 + H / 2], C: [0, 0, 1], F: 4,
    BS: ctx.obj({ W: LW, S: 'S' }), OPS_Rotation: hoek, AP: ctx.obj({ N: ap }), ...extra,
  }))]));
  return doc.save();
}

test('a file of an earlier version opens the same and is brought up to date on save', async () => {
  for (const [soort, extra] of [['Square', { Rotation: 12 }], ['Square', {}], ['Circle', {}]]) {
    const oud = await vanafNul(soort, 12, { extra });
    const m = await laad(oud);
    zelfde(m[0], { x: 120, y: 842 - 630, width: 160, height: 60, rotation: 12, lineWidth: LW }, `${soort} opened`);
    const nieuw = await opslaan(oud, m);
    const v = await eerste(nieuw);
    toetsOpPagina(v, soort);
    assert.equal(v.hoek, 12, `${soort}: /Rotation`);
    zelfde((await laad(nieuw))[0], m[0], `${soort} saved`);
  }
});

test('turned further in another editor: rectangle, ellipse and polygon open with the new angle', async () => {
  // It keeps /OPS_Rotation, turns the unrotated /BBox to its own angle, and
  // leaves the /Vertices of a polygon, which the app wrote already turned.
  for (const [type, bron, verwacht] of [['box', VORM, 22], ['circle', VORM, 22], ['polygon', HOEK, 34]]) {
    const bytes = await opslaan(await leegBlad(), [{ ...bron, type, rotation: 12 }]);
    const doc = await PDFDocument.load(bytes);
    const ctx = doc.context;
    const dict = ctx.lookup(ctx.lookup(doc.getPage(0).node.get(N('Annots'))).get(0));
    const v = vormVan(ctx, dict);
    const midden = [(v.bbox[0] + v.bbox[2]) / 2, (v.bbox[1] + v.bbox[3]) / 2];
    const r = -22 * Math.PI / 180, L = [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r)];
    const los = omhullende([...L, 0, 0], v.bbox);
    const [mx, my] = door([...L, 0, 0], ...midden);
    const W = los[2] - los[0], H = los[3] - los[1];
    v.dict.set(N('Matrix'), ctx.obj([...L, W / 2 - mx, H / 2 - my]));
    dict.set(N('Rect'), ctx.obj([midden[0] - W / 2, midden[1] - H / 2, midden[0] + W / 2, midden[1] + H / 2]));
    dict.set(N('Rotation'), PDFNumber.of(22));
    const [m] = await laad(await doc.save());
    dichtbij(m.rotation, verwacht, 0.05, `${type}: angle`);
    dichtbij(m.width, bron.width, 0.1, `${type}: width`);
    dichtbij(m.height, bron.height, 0.1, `${type}: height`);
    if (type !== 'polygon') {
      dichtbij(m.x + m.width / 2, bron.x + bron.width / 2, 0.1, `${type}: centre x`);
      dichtbij(m.y + m.height / 2, bron.y + bron.height / 2, 0.1, `${type}: centre y`);
      continue;
    }
    // The corners as drawn: those the file has, turned 22 degrees around the
    // middle of the appearance, as every reader shows them.
    const draai = (p, cx, cy, g) => { const t = g * Math.PI / 180, x = p.x - cx, y = p.y - cy; return { x: cx + x * Math.cos(t) - y * Math.sin(t), y: cy + x * Math.sin(t) + y * Math.cos(t) }; };
    const punten = getallen(ctx, dict.get(N('Vertices')));
    m.points.map((p) => draai(p, m.x + m.width / 2, m.y + m.height / 2, m.rotation)).forEach((p, i) => {
      const w = draai({ x: punten[2 * i], y: 842 - punten[2 * i + 1] }, midden[0], 842 - midden[1], 22);
      dichtbij(p.x, w.x, 0.1, `corner ${i} x`);
      dichtbij(p.y, w.y, 0.1, `corner ${i} y`);
    });
  }
});

test('verschuifInhoud: numbers for plain paths, a cm for the rest, nothing for a pattern', () => {
  assert.equal(verschuifInhoud('[3 2] 0 d 2 w 0 0 10 5 re W n 0 0 m 1 2 3 4 5 6 c S', 100, 200),
    '[3 2] 0 d 2 w 100 200 10 5 re W n 100 200 m 101 202 103 204 105 206 c S');
  assert.equal(verschuifInhoud('/GS0 gs 0 0 m', 1, 2), '1 0 0 1 1 2 cm\n/GS0 gs 0 0 m');
  assert.equal(verschuifInhoud('/Pattern cs /P0 scn 0 0 5 5 re f', 1, 2), null);
});

test('an appearance that a reader stretches or skews is left alone', async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const maak = (bbox, Matrix, Rect) => ctx.obj({ Subtype: 'Square', Rect, AP: ctx.obj({ N: ctx.register(ctx.stream('0 0 5 5 re S', { BBox: bbox, ...(Matrix ? { Matrix } : {}) })) }) });
  assert.equal(zetVormOpPagina(ctx, maak([0, 0, 5, 5], null, [10, 10, 25, 25])), false, 'stretched');
  assert.equal(zetVormOpPagina(ctx, maak([0, 0, 5, 5], [1, 0, 0.5, 1, 0, 0], [10, 10, 17.5, 15])), false, 'skewed');
  assert.equal(zetVormOpPagina(ctx, maak([0, 0, 5, 5], null, [10, 10, 15, 15])), true, 'plain');
});

test('eigenBBoxInzet: page coordinates, from the origin, and the oldest form', () => {
  const rect = [100, 100, 204, 164];
  assert.equal(eigenBBoxInzet({ bbox: rect, rect, lijndikte: 4 }), 2);
  assert.equal(eigenBBoxInzet({ bbox: rect, rect, rd: [2, 2, 2, 2], lijndikte: 4 }), 4);
  assert.equal(eigenBBoxInzet({ bbox: [-2, -2, 102, 62], rect, lijndikte: 4 }), 2);
  assert.equal(eigenBBoxInzet({ bbox: [0, 0, 100, 60], rect, lijndikte: 4 }), 0);
  assert.equal(eigenBBoxInzet({ bbox: [50, 70, 154, 134], rect, lijndikte: 4 }), 2, 'moved elsewhere, appearance kept');
  assert.equal(eigenBBoxInzet({ bbox: null, rect, lijndikte: 4 }), 0);
});
