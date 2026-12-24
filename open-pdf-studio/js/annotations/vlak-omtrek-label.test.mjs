// De omtrek naast de oppervlakte in het label van een meetvlak (GitHub #1464).
import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';

register('../core/app-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../core/app-test-hooks.mjs');
installeerBrowserStubs();

const { state } = await import('../core/state.ts');
const { vlakLabelTekst, vlakOmtrekTekst, vlakOmtrekWaarde, toontOmtrek, raaktVerschovenLabel } = await import('./vlak-label.js');
const { meetvlakRect } = await import('../pdf/saver/meetvlak-opslaan.js');
const { buildMeasureAreaAP } = await import('../pdf/saver/appearance-vectors.js');

// 1:100 in mm: 1 punt = 35,28 mm.
const MM_PER_PT = 25.4 * 100 / 72;
const rechthoek = (b, h) => [{ x: 0, y: 0 }, { x: b, y: 0 }, { x: b, y: h }, { x: 0, y: h }];
const mm2 = (pxArea) => pxArea * MM_PER_PT * MM_PER_PT;
const m = (meter) => meter * 1000 / MM_PER_PT; // meter -> punten
const vlak = (extra = {}) => ({
  type: 'measureArea', page: 1, points: rechthoek(m(4), m(3)),
  measureValue: mm2(m(4) * m(3)), measureUnit: 'mm²', measureText: '12.00 m²',
  measureShowPerimeter: true, ...extra,
});

test('a 4 x 3 m area reads 12.00 m² · P 14.00 m', () => {
  assert.equal(vlakLabelTekst(vlak()), '12.00 m² · P 14.00 m');
});

test('without the per-annotation switch the label is the area alone', () => {
  assert.equal(vlakLabelTekst(vlak({ measureShowPerimeter: undefined })), '12.00 m²');
  assert.equal(vlakLabelTekst(vlak({ measureShowPerimeter: false })), '12.00 m²');
  assert.equal(toontOmtrek(vlak({ measureShowPerimeter: undefined })), false);
});

test('a 3-4-5 m triangle counts the closing edge: P 12.00 m', () => {
  const driehoek = [{ x: 0, y: 0 }, { x: m(4), y: 0 }, { x: 0, y: m(3) }];
  const a = vlak({ points: driehoek, measureValue: mm2(m(4) * m(3) / 2), measureText: '6.00 m²' });
  assert.equal(vlakLabelTekst(a), '6.00 m² · P 12.00 m');
});

test('a hole adds its outline: 4 x 3 with a 1 x 1 hole is 11.00 m² and P 18.00 m', () => {
  const gat = [{ x: m(1), y: m(1) }, { x: m(2), y: m(1) }, { x: m(2), y: m(2) }, { x: m(1), y: m(2) }];
  const a = vlak({ holes: [gat], measureValue: mm2(m(4) * m(3) - m(1) * m(1)), measureText: '11.00 m²' });
  assert.equal(vlakLabelTekst(a), '11.00 m² · P 18.00 m');
});

test('the perimeter does not depend on the document scale (renamed copy)', () => {
  state.documents = [{ id: 'd', pdfDoc: { numPages: 1 }, annotations: [], measureScale: null }];
  assert.equal(vlakOmtrekTekst(vlak()), '14.00 m');
  state.documents = [{ id: 'd', pdfDoc: { numPages: 1 }, annotations: [], measureScale: { pixelsPerUnit: 99, unit: 'cm' } }];
  assert.equal(vlakOmtrekTekst(vlak()), '14.00 m');
});

test('the unit follows the area unit: cm², ft² and area-only units', () => {
  const cm = vlak({ measureAreaUnit: 'cm²' });
  assert.equal(vlakOmtrekWaarde(cm).unit, 'cm');
  assert.ok(Math.abs(vlakOmtrekWaarde(cm).value - 1400) < 1e-6);
  const ha = vlak({ measureAreaUnit: 'ha' });
  assert.equal(vlakOmtrekWaarde(ha).unit, 'm');
  assert.ok(Math.abs(vlakOmtrekWaarde(ha).value - 14) < 1e-9);
  // Voet: 10 x 10 ft, 1 punt = 0,5 ft -> 20 x 20 punten.
  const ft = { type: 'measureArea', page: 1, points: rechthoek(20, 20), measureValue: 100, measureUnit: 'ft²', measureText: '100.00 ft²', measureShowPerimeter: true };
  assert.equal(vlakOmtrekWaarde(ft).unit, 'ft');
  assert.ok(Math.abs(vlakOmtrekWaarde(ft).value - 40) < 1e-9);
});

test('the precision field applies to both numbers', () => {
  const a = vlak({ measurePrecision: 1, measureText: '12.0 m²' });
  assert.equal(vlakLabelTekst(a), '12.0 m² · P 14.0 m');
  const b = vlak({ measurePrecision: 0, measureText: '12 m²' });
  assert.equal(vlakLabelTekst(b), '12 m² · P 14 m');
});

test('the rect grows to hold the longer label of a narrow area; area alone keeps the old rect', () => {
  const smal = vlak({ points: rechthoek(10, 200), measureValue: mm2(2000) });
  const X = (x) => x, Y = (y) => y;
  const kort = meetvlakRect(smal, X, Y, null, 0);
  const lang = meetvlakRect(smal, X, Y, null, 0, vlakLabelTekst(smal));
  assert.ok(lang[2] - lang[0] > kort[2] - kort[0]);
  const zonder = meetvlakRect(smal, X, Y, null, 0, undefined);
  assert.deepEqual(zonder, kort);
});

test('a label dragged beside its area is found, one in its own place is not looked for (#1443)', () => {
  const ann = vlak({ labelX: 300, labelY: 50, measureShowPerimeter: false });
  assert.equal(raaktVerschovenLabel(ann, 300, 46), true);
  assert.equal(raaktVerschovenLabel(ann, 280, 46), true);
  assert.equal(raaktVerschovenLabel(ann, 200, 46), false);
  assert.equal(raaktVerschovenLabel(ann, 300, 80), false);
  assert.equal(raaktVerschovenLabel({ ...ann, measureShowLabel: false }, 300, 46), false);
  assert.equal(raaktVerschovenLabel(vlak(), 57, 42), false);
});

test('the appearance has the label where it was dragged, inside /Rect (#1443)', () => {
  const Y = (y) => 800 - y;
  const ann = vlak({ labelX: 300, labelY: 50 });
  const { content } = buildMeasureAreaAP({ points: ann.points, X: (x) => x, Y, strokeColorHex: '#ff0000', lineWidth: 1, text: '12', labelX: 300, labelY: 50 });
  const [, x, y] = /([\d.]+) ([\d.]+) Td/.exec(content).map(Number);
  assert.ok(Math.abs(x - 300) < 10 && Math.abs(y - 750) < 6, `text at ${x}, ${y}`);
  const [x0, y0, x1, y1] = meetvlakRect(ann, (v) => v, Y, [], 0, '12');
  assert.ok(x0 <= x && x1 >= 300 && y0 <= y && y1 >= 750, 'inside /Rect');
});
