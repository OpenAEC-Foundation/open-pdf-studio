// The stored appearance of markups from other programs (#1636, #1637, #1457,
// #1598): shown as the file has it until the user changes the markup, kept by
// a move, and for a callout whose arrow stays put kept for the text box.
// With the real loader and saver.

import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib';
import { leegBlad, opslaan, laad, woordenboeken, state } from './rondgang.testhulp.mjs';

const { opgeslagenStand, tekenOpgeslagen, geefUiterlijkenVrij, verschuivingSindsLaden } = await import('../annotations/rendering/opgeslagen-uiterlijk.js');
const { applyMove, applyMoveRigid } = await import('../annotations/transforms.js');
const { cloneAnnotation } = await import('../annotations/factory.js');
const { leesOpgeslagenUiterlijk } = await import('./loader/opgeslagen-uiterlijk.js');
const { bouwAnnotatieDocument } = await import('./saver.js');

const N = (n) => PDFName.of(n);

/** A sheet with annotations as another program writes them: [{ dict, inhoud, bronnen }]. */
async function blad(lijst, { rotatie = 0 } = {}) {
  const doc = await PDFDocument.load(await leegBlad({ rotatie }));
  const ctx = doc.context;
  const refs = lijst.map(({ dict, inhoud, bronnen = () => ({}), matrix }) => {
    const [x0, y0] = dict.Rect;
    const ap = ctx.register(ctx.flateStream(inhoud, {
      Type: 'XObject', Subtype: 'Form', BBox: dict.Rect, Matrix: matrix || [1, 0, 0, 1, -x0, -y0], Resources: bronnen(ctx),
    }));
    return ctx.register(ctx.obj({ Type: 'Annot', F: 4, ...dict, AP: { N: ap } }));
  });
  doc.getPage(0).node.set(N('Annots'), ctx.obj(refs));
  return doc.save({ useObjectStreams: false });
}

const VINKJES = {
  dict: { Subtype: 'Polygon', IT: 'PolygonCount', Rect: [100, 600, 130, 630], Vertices: [105, 610, 110, 605, 125, 625, 110, 612], C: [0, 0.5, 0] },
  inhoud: 'q 0 0.5 0 rg 0 0.5 0 RG 2 w 105 610 m 110 605 l 125 625 l S Q',
};
const FONT = (ctx) => ({ Font: { Helv: ctx.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }) } });
const CALLOUT = {
  dict: {
    Subtype: 'FreeText', IT: 'FreeTextCallout', Rect: [100, 500, 260, 560], RD: [5, 5, 55, 41], CL: [250, 550, 220, 512, 205, 512],
    LE: 'ClosedArrow', C: [1, 1, 0.5], DA: '0 0 0 rg /Helv 10 Tf', Contents: 'Sample',
    DS: 'font: Helvetica 10pt; text-align:left; color:#000000', BS: { W: 1, S: 'S' },
  },
  inhoud: 'q 1 1 0.5 rg 0 0 0 RG 1 w 205 512 m 220 512 l 250 550 l S 0 0 0 rg 248 549 m 250 550 l 249.6 547.8 l b '
    + '1 1 0.5 rg 105.5 505.5 99 13 re B BT 0 0 0 rg /Helv 10 Tf 1 0 0 1 138 508.4 Tm (Sample) Tj ET Q',
  bronnen: FONT,
};
const ROND = {
  dict: { ...CALLOUT.dict, Shape: 'Circle', LE: undefined, Rect: [100, 500, 200, 560], RD: [8, 8, 82, 42], CL: [190, 550, 130, 513, 121, 513], Contents: '1' },
  inhoud: 'q 1 0 0 RG 1 w 121 513 m 130 513 l 190 550 l S 1 1 1 rg 113 505 m 117.4 505 121 508.6 121 513 c 121 517.4 117.4 521 113 521 c '
    + '108.6 521 105 517.4 105 513 c 105 508.6 108.6 505 113 505 c h B BT 0 0 1 rg /Helv 8 Tf 1 0 0 1 110.8 510 Tm (1) Tj ET Q',
  bronnen: FONT,
};
delete ROND.dict.LE;

const NOTITIE = {
  dict: { Subtype: 'Text', F: 28, Rect: [100, 600, 120, 618], Name: 'Comment', C: [1, 1, 0], Contents: 'Sample note', T: 'Sample' },
  inhoud: '0 G 1 1 0 rg 0.6 w 101 604 m 119 604 l 119 617 l 101 617 l h B 0 g 104 610 12 1 re f',
};

const apRef = (dict) => dict.get(N('AP')).get(N('N'));
const inhoud = (doc, ref) => Buffer.from(decodePDFRawStream(doc.context.lookup(ref)).decode()).toString('latin1');
const vlak = (lijst) => lijst.flatMap((it) => (it.items ? vlak(it.items) : [it]));

test('a markup of another program is drawn from its appearance', async () => {
  const [ann] = await laad(await blad([VINKJES]));
  const stand = opgeslagenStand(ann);
  assert.ok(stand && !stand.alleenDoos);
  assert.equal(stand.items.length, 1);
  assert.equal(stand.items[0].d, 'M105 610L110 605L125 625');
  assert.equal(stand.items[0].l, '#008000');
  assert.equal(stand.items[0].v, undefined, 'only stroked');
  // Page coordinates to those of the model: y down on a sheet of 842.
  assert.deepEqual([...stand.matrix], [1, 0, 0, -1, 0, 842]);
});

test('tiling patterns, nested forms, groups and text', async () => {
  const bronnen = (ctx) => {
    const cel = ctx.register(ctx.flateStream('0 0 1 1 re f', {
      Type: 'Pattern', PatternType: 1, PaintType: 2, TilingType: 1, BBox: [0, 0, 4, 4], XStep: 4, YStep: 4, Matrix: [1, 0, 0, 1, 100, 600], Resources: {},
    }));
    const binnen = ctx.register(ctx.flateStream('1 0 0 rg 0 0 5 5 re f 0 0 1 rg 2 2 5 5 re f', {
      Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], Matrix: [1, 0, 0, 1, 110, 610], Group: { S: 'Transparency' }, Resources: {},
    }));
    return {
      ...FONT(ctx), Pattern: { P1: cel }, XObject: { X1: binnen }, ColorSpace: { CS: ['Pattern', 'DeviceRGB'] },
      ExtGState: { G: { ca: 0.4, CA: 0.4, BM: 'Normal' } },
    };
  };
  const [ann] = await laad(await blad([{
    dict: { Subtype: 'Square', Rect: [100, 600, 140, 640], C: [1, 0, 0] },
    inhoud: 'q /CS cs 1 0 0 /P1 scn 100 600 40 40 re f Q q /G gs /X1 Do Q BT /Helv 10 Tf 102 604 Td (A) Tj [(B) -500 (C)] TJ ET',
    bronnen,
  }]));
  const { items } = opgeslagenStand(ann);
  assert.deepEqual(items.map((i) => i.s), ['t', 'g', 'x', 'x', 'x']);
  const [tegels, groep, a, b, c] = items;
  assert.equal(tegels.items[0].v, '#ff0000', 'an uncoloured cell takes the given colour');
  assert.ok((tegels.tot[0] - tegels.van[0] + 1) >= 10);
  assert.equal(groep.a, 0.4);
  assert.deepEqual(groep.items.map((i) => i.va), [1, 1], 'the opacity counts once, for the whole group');
  assert.equal(a.t + b.t + c.t, 'ABC');
  assert.ok(Math.abs(b.m[4] - (102 + 6.67)) < 0.01, 'Helvetica without /Widths');
  assert.ok(Math.abs(c.m[4] - (102 + 6.67 * 2 + 5)) < 0.01, 'the kerning of TJ');
});

test('what cannot be read whole is left to the app', async () => {
  const lees = async (stuk) => {
    const doc = await PDFDocument.load(await blad([{ ...VINKJES, ...stuk }]));
    return leesOpgeslagenUiterlijk(doc.context, doc.context.lookup(doc.getPage(0).node.Annots().get(0)));
  };
  assert.ok(await lees({}));
  assert.equal(await lees({ inhoud: '0 0 1 rg 100 600 5 5 re f /Sh sh' }), null, 'shading');
  assert.equal(await lees({ inhoud: '/Im Do', bronnen: (ctx) => ({ XObject: { Im: ctx.register(ctx.flateStream('x', { Subtype: 'Image', Width: 1, Height: 1 })) } }) }), null, 'image');
  assert.equal(await lees({ dict: { ...VINKJES.dict, OPS_Subtype: 'cloud' } }), null, 'written by the app');
  assert.ok(await lees({ dict: { ...VINKJES.dict, OPS_AltText: 'x' } }), 'a description of the app draws nothing');
  assert.equal(await lees({ dict: { ...VINKJES.dict, Subtype: 'Caret' } }), null, 'a kind the app draws itself');
});

test('a move shifts the drawing and saving keeps it; an edit replaces it; undo brings it back', async () => {
  const bron = await blad([VINKJES]);
  const [ann] = await laad(bron);
  const terug = cloneAnnotation(ann);
  applyMove(ann, 12, -7);
  const stand = opgeslagenStand(ann);
  assert.ok(Math.abs(stand.dx - 12) < 1e-6 && Math.abs(stand.dy + 7) < 1e-6);

  const [voor] = await woordenboeken(bron);
  const na = await opslaan(bron, [ann]);
  const lijst = await woordenboeken(na);
  assert.equal(inhoud(lijst.doc, apRef(lijst[0].dict)), VINKJES.inhoud);
  assert.equal(lijst[0].dict.get(N('Rect')).toString(), '[ 112 607 142 637 ]');
  assert.ok(voor);
  assert.ok(opgeslagenStand(ann), 'still shown after saving');

  ann.lineWidth = 9;
  assert.equal(opgeslagenStand(ann), null, 'changed: from its settings');
  Object.assign(ann, cloneAnnotation(terug));
  assert.ok(opgeslagenStand(ann), 'undone: the file again');

  // Saved with another look: file and screen now both have the app's drawing.
  ann.lineWidth = 9;
  await opslaan(na, [ann]);
  ann.lineWidth = terug.lineWidth;
  assert.equal(opgeslagenStand(ann), null);
});

test('text markup: the shape of the file, also after a move', async () => {
  const lijst = [['Highlight', '1 1 0 rg 95 700 m 90 710 90 710 95 720 c 200 720 l 205 710 205 710 200 700 c f'], ['Underline', '0 0.6 0 RG 1.25 w 95 702.8 m 200 702.8 l S']]
    .map(([Subtype, inhoud]) => ({ dict: { Subtype, Rect: [88, 698, 207, 722], QuadPoints: [95, 720, 200, 720, 95, 700, 200, 700], C: [1, 1, 0] }, inhoud }));
  const bron = await blad(lijst);
  const modellen = await laad(bron);
  assert.deepEqual(modellen.map((a) => !!opgeslagenStand(a)), [true, true]);
  for (const a of modellen) applyMove(a, 6, 4);
  for (const a of modellen) {
    const stand = opgeslagenStand(a);
    assert.ok(stand && Math.abs(stand.dx - 6) < 1e-6 && Math.abs(stand.dy - 4) < 1e-6, a.type);
  }
  const na = await woordenboeken(await opslaan(bron, modellen));
  lijst.forEach((l, i) => assert.equal(inhoud(na.doc, apRef(na[i].dict)), l.inhoud));
});

test('a copy is a new markup, and hiding one costs nothing', async () => {
  const bron = await blad([VINKJES]);
  const [ann] = await laad(bron);
  assert.equal(opgeslagenStand({ ...cloneAnnotation(ann), id: 'copy' }), null);
  ann.hidden = !ann.hidden;
  ann.author = 'Someone';
  assert.ok(opgeslagenStand(ann));
  const lijst = await woordenboeken(await opslaan(bron, [ann]));
  assert.equal(inhoud(lijst.doc, apRef(lijst[0].dict)), VINKJES.inhoud);
});

test('a page with /Rotate: the drawing turns with the page', async () => {
  for (const rotatie of [90, 180, 270]) {
    const bron = await blad([VINKJES], { rotatie });
    const [ann] = await laad(bron);
    const { matrix: m } = opgeslagenStand(ann);
    const [x, y] = [105 * m[0] + 610 * m[2] + m[4], 105 * m[1] + 610 * m[3] + m[5]];
    assert.ok(ann.points.some((p) => Math.hypot(p.x - x, p.y - y) < 0.01), `the first corner of the model, /Rotate ${rotatie}`);
    applyMove(ann, 5, 3);
    const lijst = await woordenboeken(await opslaan(bron, [ann]));
    assert.equal(inhoud(lijst.doc, apRef(lijst[0].dict)), VINKJES.inhoud);
  }
});

test('#1637: a callout moved as a whole keeps its appearance', async () => {
  const bron = await blad([CALLOUT, ROND]);
  const modellen = await laad(bron);
  assert.equal(modellen[0].type, 'callout');
  for (const a of modellen) applyMoveRigid(a, 10, 20);
  const lijst = await woordenboeken(await opslaan(bron, modellen));
  assert.equal(inhoud(lijst.doc, apRef(lijst[0].dict)), CALLOUT.inhoud);
  assert.equal(inhoud(lijst.doc, apRef(lijst[1].dict)), ROND.inhoud);
  assert.equal(lijst[0].dict.get(N('CL')).toString(), '[ 260 530 230 492 215 492 ]');
});

test('#1637: with the arrow left in place only the line is drawn again', async () => {
  let bytes = await blad([CALLOUT, ROND]);
  const [eerst] = await laad(bytes);
  assert.ok(Math.abs(eerst.headSize - 1.94) < 0.03, 'the size of the head in the file');
  let doosRef = null;
  for (let ronde = 1; ronde <= 3; ronde++) {
    const modellen = await laad(bytes);
    for (const a of modellen) {
      const tip = [a.arrowX, a.arrowY];
      applyMove(a, 4, 6);
      assert.deepEqual([a.arrowX, a.arrowY], tip);
      const stand = opgeslagenStand(a);
      assert.ok(stand.alleenDoos, 'the box from the file, the line from the app');
      assert.ok(vlak(stand.items).some((i) => i.s === 'x'), 'the text is part of the box');
    }
    bytes = await opslaan(bytes, modellen);
    assert.ok(opgeslagenStand(modellen[0])?.alleenDoos, 'screen and file stay the same after saving');
    const lijst = await woordenboeken(bytes);
    for (const [i, vast] of [[0, CALLOUT], [1, ROND]]) {
      const ap = lijst.doc.context.lookup(apRef(lijst[i].dict));
      const binnen = lijst.doc.context.lookup(ap.dict.get(N('Resources'))).get(N('XObject')).get(N('Box'));
      assert.equal(inhoud(lijst.doc, binnen), vast.inhoud, `one level deep after move ${ronde}`);
      doosRef = binnen;
      const r = lijst[i].dict.get(N('Rect')).asArray().map((n) => n.asNumber());
      const rd = lijst[i].dict.get(N('RD')).asArray().map((n) => n.asNumber());
      const oud = vast.dict;
      assert.ok(Math.abs((r[2] - r[0] - rd[0] - rd[2]) - (oud.Rect[2] - oud.Rect[0] - oud.RD[0] - oud.RD[2])) < 0.01, 'the text box keeps its width');
      assert.ok(Math.abs(r[0] + rd[0] - (oud.Rect[0] + oud.RD[0] + 4 * ronde)) < 0.01, 'and moved');
    }
  }
  assert.ok(doosRef);
  // Reopened, the same drawing: the text box where it was put.
  const [weer] = await laad(bytes);
  const tekst = vlak(opgeslagenStand(weer).items).find((i) => i.s === 'x');
  assert.ok(Math.abs(tekst.m[4] - (138 + 12)) < 0.01 && Math.abs(tekst.m[5] - (508.4 - 18)) < 0.01);
});

test('#1637: a round text box stays round, an empty one keeps its height', async () => {
  const leeg = { ...CALLOUT, dict: { ...CALLOUT.dict, Contents: undefined, DS: 'font: Helvetica 30pt', DA: '0 0 0 rg /Helv 30 Tf' } };
  delete leeg.dict.Contents;
  const [rond, vak] = await laad(await blad([ROND, leeg]));
  assert.equal(rond.boxShape, 'ellipse');
  assert.ok(Math.abs(rond.width - 16) < 0.01 && Math.abs(rond.height - 16) < 0.01, 'as large as the circle that is drawn');
  assert.ok(Math.abs(vak.height - 14) < 0.01);
});

test('a note: the icon of the file, in its size, until its colour or icon changes', async () => {
  const bron = await blad([NOTITIE]);
  const [ann] = await laad(bron);
  assert.equal(ann.type, 'comment');
  assert.deepEqual([ann.x, ann.y, ann.width, ann.height], [100, 842 - 618, 20, 18]);
  const stand = opgeslagenStand(ann);
  assert.equal(stand.items.length, 2);
  assert.deepEqual([...stand.matrix], [1, 0, 0, -1, 0, 842]);
  for (const [k, v] of [['color', '#ff0000'], ['icon', 'help'], ['opacity', 0.5], ['rotation', 90]]) {
    assert.equal(opgeslagenStand({ ...ann, [k]: v }), null, `another ${k}: the icon of the app`);
  }
  for (const [k, v] of [['text', 'More'], ['popupOpen', true], ['popupX', 5], ['subject', 'x'], ['replies', [{ text: 'a' }]]]) {
    assert.ok(opgeslagenStand({ ...ann, [k]: v }), `${k} is not part of the icon`);
  }
});

test('a note keeps the icon of the file when untouched, moved or written in', async () => {
  for (const rotatie of [0, 90, 180, 270]) {
    const bron = await blad([NOTITIE], { rotatie });
    for (const wijzig of [() => {}, (a) => applyMove(a, 7, 5), (a) => { a.text = 'More'; a.popupOpen = true; applyMove(a, 7, 5); }]) {
      const [ann] = await laad(bron);
      wijzig(ann);
      const na = await opslaan(bron, [ann]);
      const lijst = await woordenboeken(na);
      assert.equal(inhoud(lijst.doc, apRef(lijst[0].dict)), NOTITIE.inhoud, `/Rotate ${rotatie}`);
      assert.equal(lijst[0].dict.get(N('F')).asNumber() & 24, 24, 'NoZoom and NoRotate stay');
      assert.ok(opgeslagenStand(ann), 'still shown after saving');
      const [weer] = await laad(na);
      assert.ok(Math.abs(weer.x - ann.x) < 0.01 && Math.abs(weer.y - ann.y) < 0.01, `in the same place, /Rotate ${rotatie}`);
      assert.deepEqual([weer.width, weer.height, weer.text], [20, 18, ann.text]);
      assert.ok(opgeslagenStand(weer));
    }
  }
});

test('a note with another colour: the icon of the app, as large after reopening', async () => {
  const bron = await blad([NOTITIE]);
  const [ann] = await laad(bron);
  ann.color = '#ff0000';
  ann.fillColor = '#ff0000';
  const na = await opslaan(bron, [ann]);
  const [{ dict }] = await woordenboeken(na);
  assert.equal(dict.get(N('AP')), undefined);
  const [weer] = await laad(na);
  assert.deepEqual([weer.x, weer.y, weer.width, weer.color], [ann.x, ann.y, 20, '#ff0000']);
  assert.equal(opgeslagenStand(weer), null);
});

test('a note on a page with /Rotate stands upright at its corner', async () => {
  for (const rotatie of [90, 180, 270]) {
    const [ann] = await laad(await blad([NOTITIE], { rotatie }));
    const { matrix: m } = opgeslagenStand(ann);
    const p = (x, y) => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];
    assert.deepEqual(p(100, 618), [ann.x, ann.y], `upper left, /Rotate ${rotatie}`);
    assert.deepEqual(p(120, 600), [ann.x + ann.width, ann.y + ann.height], `lower right, /Rotate ${rotatie}`);
  }
});

test('flattening leaves a note a note', async () => {
  const bron = await blad([NOTITIE]);
  const modellen = await laad(bron);
  await opslaan(bron, modellen);
  const { pdfDocLib } = await bouwAnnotatieDocument(state.documents[0]);
  const dict = pdfDocLib.context.lookup(pdfDocLib.getPage(0).node.Annots().get(0));
  assert.equal(dict.get(N('AP')), undefined, 'nothing to burn in: its text would be lost');
});

test('flattening and printing put the stored appearance on the page', async () => {
  const bron = await blad([VINKJES]);
  const modellen = await laad(bron);
  await opslaan(bron, modellen); // sets the active document
  const { pdfDocLib } = await bouwAnnotatieDocument(state.documents[0]);
  const dict = pdfDocLib.context.lookup(pdfDocLib.getPage(0).node.Annots().get(0));
  assert.equal(inhoud(pdfDocLib, apRef(dict)), VINKJES.inhoud);
  assert.ok(dict.get(N('OPS_FlattenModelId')));
});

test('thousands of markups: quick to compare, and released with the document', async () => {
  const veel = Array.from({ length: 2000 }, () => VINKJES);
  const bytes = await blad(veel);
  const doc = await PDFDocument.load(bytes);
  const dicts = doc.getPage(0).node.Annots().asArray().map((r) => doc.context.lookup(r));
  let t = performance.now();
  for (const d of dicts) leesOpgeslagenUiterlijk(doc.context, d);
  assert.ok(performance.now() - t < 3000, 'reading');
  const [ann] = await laad(await blad([VINKJES]));
  t = performance.now();
  for (let i = 0; i < 20000; i++) opgeslagenStand(ann);
  assert.ok(performance.now() - t < 2000, 'comparing');
  geefUiterlijkenVrij([ann]);
  assert.equal(opgeslagenStand(ann), null);
});

test('the comparison: a shift of all points, not of one', () => {
  const beeld = { type: 'polyline', points: [{ x: 1, y: 2 }, { x: 3, y: 4 }], color: '#000000' };
  const e = { beeld, anker: { veld: 'points', x: 1, y: 2 } };
  assert.deepEqual(verschuivingSindsLaden({ ...beeld, points: [{ x: 2, y: 2 }, { x: 4, y: 4 }] }, e), { dx: 1, dy: 0 });
  assert.equal(verschuivingSindsLaden({ ...beeld, points: [{ x: 2, y: 2 }, { x: 3, y: 4 }] }, e), null);
  assert.equal(verschuivingSindsLaden({ ...beeld, color: '#ff0000' }, e), null);
  assert.equal(verschuivingSindsLaden({ ...beeld, fillColor: '#ff0000' }, e), null, 'a new setting');
});

test('drawing: the shift, the matrix and the colours reach the canvas', async () => {
  const oud = globalThis.Path2D;
  globalThis.Path2D = class { constructor(d) { this.d = d; } };
  try {
    const [ann] = await laad(await blad([VINKJES]));
    applyMove(ann, 3, 4);
    const log = [];
    const ctx = new Proxy({}, {
      get: (doel, k) => (k in doel ? doel[k] : (...a) => { log.push([k, ...a.map((x) => x?.d ?? x)]); }),
      set: (doel, k, v) => { doel[k] = v; return true; },
    });
    tekenOpgeslagen(ctx, opgeslagenStand(ann), (b) => b * 2);
    assert.ok(log.some(([k, x, y]) => k === 'translate' && Math.abs(x - 3) < 1e-6 && Math.abs(y - 4) < 1e-6));
    assert.ok(log.some(([k, d]) => k === 'stroke' && d === 'M105 610L110 605L125 625'));
    assert.equal(ctx.strokeStyle, '#008000');
    assert.equal(ctx.lineWidth, 4, 'the line width rule of the target');
  } finally { globalThis.Path2D = oud; }
});
