// Gedraaide vormen in andere PDF-lezers en uit andere PDF-programma's (#1330).
//
// 1. Wat de app schrijft: een gedraaide rechthoek, ellips of maskeervlak
//    draait in de appearance (/Matrix) en /Rect is de omhullende. De /BBox
//    knipt in de ruimte van de vorm, dus de rand moet erbinnen vallen: een
//    halve lijndikte rondom de hartlijn. Zonder die marge knipte elke lezer de
//    buitenste helft van de rand en de hoeken af. /Rect is precies de
//    omhullende van die gedraaide /BBox, zodat geen lezer de appearance
//    oprekt. Ook: de /BBox van een inktstreek is even groot als /Rect, en de
//    /Rect van een veelhoek bevat de punten van scherpe hoeken.
// 2. Wat een ander programma schrijft: punten (/Vertices, /InkList, /L)
//    ongedraaid met de draaiing in de appearance of in /Rotate, en een
//    rechthoek met de hoek in /Rotate. De app toont ze zoals de appearance,
//    een veelhoek en rechthoek met hun hoek in het eigenschappenpaneel.

import assert from 'node:assert/strict';
import test from 'node:test';
import zlib from 'node:zlib';
import { PDFDocument, PDFName, PDFArray, PDFNumber, PDFRef } from 'pdf-lib';
import { leegBlad, opslaan, laad, woordenboeken } from './rondgang.testhulp.mjs';
import { bouwVreemdBestand, bouwRotatieSleutelVakken, ZIGZAG, INKT, LIJN } from './vreemde-draaiing.testhulp.mjs';
import { omhullendeMaat } from './loader/gedraaide-vorm-maat.js';

const dichtbij = (a, b, tol, wat) => assert.ok(Math.abs(a - b) <= tol, `${wat}: ${a} i.p.v. ${b}`);
const norm = (g) => ((g % 360) + 360) % 360;

function getallen(ctx, v) {
  const a = v instanceof PDFRef ? ctx.lookup(v) : v;
  return a instanceof PDFArray ? a.asArray().map((x) => (x instanceof PDFNumber ? x.asNumber() : NaN)) : null;
}
function appearance(ctx, dict) {
  const n = ctx.lookup(ctx.lookup(dict.get(PDFName.of('AP'))).get(PDFName.of('N')));
  let bytes = n.contents;
  if (n.dict.get(PDFName.of('Filter'))?.toString() === '/FlateDecode') bytes = zlib.inflateSync(Buffer.from(bytes));
  return {
    bbox: getallen(ctx, n.dict.get(PDFName.of('BBox'))),
    matrix: getallen(ctx, n.dict.get(PDFName.of('Matrix'))) || [1, 0, 0, 1, 0, 0],
    inhoud: Buffer.from(bytes).toString('latin1'),
  };
}
/** Omhullende van de /BBox door de /Matrix (PDF 32000-1, 12.5.5). */
function getransformeerdeBBox({ bbox, matrix: m }) {
  const pt = [[bbox[0], bbox[1]], [bbox[2], bbox[1]], [bbox[2], bbox[3]], [bbox[0], bbox[3]]]
    .map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  const xs = pt.map((p) => p[0]), ys = pt.map((p) => p[1]);
  return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}
const subtype = (dict) => dict.get(PDFName.of('Subtype'))?.toString();

// ── 1. wat de app schrijft ─────────────────────────────────────────────────

const LW = 6;
const basis = {
  page: 1, color: '#0000ff', strokeColor: '#0000ff', fillColor: '#ffe0cc',
  lineWidth: LW, borderStyle: 'solid', opacity: 1, author: 'User',
};
const VORMEN = [
  { id: 'vak', type: 'box', x: 120, y: 150, width: 160, height: 60 },
  { id: 'ellips', type: 'circle', x: 320, y: 300, width: 150, height: 70 },
  { id: 'masker', type: 'mask', x: 120, y: 500, width: 120, height: 50 },
];

for (const paginaRotatie of [0, 90]) {
  for (const hoek of [30, 45, 135, 342]) {
    test(`gedraaide vormen @${hoek}° op /Rotate ${paginaRotatie}: de rand valt binnen /BBox en /Rect, en de maat blijft`, async () => {
      const modellen = VORMEN.map((v) => ({ ...basis, ...v, rotation: hoek }));
      let bytes = await leegBlad({ rotatie: paginaRotatie });
      let huidig = modellen;
      for (let ronde = 1; ronde <= 2; ronde++) {
        bytes = await opslaan(bytes, huidig);
        const lijst = await woordenboeken(bytes);
        const ctx = lijst.doc.context;
        const vormen = lijst.filter(({ dict }) => ['/Square', '/Circle'].includes(subtype(dict)));
        assert.equal(vormen.length, 3, `ronde ${ronde}: drie vormen`);
        for (const { dict } of vormen) {
          const wat = `ronde ${ronde} ${subtype(dict)}`;
          const ap = appearance(ctx, dict);
          // De marge: een halve lijndikte aan elke kant van de hartlijn.
          const half = LW / 2;
          dichtbij(ap.bbox[0], -half, 1e-6, `${wat}: /BBox links`);
          dichtbij(ap.bbox[1], -half, 1e-6, `${wat}: /BBox onder`);
          const rect = getallen(ctx, dict.get(PDFName.of('Rect')));
          const t = getransformeerdeBBox(ap);
          // /Rect is de omhullende van de gedraaide /BBox: niets wordt opgerekt.
          dichtbij(rect[2] - rect[0], t.w, 0.01, `${wat}: /Rect-breedte = gedraaide /BBox`);
          dichtbij(rect[3] - rect[1], t.h, 0.01, `${wat}: /Rect-hoogte = gedraaide /BBox`);
          // De draaiing van de appearance is die van de vorm.
          const alfa = Math.atan2(ap.matrix[1], ap.matrix[0]) * 180 / Math.PI;
          dichtbij(norm(-alfa), norm(hoek), 1e-3, `${wat}: hoek in /Matrix`);
          // Zonder /Rotate: die zou een lezer de appearance nog eens laten draaien.
          assert.equal(dict.get(PDFName.of('Rotate')), undefined, `${wat}: geen /Rotate`);
        }
        huidig = await laad(bytes);
        for (const v of VORMEN) {
          const [m] = huidig.filter((a) => a.type === v.type);
          const wat = `ronde ${ronde} ${v.type}`;
          assert.ok(m, `${wat}: terug`);
          dichtbij(norm(m.rotation), norm(hoek), 0.01, `${wat}: hoek`);
          dichtbij(m.width, v.width, 0.02, `${wat}: breedte`);
          dichtbij(m.height, v.height, 0.02, `${wat}: hoogte`);
          dichtbij(m.x + m.width / 2, v.x + v.width / 2, 0.02, `${wat}: midden x`);
          dichtbij(m.y + m.height / 2, v.y + v.height / 2, 0.02, `${wat}: midden y`);
        }
      }
    });
  }
}

test('een gedraaide rechthoek uit een oudere versie (/BBox [0 0 w h], /Rect zonder rand) opent met dezelfde maat', async () => {
  const doc = await PDFDocument.create();
  const pagina = doc.addPage([595, 842]);
  const ctx = doc.context;
  const w = 160, h = 60, cx = 200, cy = 600, hoek = 30;
  const o = omhullendeMaat(w, h, hoek);
  const r = -hoek * Math.PI / 180;
  const ap = ctx.register(ctx.stream(`${LW} w 0 0 1 RG 0 0 ${w} ${h} re S`, {
    Type: 'XObject', Subtype: 'Form', BBox: [0, 0, w, h],
    Matrix: [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0],
  }));
  const annot = ctx.register(ctx.obj({
    Type: 'Annot', Subtype: 'Square', Rect: [cx - o.width / 2, cy - o.height / 2, cx + o.width / 2, cy + o.height / 2],
    C: [0, 0, 1], BS: ctx.obj({ W: LW, S: 'S' }), OPS_Rotation: hoek, AP: ctx.obj({ N: ap }),
  }));
  pagina.node.set(PDFName.of('Annots'), ctx.obj([annot]));
  const [m] = await laad(await doc.save());
  assert.equal(m.type, 'box');
  dichtbij(m.rotation, hoek, 1e-9, 'hoek');
  dichtbij(m.width, w, 0.01, 'breedte');
  dichtbij(m.height, h, 0.01, 'hoogte');
  dichtbij(m.x + m.width / 2, cx, 0.01, 'midden x');
  dichtbij(m.y + m.height / 2, 842 - cy, 0.01, 'midden y');
});

test('inkt: de /BBox is even groot als /Rect, zodat de streek niet wordt opgerekt of afgeknipt', async () => {
  const pad = [{ x: 60, y: 480 }, { x: 100, y: 520 }, { x: 140, y: 470 }, { x: 200, y: 530 }];
  const bytes = await opslaan(await leegBlad(), [{ ...basis, id: 'inkt', type: 'draw', fillColor: null, path: pad }]);
  const lijst = await woordenboeken(bytes);
  const [{ dict }] = lijst.filter(({ dict: d }) => subtype(d) === '/Ink');
  const ctx = lijst.doc.context;
  const rect = getallen(ctx, dict.get(PDFName.of('Rect')));
  const ap = appearance(ctx, dict);
  dichtbij(ap.bbox[2] - ap.bbox[0], rect[2] - rect[0], 1e-6, '/BBox-breedte = /Rect');
  dichtbij(ap.bbox[3] - ap.bbox[1], rect[3] - rect[1], 1e-6, '/BBox-hoogte = /Rect');
  // Elk punt een halve lijndikte binnen /BBox.
  const pt = [...ap.inhoud.matchAll(/(-?[\d.]+) (-?[\d.]+) [ml]\b/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.equal(pt.length, pad.length);
  for (const [x, y] of pt) {
    assert.ok(x - LW / 2 >= ap.bbox[0] && x + LW / 2 <= ap.bbox[2], `x ${x} binnen /BBox`);
    assert.ok(y - LW / 2 >= ap.bbox[1] && y + LW / 2 <= ap.bbox[3], `y ${y} binnen /BBox`);
  }
});

test('veelhoek: /Rect bevat de punt van een scherpe hoek', async () => {
  const bytes = await opslaan(await leegBlad(), [
    { ...basis, id: 'drie', type: 'polygon', x: 300, y: 200, width: 140, height: 70, sides: 3, rotation: 30 },
  ]);
  const lijst = await woordenboeken(bytes);
  const [{ dict }] = lijst.filter(({ dict: d }) => subtype(d) === '/Polygon');
  const ctx = lijst.doc.context;
  const rect = getallen(ctx, dict.get(PDFName.of('Rect')));
  const v = getallen(ctx, dict.get(PDFName.of('Vertices')));
  const n = v.length / 2;
  for (let i = 0; i < n; i++) {
    const p = [v[2 * i], v[2 * i + 1]];
    const a = [v[2 * ((i + n - 1) % n)] - p[0], v[2 * ((i + n - 1) % n) + 1] - p[1]];
    const b = [v[2 * ((i + 1) % n)] - p[0], v[2 * ((i + 1) % n) + 1] - p[1]];
    const la = Math.hypot(...a), lb = Math.hypot(...b);
    const halve = Math.acos((a[0] * b[0] + a[1] * b[1]) / (la * lb)) / 2;
    const afstand = LW / 2 / Math.sin(halve);
    if (afstand / (LW / 2) > 10) continue; // voorbij de verstekgrens: afgeschuind
    const bis = [a[0] / la + b[0] / lb, a[1] / la + b[1] / lb];
    const lbis = Math.hypot(...bis);
    const tip = [p[0] - bis[0] / lbis * afstand, p[1] - bis[1] / lbis * afstand];
    assert.ok(tip[0] >= rect[0] - 1e-6 && tip[0] <= rect[2] + 1e-6 && tip[1] >= rect[1] - 1e-6 && tip[1] <= rect[3] + 1e-6,
      `hoek ${i}: punt (${tip}) binnen /Rect ${rect}`);
  }
});

// ── 2. uit een ander programma ─────────────────────────────────────────────

const naarScherm = (lijst, paginaRotatie) => {
  const uit = [];
  for (let i = 0; i < lijst.length; i += 2) {
    const [x, y] = [lijst[i], lijst[i + 1]];
    uit.push(paginaRotatie === 90 ? { x: y, y: x } : { x, y: 842 - y });
  }
  return uit;
};
function zelfdePunten(werkelijk, verwacht, wat, tol = 0.01) {
  assert.equal(werkelijk.length, verwacht.length, `${wat}: aantal punten`);
  werkelijk.forEach((p, i) => {
    dichtbij(p.x, verwacht[i].x, tol, `${wat} punt ${i} x`);
    dichtbij(p.y, verwacht[i].y, tol, `${wat} punt ${i} y`);
  });
}

for (const paginaRotatie of [0, 90]) {
  test(`ander programma, /Rotate ${paginaRotatie}: gedraaide punten staan waar de appearance ze tekent`, async () => {
    const { bytes, verwacht } = await bouwVreemdBestand({ hoek: 45, paginaRotatie });
    const modellen = await laad(bytes);
    const polylijnen = modellen.filter((m) => m.type === 'polyline');
    assert.equal(polylijnen.length, 2);
    // /Matrix-draaiing en `cm`-draaiing.
    const verwachtMatrix = naarScherm(verwacht['polylijn-matrix'], paginaRotatie);
    const verwachtCm = naarScherm(verwacht['polylijn-cm'], paginaRotatie);
    const kies = (v) => polylijnen.find((p) => Math.abs(p.points[0].x - v[0].x) < 0.5 && Math.abs(p.points[0].y - v[0].y) < 0.5);
    zelfdePunten(kies(verwachtMatrix)?.points || [], verwachtMatrix, 'polylijn met /Matrix');
    zelfdePunten(kies(verwachtCm)?.points || [], verwachtCm, 'polylijn met cm');
    const [inkt] = modellen.filter((m) => m.type === 'draw');
    zelfdePunten(inkt.path, naarScherm(verwacht['inkt-matrix'], paginaRotatie), 'inkt');
    const [lijn] = modellen.filter((m) => m.type === 'line');
    const [ls, le] = naarScherm(verwacht['lijn-matrix'], paginaRotatie);
    zelfdePunten([{ x: lijn.startX, y: lijn.startY }, { x: lijn.endX, y: lijn.endY }], [ls, le], 'lijn');

    // Veelhoek met de hoek alleen in /Rotate: gedraaid, met de hoek in het
    // eigenschappenpaneel (45° tegen de klok in = 315° met de klok mee).
    const [veelhoek] = modellen.filter((m) => m.type === 'polygon');
    dichtbij(norm(veelhoek.rotation), 315, 0.01, 'hoek van de veelhoek');
    // Rechthoek met /Rotate 30 (tegen de klok in): 330° op het scherm, met zijn echte maat.
    const [vak] = modellen.filter((m) => m.type === 'box');
    dichtbij(norm(vak.rotation - paginaRotatie), 330, 0.01, 'hoek van de rechthoek');
    const r = verwacht['rechthoek-rotate'];
    const [mid] = naarScherm([r.cx, r.cy], paginaRotatie);
    dichtbij(vak.x + vak.width / 2, mid.x, 0.01, 'midden x');
    dichtbij(vak.y + vak.height / 2, mid.y, 0.01, 'midden y');

    // Onaangeroerd opgeslagen: het woordenboek blijft zoals het was
    // (saver/bron-behoud.js), en heropend draait niets een tweede keer.
    const onaangeroerd = await laad(await opslaan(bytes, modellen));
    const kies2 = (lijst, v) => lijst.filter((m) => m.type === 'polyline')
      .find((p) => Math.abs(p.points[0].x - v[0].x) < 0.5 && Math.abs(p.points[0].y - v[0].y) < 0.5);
    zelfdePunten(kies2(onaangeroerd, verwachtMatrix)?.points || [], verwachtMatrix, 'onaangeroerd heropend');
    dichtbij(norm(onaangeroerd.find((m) => m.type === 'polygon').rotation), 315, 0.01, 'onaangeroerd: hoek veelhoek');

    // Veranderd (een andere kleur): de app schrijft ze opnieuw, met de
    // gedraaide punten in het bestand.
    const terug = await opslaan(bytes, modellen.map((m) => ({ ...m, color: '#ff0000', strokeColor: '#ff0000' })));
    const lijst = await woordenboeken(terug);
    const ctx = lijst.doc.context;
    const vertices = lijst.filter(({ dict }) => subtype(dict) === '/PolyLine')
      .map(({ dict }) => getallen(ctx, dict.get(PDFName.of('Vertices'))));
    for (const naam of ['polylijn-matrix', 'polylijn-cm']) {
      const v = verwacht[naam];
      const gevonden = vertices.find((w) => Math.abs(w[0] - v[0]) < 0.01 && Math.abs(w[1] - v[1]) < 0.01);
      assert.ok(gevonden, `${naam}: gedraaide /Vertices in het opgeslagen bestand`);
      gevonden.forEach((x, i) => dichtbij(x, v[i], 0.01, `${naam} /Vertices ${i}`));
    }
    const pg = lijst.find(({ dict }) => subtype(dict) === '/Polygon');
    const pv = getallen(ctx, pg.dict.get(PDFName.of('Vertices')));
    const vv = verwacht['veelhoek-rotate'];
    pv.forEach((x, i) => dichtbij(x, vv[i], 0.01, `veelhoek /Vertices ${i}`));

    // En nog een keer heropend: niets draait een tweede keer.
    const tweede = await laad(terug);
    zelfdePunten(kies2(tweede, verwachtMatrix)?.points || [], verwachtMatrix, 'tweede keer');
    dichtbij(norm(tweede.find((m) => m.type === 'polygon').rotation), 315, 0.01, 'tweede keer: hoek veelhoek');
    const vak2 = tweede.find((m) => m.type === 'box');
    dichtbij(norm(vak2.rotation - paginaRotatie), 330, 0.01, 'tweede keer: hoek rechthoek');
    dichtbij(vak2.width, vak.width, 0.02, 'tweede keer: breedte rechthoek');
  });
}

test('ander programma: punten die al gedraaid zijn, met de hoek ook in /Rotate, draaien niet nog eens', async () => {
  const doc = await PDFDocument.create();
  const pagina = doc.addPage([595, 842]);
  const ctx = doc.context;
  const xs = ZIGZAG.filter((_, i) => i % 2 === 0), ys = ZIGZAG.filter((_, i) => i % 2 === 1);
  const rect = [Math.min(...xs) - 2, Math.min(...ys) - 2, Math.max(...xs) + 2, Math.max(...ys) + 2];
  const annot = ctx.register(ctx.obj({
    Type: 'Annot', Subtype: 'PolyLine', Rect: rect, Vertices: ZIGZAG, C: [0, 0, 1], Rotate: 45, BS: ctx.obj({ W: 2 }),
    AP: ctx.obj({ N: ctx.register(ctx.stream(`2 w 0 0 1 RG ${ZIGZAG[0]} ${ZIGZAG[1]} m ${ZIGZAG[2]} ${ZIGZAG[3]} l S`, {
      Type: 'XObject', Subtype: 'Form', BBox: rect })) }),
  }));
  pagina.node.set(PDFName.of('Annots'), ctx.obj([annot]));
  const [m] = await laad(await doc.save());
  zelfdePunten(m.points, naarScherm(ZIGZAG, 0), 'zoals in het bestand');
});

test('ander programma: inkt en lijn zonder draaiing blijven zoals ze zijn', async () => {
  const doc = await PDFDocument.create();
  const pagina = doc.addPage([595, 842]);
  const ctx = doc.context;
  const omh = (l) => { const x = l.filter((_, i) => i % 2 === 0), y = l.filter((_, i) => i % 2 === 1); return [Math.min(...x) - 3, Math.min(...y) - 3, Math.max(...x) + 3, Math.max(...y) + 3]; };
  const ap = (r) => ctx.obj({ N: ctx.register(ctx.stream('0 0 m 1 1 l S', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, r[2] - r[0], r[3] - r[1]] })) });
  const inkt = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Ink', Rect: omh(INKT), InkList: [INKT], C: [0, 0, 1], AP: ap(omh(INKT)) }));
  const lijn = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Line', Rect: omh(LIJN), L: LIJN, C: [0, 0, 1], AP: ap(omh(LIJN)) }));
  pagina.node.set(PDFName.of('Annots'), ctx.obj([inkt, lijn]));
  const modellen = await laad(await doc.save());
  zelfdePunten(modellen.find((m) => m.type === 'draw').path, naarScherm(INKT, 0), 'inkt');
  const l = modellen.find((m) => m.type === 'line');
  zelfdePunten([{ x: l.startX, y: l.startY }, { x: l.endX, y: l.endY }], naarScherm(LIJN, 0), 'lijn');
});

// ── 3. /Rotation als enige bron van de hoek (#1456) ────────────────────────

const nummer = (ctx, dict, naam) => {
  const v = dict.get(PDFName.of(naam));
  const n = v instanceof PDFRef ? ctx.lookup(v) : v;
  return n instanceof PDFNumber ? n.asNumber() : null;
};

test('ander programma: /Rotation op een vorm met ongedraaide appearance laadt en blijft', async () => {
  const { bytes, vak, zonderBBox, controle } = await bouwRotatieSleutelVakken();
  const modellen = await laad(bytes);
  const vakken = modellen.filter((m) => m.type === 'box');
  assert.equal(vakken.length, 3, 'drie rechthoeken');
  const midden = (m) => [m.x + m.width / 2, m.y + m.height / 2];
  const bij = (cx, cy) => vakken.find((m) => {
    const [x, y] = midden(m);
    return Math.abs(x - cx) < 0.5 && Math.abs(y - cy) < 0.5;
  });

  const gedraaid = bij(300, 242);
  assert.ok(gedraaid, 'de rechthoek met /Rotation terug');
  dichtbij(gedraaid.rotation, vak.hoek, 0.01, 'hoek uit /Rotation');
  // De maat komt uit de /BBox, niet uit de omhullende van /Rect.
  dichtbij(gedraaid.width, vak.width, 0.02, 'breedte uit /BBox');
  dichtbij(gedraaid.height, vak.height, 0.02, 'hoogte uit /BBox');

  // Zonder appearance is er geen /BBox: de omhullende blijft bruikbaar.
  const zonder = bij(300, 442);
  assert.ok(zonder, 'de rechthoek zonder /BBox terug');
  dichtbij(zonder.rotation, zonderBBox.hoek, 0.01, 'hoek zonder /BBox');
  dichtbij(zonder.width, zonderBBox.width, 0.02, 'breedte zonder /BBox');
  dichtbij(zonder.height, zonderBBox.height, 0.02, 'hoogte zonder /BBox');

  // De controle zonder draaiing blijft rechtop en op zijn plek.
  const recht = bij(130, 722);
  assert.ok(recht, 'de controle terug');
  dichtbij(norm(recht.rotation ?? 0), 0, 0.01, 'hoek van de controle');
  dichtbij(recht.width, controle.width, 0.02, 'breedte van de controle');
  dichtbij(recht.height, controle.height, 0.02, 'hoogte van de controle');

  // Onaangeroerd opgeslagen: /Rotation blijft in het woordenboek staan, want
  // dat is de enige sleutel waar een andere lezer de hoek uit haalt.
  const onaangeroerd = await opslaan(bytes, modellen);
  const lijst = await woordenboeken(onaangeroerd);
  const ctx = lijst.doc.context;
  const bewaard = lijst.find(({ dict }) => dict.get(PDFName.of('Subtype'))?.toString() === '/Square'
    && dict.get(PDFName.of('AP')));
  assert.ok(bewaard, 'het woordenboek met /Rotation terug');
  assert.equal(nummer(ctx, bewaard.dict, 'Rotation'), 45, '/Rotation 45 bewaard');
  assert.equal(nummer(ctx, bewaard.dict, 'Rotate'), null, 'geen /Rotate bijgeschreven');

  // Heropend draait niets een tweede keer.
  const terug = await laad(onaangeroerd);
  const weer = terug.filter((m) => m.type === 'box').find((m) => {
    const [x, y] = [m.x + m.width / 2, m.y + m.height / 2];
    return Math.abs(x - 300) < 0.5 && Math.abs(y - 242) < 0.5;
  });
  assert.ok(weer, 'de rechthoek na heropenen terug');
  dichtbij(weer.rotation, vak.hoek, 0.01, 'hoek na heropenen');
  dichtbij(weer.width, vak.width, 0.02, 'breedte na heropenen');
});

test('ander programma: /Rotation in plaats van /Rotate, zonder appearance', async () => {
  const { bytes } = await bouwVreemdBestand({ hoek: 45, paginaRotatie: 0, vakSleutel: 'Rotation' });
  const [vak] = (await laad(bytes)).filter((m) => m.type === 'box');
  assert.ok(vak, 'de rechthoek terug');
  dichtbij(vak.rotation, 30, 0.01, 'hoek uit /Rotation');
  dichtbij(vak.width, 120, 0.02, 'breedte uit de omhullende');
  dichtbij(vak.height, 40, 0.02, 'hoogte uit de omhullende');
});
