// Tekstgrootte en handmatig verschoven zijdematen van een meetvlak (GitHub #1529).
//
// - Pure regels (vlak-zijden.js): grootte met standaard 11 pt, verschuiving per
//   zijde, een verschuiving van een zijde die niet meer bestaat doet niets.
// - Slepen aan het handvat van een maat (handles.js + transforms.js): een
//   hoekpunt wint van een maat, een sleep verschuift alleen die ene maat.
// - Opslaan en heropenen met de echte saver en lader: OPS_EdgeFontSize en
//   OPS_EdgeLabelOffsets, de appearance heeft de maat op de verschoven plek en
//   een bestand zonder die sleutels ziet er precies uit als voorheen.

import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';
import { PDFDocument, PDFName } from 'pdf-lib';

register('../core/app-test-hooks.mjs', import.meta.url);
register('./saver-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../core/app-test-hooks.mjs');
installeerBrowserStubs();
const { installeerCanvas } = await import('./tekstvak-canvas.testhulp.mjs');
installeerCanvas();

const { state } = await import('../core/state.js');
const { savePDF } = await import('./saver.js');
const { convertPdfAnnotation } = await import('./loader/annotation-converter.js');
const { extractAnnotationColors } = await import('./loader/color-extraction.js');
const meas = await import('../annotations/measurement.js');
const zijden = await import('../annotations/vlak-zijden.js');
const { findHandleAt, getAnnotationHandles } = await import('../annotations/handles.js');
const { applyResize } = await import('../annotations/transforms.js');
const { cloneAnnotation } = await import('../annotations/factory.js');
const { writeStylePrefs } = await import('../core/style-prefs.js');
const { DEFAULT_PREFERENCES } = await import('../core/constants.js');
const toolSets = await import('../annotations/tool-sets.js');

const HOOGTE = 842;
const KADER = [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 200 }, { x: 100, y: 200 }];

// ── pure regels ────────────────────────────────────────────────────────────

test('tekstgrootte: zonder waarde 11 pt, anders de eigen waarde binnen de grenzen', () => {
  assert.equal(zijden.zijdeTekstGrootte({}), 11);
  assert.equal(zijden.zijdeTekstGrootte(null), 11);
  assert.equal(zijden.zijdeTekstGrootte({ measureEdgeFontSize: 'x' }), 11);
  assert.equal(zijden.zijdeTekstGrootte({ measureEdgeFontSize: -3 }), 11);
  assert.equal(zijden.zijdeTekstGrootte({ measureEdgeFontSize: 18 }), 18);
  assert.equal(zijden.zijdeTekstGrootte({ measureEdgeFontSize: 1 }), zijden.ZIJDE_TEKST_MIN);
  assert.equal(zijden.zijdeTekstGrootte({ measureEdgeFontSize: 500 }), zijden.ZIJDE_TEKST_MAX);
});

test('zijdeLabel: zonder verschuiving ongewijzigd, met verschuiving erbij opgeteld', () => {
  const z = zijden.vlakZijden(KADER)[0];
  const a = zijden.zijdeLabel(z);
  const b = zijden.zijdeLabel(z, { offset: { x: 0, y: 0 } });
  assert.deepEqual(b, a);
  const c = zijden.zijdeLabel(z, { offset: { x: 12, y: -7 } });
  assert.equal(c.x, a.x + 12);
  assert.equal(c.y, a.y - 7);
  assert.equal(c.hoek, a.hoek);
  // De grootte werkt door in de afstand tot de zijde.
  const groot = zijden.zijdeLabel(z, { fontSize: 30 });
  assert.equal(groot.fontSize, 30);
  assert.ok(Math.abs(groot.y - 100) > Math.abs(a.y - 100), 'groter lettertype staat verder van de zijde');
});

test('verschuivingen: per zijde bewaard, optellend, terug op nul verdwijnt, vreemde waarden vallen weg', () => {
  let o = zijden.verschuifZijdeLabel(undefined, 1, 10, 5);
  assert.deepEqual(o, { 1: { x: 10, y: 5 } });
  o = zijden.verschuifZijdeLabel(o, 1, 2, 2);
  assert.deepEqual(o, { 1: { x: 12, y: 7 } });
  o = zijden.verschuifZijdeLabel(o, 3, -4, 0);
  assert.deepEqual(Object.keys(o), ['1', '3']);
  const basis = JSON.stringify(o);
  zijden.verschuifZijdeLabel(o, 1, 1, 1);
  assert.equal(JSON.stringify(o), basis, 'de basis wordt niet aangepast');
  o = zijden.verschuifZijdeLabel(o, 3, 4, 0);
  assert.deepEqual(Object.keys(o), ['1'], 'terug op de standaardplaats');
  assert.equal(zijden.verschuifZijdeLabel({ 2: { x: 1, y: 1 } }, 2, -1, -1), undefined, 'leeg geeft undefined');
  assert.deepEqual(zijden.zijdeOffsets({ measureEdgeLabelOffsets: { a: { x: 1, y: 1 }, 2: { x: 'q', y: 1 }, 3: { x: 0, y: 0 }, '-1': { x: 1, y: 1 }, 4: { x: 2, y: 3 } } }), { 4: { x: 2, y: 3 } });
  assert.deepEqual(zijden.zijdeOffset({ measureEdgeLabelOffsets: { 4: { x: 2, y: 3 } } }, 0), { x: 0, y: 0 });
});

test('grepennaam van een maat', () => {
  assert.equal(zijden.zijdeIndexUitGreep('edge_label_2'), 2);
  assert.equal(zijden.zijdeIndexUitGreep('edge_label_x'), null);
  assert.equal(zijden.zijdeIndexUitGreep('polyline_node_2'), null);
  assert.equal(zijden.zijdeIndexUitGreep(null), null);
});

// ── slepen ─────────────────────────────────────────────────────────────────

function vlak(extra = {}) {
  return {
    id: 'ma1', type: 'measureArea', page: 1, points: KADER.map(p => ({ ...p })),
    measureShowEdgeLengths: true, measureText: '20000.00 px\u00B2',
    color: '#ff0000', strokeColor: '#ff0000', lineWidth: 1, ...extra,
  };
}

test('handvatten: een per rechte zijde, alleen met zijdematen aan', () => {
  const namen = (a) => getAnnotationHandles(a, 1).filter(h => h.isEdgeLabel).map(h => h.type);
  assert.deepEqual(namen(vlak()), ['edge_label_0', 'edge_label_1', 'edge_label_2', 'edge_label_3']);
  assert.deepEqual(namen(vlak({ measureShowEdgeLengths: false })), []);
  // Een boogsegment is geen rechte zijde en krijgt geen handvat.
  const boog = vlak({ points: [KADER[0], KADER[1], { ...KADER[2], arc: true, bulge: 0.3 }, KADER[3]] });
  assert.ok(!namen(boog).includes('edge_label_1'));
});

test('handvat volgt de verschuiving en de grootte', () => {
  const basis = getAnnotationHandles(vlak(), 1).find(h => h.type === 'edge_label_0');
  const weg = getAnnotationHandles(vlak({ measureEdgeLabelOffsets: { 0: { x: 40, y: 25 } } }), 1).find(h => h.type === 'edge_label_0');
  assert.equal(weg.x, basis.x + 40);
  assert.equal(weg.y, basis.y + 25);
  const groot = getAnnotationHandles(vlak({ measureEdgeFontSize: 30 }), 1).find(h => h.type === 'edge_label_0');
  assert.ok(Math.abs(groot.y - 100) > Math.abs(basis.y - 100));
});

test('een hoekpunt wint van het handvat van een maat', () => {
  // Maat 0 staat midden onder de zijde (200, ~92); schuif hem tegen hoekpunt 0 aan.
  const ann = vlak();
  const m = getAnnotationHandles(ann, 1).find(h => h.type === 'edge_label_0');
  const hs = 6;
  const naarHoek = vlak({ measureEdgeLabelOffsets: { 0: { x: 100 - (m.x + hs / 2), y: 100 - (m.y + hs / 2) } } });
  // Midden van het handvat ligt nu precies op hoekpunt 0: het hoekpunt wint.
  assert.equal(findHandleAt(100, 100, naarHoek, 1), 'polyline_node_0');
  // Een eindje ernaast, buiten het raakvlak van het hoekpunt, pakt het handvat nog wel.
  const m2 = getAnnotationHandles(ann, 1).find(h => h.type === 'edge_label_2');
  assert.equal(findHandleAt(m2.x + hs / 2, m2.y + hs / 2, ann, 1), 'edge_label_2');
});

test('slepen verschuift alleen die maat, de rest van het vlak blijft', () => {
  const orig = vlak();
  const ann = cloneAnnotation(orig);
  applyResize(ann, 'edge_label_1', 15, -9, orig, false, false, { schaal: 1 });
  assert.deepEqual(ann.measureEdgeLabelOffsets, { 1: { x: 15, y: -9 } });
  assert.deepEqual(ann.points, orig.points);
  // Verder slepen vanaf een eerder verschoven maat telt op bij de oude verschuiving.
  const al = vlak({ measureEdgeLabelOffsets: { 1: { x: 15, y: -9 }, 2: { x: 1, y: 1 } } });
  const nu = cloneAnnotation(al);
  applyResize(nu, 'edge_label_1', 5, 5, al, false, false, { schaal: 1 });
  assert.deepEqual(nu.measureEdgeLabelOffsets, { 1: { x: 20, y: -4 }, 2: { x: 1, y: 1 } });
  // Een hoekpunt verslepen laat de verschuivingen staan: de maat volgt zijn zijde.
  const hoek = cloneAnnotation(al);
  applyResize(hoek, 'polyline_node_1', 30, 0, al, false, false, { schaal: 1 });
  assert.deepEqual(hoek.measureEdgeLabelOffsets, al.measureEdgeLabelOffsets);
});

// ── stijl: voorkeur, Tool Set ──────────────────────────────────────────────

test('standaard: 11 pt en de grootte reist mee met de stijlvoorkeuren en een Tool Set', () => {
  assert.equal(DEFAULT_PREFERENCES.measureAreaEdgeFontSize, 11);
  const prefs = {};
  writeStylePrefs(vlak({ measureEdgeFontSize: 16 }), prefs);
  assert.equal(prefs.measureAreaEdgeFontSize, 16);
  const prefs2 = {};
  writeStylePrefs(vlak(), prefs2);
  assert.equal(prefs2.measureAreaEdgeFontSize, 11);
  assert.ok(toolSets.SAVED_PROPERTY_KEYS.includes('measureEdgeFontSize'));
  assert.ok(toolSets.isSavedProperty('measureEdgeFontSize', 16));
  assert.ok(!toolSets.SAVED_PROPERTY_KEYS.includes('measureEdgeLabelOffsets'), 'verschuivingen zijn geen stijl');
  assert.equal(toolSets.prefKeyToAnnKeys('measureArea').get('measureAreaEdgeFontSize')?.[0], 'measureEdgeFontSize');
});

// ── opslaan en heropenen ───────────────────────────────────────────────────

async function leegBlad({ rotatie = 0 } = {}) {
  const doc = await PDFDocument.create();
  const pagina = doc.addPage([595, HOOGTE]);
  if (rotatie) pagina.node.set(PDFName.of('Rotate'), doc.context.obj(rotatie));
  return doc.save();
}

async function laad(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0 }).promise;
  const pagina = await doc.getPage(1);
  const viewport = pagina.getViewport({ scale: 1 });
  const kaart = await extractAnnotationColors(1, await PDFDocument.load(bytes.slice()));
  const modellen = [];
  for (const annot of await pagina.getAnnotations()) {
    modellen.push(await convertPdfAnnotation(annot, 1, viewport, new Map(), kaart));
  }
  await doc.loadingTask.destroy();
  return modellen.filter(Boolean);
}

function document(modellen) {
  state.documents = [{
    id: 'rondgang', filePath: 'C:/rondgang/bron.pdf', pdfDoc: {}, annotations: modellen,
    pageRotations: {}, _annotationPagesReady: new Set([1]), textEdits: [], currentPage: 1,
  }];
  state.activeDocumentIndex = 0;
}

async function opslaan(bronBytes, modellen) {
  let uit = null;
  globalThis.__saverTest = {
    impl: {
      getCachedPdfBytes: () => bronBytes,
      writeBinaryFile: (_pad, bytes) => { uit = bytes; return true; },
      writeBinaryFileAtomic: (_pad, bytes) => { uit = bytes; return true; },
    },
  };
  document(modellen);
  assert.equal(await savePDF('C:/rondgang/uit.pdf', { zonderHandtekeningVraag: true }), true, 'opslaan gelukt');
  return uit;
}

async function veelhoek(bytes) {
  const doc = await PDFDocument.load(bytes);
  const ctx = doc.context;
  const [d] = doc.getPage(0).node.Annots().asArray().map((ref) => ctx.lookup(ref))
    .filter((x) => x.get(PDFName.of('Subtype'))?.toString() === '/Polygon');
  const n = ctx.lookup(ctx.lookup(d.get(PDFName.of('AP'))).get(PDFName.of('N')));
  return {
    dict: d, ctx,
    rect: ctx.lookup(d.get(PDFName.of('Rect'))).asArray().map((x) => x.asNumber()),
    ap: new TextDecoder().decode(n.getContents()),
  };
}

function apTeksten(ap) {
  return [...ap.matchAll(/\/Helv (-?[\d.]+) Tf\n[^\n]*rg\n(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) Tm\n\((.*?)\) Tj/g)]
    .map((m) => ({ grootte: +m[1], x: +m[6], y: +m[7], tekst: m[8] }));
}

function meetvlak(extra = {}) {
  const ann = {
    id: 'ma1', type: 'measureArea', page: 1, points: KADER.map(p => ({ ...p })),
    color: '#ff0000', strokeColor: '#ff0000', fillColor: null, lineWidth: 1, opacity: 1,
    borderStyle: 'solid', hatchPattern: 'none', author: 'Tester',
    createdAt: '2026-10-01T10:00:00.000Z', modifiedAt: '2026-10-01T10:00:00.000Z',
    measureShowEdgeLengths: true, measureScale: 0.5, measureUnit: 'cm',
    ...extra,
  };
  document([ann]);
  meas.herberekenVlakMaat(ann);
  return ann;
}

test('standaardgrootte en geen verschuiving: de appearance en sleutels zijn die van altijd', async () => {
  const ann = meetvlak();
  const bytes = await opslaan(await leegBlad(), [ann]);
  const { dict, ap } = await veelhoek(bytes);
  assert.equal(dict.get(PDFName.of('OPS_EdgeFontSize')), undefined);
  assert.equal(dict.get(PDFName.of('OPS_EdgeLabelOffsets')), undefined);
  assert.ok(apTeksten(ap).filter(t => t.tekst.includes('cm') && t.tekst.length < 9).every(t => t.grootte === 11));
  const [terug] = await laad(bytes);
  assert.equal(terug.measureEdgeFontSize, undefined);
  assert.equal(terug.measureEdgeLabelOffsets, undefined);
});

test('eigen grootte en verschoven maat: in het bestand, in de appearance en terug na heropenen', async () => {
  const gewoon = meetvlak();
  const basis = await opslaan(await leegBlad(), [gewoon]);
  const basisTeksten = apTeksten((await veelhoek(basis)).ap);
  // Zijde 0 is de onderzijde op het scherm (y = 100 in app-ruimte, y omlaag).
  const ann = meetvlak({ measureEdgeFontSize: 16, measureEdgeLabelOffsets: { 0: { x: 30, y: -20 } } });
  const bytes = await opslaan(await leegBlad(), [ann]);
  const { dict, ctx, ap, rect } = await veelhoek(bytes);
  assert.equal(ctx.lookup(dict.get(PDFName.of('OPS_EdgeFontSize'))).asNumber(), 16);
  assert.ok(dict.get(PDFName.of('OPS_EdgeLabelOffsets')), 'verschuivingen in het bestand');

  const teksten = apTeksten(ap);
  const maten = teksten.filter(t => /cm$/.test(t.tekst) && !/\\262/.test(t.tekst) && t.tekst !== '');
  assert.equal(maten.length, 4);
  assert.ok(maten.every(t => t.grootte === 16), 'alle maten op 16 pt');
  // Zijde 0 is de bovenzijde van het vlak (app y = 100, PDF y = 742); zijde 2 de onderzijde.
  const eerst = basisTeksten.filter(t => t.tekst === '100.0 cm');
  const nu = teksten.filter(t => t.tekst === '100.0 cm');
  assert.equal(eerst.length, 2);
  assert.equal(nu.length, 2);
  const nuZijde0 = nu.find(t => t.y >= HOOGTE - 150);
  const eerstZijde0 = eerst.find(t => t.y >= HOOGTE - 150);
  assert.ok(nuZijde0 && eerstZijde0);
  // 20 omhoog (app y -20 = PDF y +20); de grotere letter staat bovendien verder
  // van de zijde, dus de basislijn staat minstens 20 hoger.
  assert.ok(nuZijde0.y >= eerstZijde0.y + 20, `omhoog verschoven (${nuZijde0.y} t.o.v. ${eerstZijde0.y})`);
  // De breedte van het label verschilt met de grootte; vergelijk daarom het midden.
  const midden = (t) => t.x + (t.tekst.length * t.grootte * 0.55) / 2;
  assert.ok(Math.abs((midden(nuZijde0) - midden(eerstZijde0)) - 30) < 1e-6, 'precies 30 naar rechts');
  // De andere maat is alleen groter geworden, niet verschoven (midden gelijk).
  const nuZijde2 = nu.find(t => t.y < HOOGTE - 150);
  const eerstZijde2 = eerst.find(t => t.y < HOOGTE - 150);
  assert.ok(Math.abs(midden(nuZijde2) - midden(eerstZijde2)) < 1e-6);
  // De /Rect omvat elke maat.
  for (const t of teksten) {
    assert.ok(t.x >= rect[0] && t.x <= rect[2] && t.y >= rect[1] && t.y <= rect[3], `${t.tekst} binnen de /Rect`);
  }

  const [terug] = await laad(bytes);
  assert.equal(terug.measureEdgeFontSize, 16);
  assert.deepEqual(terug.measureEdgeLabelOffsets, { 0: { x: 30, y: -20 } });
  // Opnieuw opslaan vanaf het heropende model geeft hetzelfde.
  const weer = await opslaan(await leegBlad(), [terug]);
  const tweede = apTeksten((await veelhoek(weer)).ap);
  assert.deepEqual(tweede.map(t => [t.tekst, t.grootte]), teksten.map(t => [t.tekst, t.grootte]));
});

test('een verschuiving van een zijde die niet meer bestaat doet niets', async () => {
  const ann = meetvlak({ measureEdgeLabelOffsets: { 0: { x: 5, y: 5 }, 9: { x: 400, y: 400 } } });
  const bytes = await opslaan(await leegBlad(), [ann]);
  const { rect } = await veelhoek(bytes);
  assert.ok(rect[2] < 600 && rect[3] < HOOGTE, 'de /Rect neemt het spook niet mee');
  const zonder = meetvlak({ measureEdgeLabelOffsets: { 0: { x: 5, y: 5 } } });
  const bytes2 = await opslaan(await leegBlad(), [zonder]);
  assert.deepEqual(apTeksten((await veelhoek(bytes)).ap), apTeksten((await veelhoek(bytes2)).ap));
});

test('op een gedraaide pagina draait de verschuiving mee en komt hij terug zoals hij was', async () => {
  const ann = meetvlak({ measureEdgeLabelOffsets: { 0: { x: 30, y: -20 } } });
  const bytes = await opslaan(await leegBlad({ rotatie: 90 }), [ann]);
  const [terug] = await laad(bytes);
  assert.ok(Math.abs(terug.measureEdgeLabelOffsets[0].x - 30) < 0.01, JSON.stringify(terug.measureEdgeLabelOffsets));
  assert.ok(Math.abs(terug.measureEdgeLabelOffsets[0].y + 20) < 0.01);
});
