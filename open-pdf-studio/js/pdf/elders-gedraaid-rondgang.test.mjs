// Een gedraaide vorm van de app die daarna in een ander programma gedraaid is
// (#1439, #1456; loader/elders-gedraaid.js). Zo'n programma zet /Rotation en
// de /Matrix van de appearance om en laat /OPS_Rotation van de app staan. De
// lader volgt dan wat een lezer toont, met de echte maat; in elk ander geval
// wint /OPS_Rotation.

import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName, PDFNumber, PDFStream } from 'pdf-lib';
import { leegBlad, opslaan, laad, woordenboeken } from './rondgang.testhulp.mjs';
import { eldersGedraaid, getekendeInzet, padOmhullende } from './loader/elders-gedraaid.js';

const N = (n) => PDFName.of(n);
const dichtbij = (a, b, tol, wat) => assert.ok(Math.abs(a - b) <= tol, `${wat}: ${a} i.p.v. ${b}`);
const LW = 6;
const VORM = { page: 1, id: 'v', x: 120, y: 150, width: 160, height: 60, color: '#0000ff', strokeColor: '#0000ff', lineWidth: LW, borderStyle: 'solid', opacity: 1, author: 'User' };
const draai = (hoek) => { const r = hoek * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return [c, -s, s, c].map((v) => Math.round(v * 1e6) / 1e6); };

/** Wat een ander programma doet met een vorm die de app op 45 graden opsloeg. */
async function elders(bytes, { hoek, sleutel = hoek, eigenOpmaak = false, alleenSleutel = false }) {
  const doc = await PDFDocument.load(bytes);
  const ctx = doc.context;
  const dict = ctx.lookup(doc.getPage(0).node.Annots().get(0));
  if (sleutel === null) dict.delete(N('Rotation'));
  else dict.set(N('Rotation'), PDFNumber.of(sleutel));
  if (alleenSleutel) return doc.save();
  const ap = ctx.lookup(dict.get(N('AP')));
  let stroom = ctx.lookup(ap.get(N('N')));
  assert.ok(stroom instanceof PDFStream);
  let bbox = stroom.dict.get(N('BBox')).asArray().map((v) => v.asNumber());
  const R = dict.get(N('Rect')).asArray().map((v) => v.asNumber());
  const cx = (R[0] + R[2]) / 2, cy = (R[1] + R[3]) / 2;
  if (eigenOpmaak) { // /BBox op de pagina, rand op /RD 1 + W/2, zoals in #1456
    const w = bbox[2] - bbox[0] - LW, h = bbox[3] - bbox[1] - LW, x = 90, y = 520, m = 1 + LW / 2;
    bbox = [x, y, x + w + 2 * m, y + h + 2 * m];
    stroom = ctx.stream(`0 0 1 RG ${LW} w ${x + m} ${y + m} ${w} ${h} re S`, { Type: 'XObject', Subtype: 'Form', BBox: bbox });
    dict.set(N('AP'), ctx.obj({ N: ctx.register(stroom) }));
    dict.set(N('RD'), ctx.obj([1, 1, 1, 1]));
  }
  stroom.dict.set(N('Matrix'), ctx.obj([...draai(hoek), 0, 0]));
  const c = Math.abs(Math.cos(hoek * Math.PI / 180)), s = Math.abs(Math.sin(hoek * Math.PI / 180));
  const bw = bbox[2] - bbox[0], bh = bbox[3] - bbox[1];
  const W = bw * c + bh * s, H = bw * s + bh * c;
  dict.set(N('Rect'), ctx.obj([cx - W / 2, cy - H / 2, cx + W / 2, cy + H / 2]));
  return doc.save();
}
const tekst = async (bytes) => (await woordenboeken(bytes))[0].dict.toString();
function toets(m, hoek, wat, { w = 160, h = 60 } = {}) {
  dichtbij(((m.rotation || 0) + 360) % 360, hoek, 1e-6, `${wat}: hoek`);
  dichtbij(m.width, w, 0.02, `${wat}: breedte`);
  dichtbij(m.height, h, 0.02, `${wat}: hoogte`);
  dichtbij(m.x + m.width / 2, 200, 0.02, `${wat}: midden x`);
  dichtbij(m.y + m.height / 2, 180, 0.02, `${wat}: midden y`);
}

for (const rotatie of [0, 90]) {
  for (const type of ['box', 'mask', 'circle']) {
    for (const eigenOpmaak of type === 'circle' ? [false] : [false, true]) {
      test(`${type} van de app, elders van 45 naar 60 graden (/Rotate ${rotatie}${eigenOpmaak ? ', nieuwe appearance' : ''})`, async () => {
        const app = await opslaan(await leegBlad({ rotatie }), [{ ...VORM, type, rotation: 45 }]);
        // Een ellips krijgt de sleutel alleen van het andere programma.
        const bron = await elders(app, { hoek: 60, eigenOpmaak });
        const [m] = await laad(bron);
        assert.equal(m.type, type);
        toets(m, 60, 'geladen');

        // Onaangeroerd blijft het bestand zoals het was.
        const zelfde = await opslaan(bron, [m]);
        assert.equal(await tekst(zelfde), await tekst(bron), 'onaangeroerd');
        toets((await laad(zelfde))[0], 60, 'onaangeroerd heropend');

        // Groter of verder gedraaid: zonder groei, en alle sleutels weer eens.
        const [groter] = await laad(await opslaan(bron, [{ ...m, x: m.x - 10, width: m.width + 20 }]));
        toets(groter, 60, 'groter', { w: 180 });
        const verder = await opslaan(bron, [{ ...m, rotation: 100 }]);
        toets((await laad(verder))[0], 100, 'verder gedraaid');
        const { dict } = (await woordenboeken(verder))[0];
        assert.equal(dict.get(N('OPS_Rotation')).asNumber(), 100);
        assert.equal(dict.get(N('Rotation')).asNumber(), 100);
      });

      test(`${type} van de app, elders rechtop gezet (/Rotate ${rotatie}${eigenOpmaak ? ', nieuwe appearance' : ''})`, async () => {
        const app = await opslaan(await leegBlad({ rotatie }), [{ ...VORM, type, rotation: 45 }]);
        toets((await laad(await elders(app, { hoek: 0, eigenOpmaak })))[0], 0, 'rechtop');
      });
    }
  }
}

test('/OPS_Rotation blijft winnen zolang /Rotation en de appearance niet samen iets anders zeggen', async () => {
  const app = await opslaan(await leegBlad(), [{ ...VORM, type: 'box', rotation: 45 }]);
  for (const [wat, wijzig] of [
    ['zonder /Rotation (een eerdere versie van de app)', { sleutel: null, alleenSleutel: true }],
    ['alleen /Rotation anders', { sleutel: 60, alleenSleutel: true }],
    ['dezelfde hoek anders geschreven', { sleutel: -315, alleenSleutel: true }],
  ]) toets((await laad(await elders(app, wijzig)))[0], 45, wat);
  // Alleen de /Matrix anders, zonder /Rotation of met een andere: de hoek van de app.
  assert.equal((await laad(await elders(app, { hoek: 60, sleutel: null })))[0].rotation, 45);
  assert.equal((await laad(await elders(app, { hoek: 60, sleutel: 30 })))[0].rotation, 45);
});

// ── een gedraaide rechthoek die elders gemaakt is (#1456) ──────────────────

/** Zoals het andere programma hem opslaat; `inzet` is waar het de vorm tekent. */
async function vreemd({ hoek = 45, rd = 1, lw = 2, inzet = (rd || 0) + lw / 2, bs = true, extra = {} } = {}) {
  const doc = await PDFDocument.create();
  const pagina = doc.addPage([595, 842]);
  const ctx = doc.context;
  const x = 90, y = 520, W = 160 + 2 * ((rd || 0) + lw / 2), H = 60 + 2 * ((rd || 0) + lw / 2);
  const ap = ctx.register(ctx.stream(`1 0 0 RG ${lw} w ${x + inzet} ${y + inzet} ${W - 2 * inzet} ${H - 2 * inzet} re S`, {
    Type: 'XObject', Subtype: 'Form', BBox: [x, y, x + W, y + H], Matrix: [...draai(hoek), -30, -40],
  }));
  const c = Math.abs(Math.cos(hoek * Math.PI / 180)), s = Math.abs(Math.sin(hoek * Math.PI / 180));
  const bw = W * c + H * s, bh = W * s + H * c;
  pagina.node.set(N('Annots'), ctx.obj([ctx.register(ctx.obj({
    Type: 'Annot', Subtype: 'Square', Rect: [200 - bw / 2, 662 - bh / 2, 200 + bw / 2, 662 + bh / 2],
    C: [1, 0, 0], F: 4, ...(hoek ? { Rotation: hoek } : {}), ...(rd === null ? {} : { RD: [rd, rd, rd, rd] }),
    ...(bs ? { BS: ctx.obj({ W: lw, S: 'S' }) } : {}), AP: ctx.obj({ N: ap }), ...extra,
  }))]));
  return doc.save();
}

for (const [wat, opties] of [
  ['met /RD', {}], ['zonder /RD', { rd: null }], ['zonder /BS (rand 1)', { rd: 0.5, lw: 1, bs: false }],
  ['90 graden', { hoek: 90 }], ['ongedraaid, dezelfde maat', { hoek: 0 }],
]) {
  test(`rechthoek van een ander programma, ${wat}: het model is de hartlijn van de rand`, async () => {
    const hoek = opties.hoek ?? 45;
    const bron = await vreemd(opties);
    const [m] = await laad(bron);
    toets(m, hoek, 'geladen');
    const zelfde = await opslaan(bron, [m]);
    assert.equal(await tekst(zelfde), await tekst(bron), 'onaangeroerd');

    // Draaien en daarna nog twee keer opslaan en heropenen: geen groei.
    let bytes = await opslaan(bron, [{ ...m, rotation: 30 }]);
    toets((await laad(bytes))[0], 30, 'gedraaid');
    const [m2] = await laad(bytes);
    bytes = await opslaan(bytes, [{ ...m2, rotation: 75 }]);
    toets((await laad(bytes))[0], 75, 'nog eens gedraaid');
    const [groter] = await laad(await opslaan(bron, [{ ...m, x: m.x - 5, width: m.width + 10 }]));
    toets(groter, hoek, 'groter', { w: 170 });
  });
}

test('tekent de appearance de vorm ergens anders, dan blijft de maat van de /BBox', async () => {
  // Tot de rand getekend, zoals een oude rechthoek van de app.
  toets((await laad(await vreemd({ inzet: 0 })))[0], 45, 'tot de rand', { w: 164, h: 64 });
  toets((await laad(await vreemd({ inzet: 5 })))[0], 45, 'verder naar binnen', { w: 164, h: 64 });
});

test('eldersGedraaid, padOmhullende en getekendeInzet', () => {
  const M = (h) => [...draai(h), 5, 6];
  assert.equal(eldersGedraaid({ ops: 45, rotation: 60, matrix: M(60) }), 60);
  dichtbij(eldersGedraaid({ ops: 45, rotation: -356.341125, matrix: M(3.658875) }), 3.658875, 1e-6, 'uit een echt bestand');
  assert.equal(eldersGedraaid({ ops: 45, rotation: 360, matrix: M(0) }), 0);
  assert.equal(eldersGedraaid({ ops: 45, rotation: 45, matrix: M(45) }), null);
  assert.equal(eldersGedraaid({ ops: -315, rotation: 45, matrix: M(45) }), null);
  assert.equal(eldersGedraaid({ ops: undefined, rotation: 60, matrix: M(60) }), null);
  assert.equal(eldersGedraaid({ ops: 45, rotation: null, matrix: M(60) }), null);
  assert.equal(eldersGedraaid({ ops: 45, rotation: 60, matrix: [2, 0, 0, 1, 0, 0] }), null, 'meer dan draaien');

  assert.deepEqual(padOmhullende('/GS gs .8 .8 1 rg [3 2] 0 d 1 w\n1 1 8 -.5 re b'), [1, 0.5, 9, 1]);
  for (const s of ['1 0 0 1 5 5 cm 0 0 9 9 re S', '0 0 9 9 re W n 1 1 2 2 re S', 'BT (x) Tj ET', '', null]) assert.equal(padOmhullende(s), null);

  const bbox = [0, 0, 12, 22];
  assert.equal(getekendeInzet({ bbox, rd: [0.5, 0.5, 0.5, 0.5], lijndikte: 1, inhoud: '1 1 10 20 re S' }), 1);
  assert.equal(getekendeInzet({ bbox, lijndikte: 2, inhoud: '1 1 10 20 re S' }), 1, 'zonder /RD');
  assert.equal(getekendeInzet({ bbox, lijndikte: 2, inhoud: '0 0 12 22 re S' }), null, 'getekend tot de rand');
  assert.equal(getekendeInzet({ bbox, rd: [1, 0, 1, 0], lijndikte: 0, inhoud: '1 0 10 22 re S' }), null, 'ongelijke /RD');
});
