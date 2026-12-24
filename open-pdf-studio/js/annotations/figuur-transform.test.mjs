// Draaien en schalen als figuur (#1384, #1632): elke soort annotatie krijgt
// precies dezelfde afbeelding, zodat een groep zijn vorm houdt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { transformeerFiguur, zetTerug } from './figuur-transform.js';
import { figuren, merkpunten, beeldVan, afwijking } from './figuren.testhulp.mjs';

const kopie = (o) => JSON.parse(JSON.stringify(o));

for (const [naam, ann] of Object.entries(figuren())) {
  test(`${naam}: elk punt draait en schaalt om hetzelfde punt`, () => {
    for (const t of [{ cx: 300, cy: 400, hoek: 37 }, { cx: 300, cy: 400, factor: 1.6 }, { cx: 50, cy: 90, hoek: -120, factor: 0.4 }]) {
      const na = kopie(ann);
      assert.equal(transformeerFiguur(na, t), true);
      const verwacht = merkpunten(ann).map((p) => beeldVan(p, t));
      assert.ok(verwacht.length > 0);
      assert.ok(afwijking(merkpunten(na), verwacht) < 1e-6, `${JSON.stringify(t)}: ${JSON.stringify(merkpunten(na))}`);
      assert.equal(na.lineWidth, ann.lineWidth, 'lijndikte blijft');
      // Heen en terug is hetzelfde.
      transformeerFiguur(na, { cx: t.cx, cy: t.cy, hoek: -(t.hoek || 0), factor: 1 / (t.factor || 1) });
      assert.ok(afwijking(merkpunten(na), merkpunten(ann)) < 1e-6, 'heen en terug');
    }
  });
}

test('de invoer blijft heel: een ondiepe kopie van vooraf verandert niet mee', () => {
  for (const ann of Object.values(figuren())) {
    const voor = kopie(ann);
    transformeerFiguur({ ...ann }, { cx: 0, cy: 0, hoek: 25, factor: 2 });
    assert.deepEqual(ann, voor, ann.id);
  }
});

test('elke stap opnieuw vanuit het origineel: de hoek stapelt zich niet op', () => {
  const voor = { type: 'box', x: 0, y: 0, width: 10, height: 10 };
  const ann = { ...voor, _cache: 1 };
  for (const hoek of [10, 20, 30]) {
    zetTerug(ann, { ...voor });
    transformeerFiguur(ann, { cx: 0, cy: 0, hoek });
    assert.equal(ann.rotation, hoek);
  }
  assert.deepEqual(zetTerug(ann, { ...voor }), { ...voor, _cache: 1 });
});

test('het bewaarde vak van een vlak volgt zijn punten', () => {
  const { meetvlak } = figuren();
  transformeerFiguur(meetvlak, { cx: 250, cy: 560, hoek: 90 });
  assert.deepEqual([meetvlak.x, meetvlak.y, meetvlak.width, meetvlak.height], [190, 560, 60, 80]);
});

test('een kwartslag laat een rechte lijn precies recht', () => {
  const lijn = { type: 'line', startX: 0.1, startY: 7.3, endX: 90.7, endY: 7.3 };
  transformeerFiguur(lijn, { cx: 33.3, cy: 12.7, hoek: 90 });
  assert.equal(lijn.startX, lijn.endX);
});

test('tekst schaalt mee, een notitie en een telmarkering houden hun maat', () => {
  const { tekstvak } = figuren();
  transformeerFiguur(tekstvak, { cx: 0, cy: 0, factor: 2 });
  assert.equal(tekstvak.fontSize, 24);
  const notitie = { type: 'comment', x: 10, y: 20, width: 24, height: 24 };
  transformeerFiguur(notitie, { cx: 0, cy: 0, factor: 2 });
  assert.deepEqual([notitie.width, notitie.x + 12, notitie.y + 12], [24, 44, 64]);
  const tel = { type: 'count', x: 10, y: 20 };
  transformeerFiguur(tel, { cx: 0, cy: 0, factor: 2, hoek: 90 });
  assert.ok(Math.abs(tel.x + 40) < 1e-9 && Math.abs(tel.y - 20) < 1e-9);
  assert.equal(tel.rotation, undefined);
});

test('een zelf geplaatste knik van een aanhaalvak draait mee', () => {
  const vak = { type: 'callout', x: 100, y: 100, width: 100, height: 40, arrowX: 300, arrowY: 200, armOriginX: 200, armOriginY: 120, kneeX: 280, kneeY: 120 };
  const t = { cx: 0, cy: 0, hoek: 30 };
  const na = { ...vak };
  transformeerFiguur(na, t);
  const knik = beeldVan({ x: 280, y: 120 }, t);
  assert.ok(Math.hypot(na.kneeX - knik.x, na.kneeY - knik.y) < 1e-6);
  assert.equal(na.rotation, 30);
});

test('de verschuiving van een maattekst draait mee, zonder te verplaatsen', () => {
  const { maatlijn } = figuren();
  transformeerFiguur(maatlijn, { cx: 900, cy: 900, hoek: 90 });
  assert.deepEqual([maatlijn.textOffsetX, maatlijn.textOffsetY], [8, 6]);
});

test('schuine tekstmarkeringen houden hun vierhoeken en vakken in de pas', () => {
  const m = { type: 'textHighlight', quads: [[{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 4 }, { x: 0, y: 4 }]] };
  transformeerFiguur(m, { cx: 0, cy: 0, hoek: 90 });
  assert.deepEqual([m.x, m.y, m.width, m.height], [-4, 0, 4, 10]);
});

test('een vergrendelde annotatie en een ongeldige beweging doen niets', () => {
  const vak = { type: 'box', x: 1, y: 2, width: 3, height: 4 };
  for (const [extra, t] of [[{ locked: true }, { hoek: 10 }], [{}, { factor: 0 }], [{}, { factor: NaN }], [{}, { hoek: Infinity }]]) {
    const a = { ...vak, ...extra };
    assert.equal(transformeerFiguur(a, { cx: 0, cy: 0, ...t }), false);
    assert.deepEqual(a, { ...vak, ...extra });
  }
});
