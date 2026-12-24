// Aanraakgebaren op de telefoon (#1499, #1501).
import assert from 'node:assert/strict';
import test from 'node:test';
import { bladerRichting, klemInVak, knijpSchaal, tweeVingers, MIN_SCHAAL, MAX_SCHAAL } from './gebaar-regels.js';

const veeg = (o) => bladerRichting({ dx: -120, dy: 10, duur: 200, tool: 'select', viewMode: 'single', ...o });

test('een vlakke veeg bladert, alleen per pagina en met een bladergereedschap', () => {
  assert.equal(veeg(), 1);
  assert.equal(veeg({ dx: 120 }), -1);
  assert.equal(veeg({ rtl: true }), -1);
  assert.equal(veeg({ viewMode: 'continuous' }), 0);
  assert.equal(veeg({ tool: 'draw' }), 0);
  assert.equal(veeg({ dx: -40 }), 0);
  assert.equal(veeg({ dy: 100 }), 0);
  assert.equal(veeg({ duur: 800 }), 0);
});

test('ingezoomd schuift een veeg eerst de pagina', () => {
  assert.equal(veeg({ scrollLeft: 50, maxScroll: 200 }), 0);
  assert.equal(veeg({ scrollLeft: 200, maxScroll: 200 }), 1);
  assert.equal(veeg({ dx: 120, scrollLeft: 50, maxScroll: 200 }), 0);
});

test('knijpen volgt de vingers en blijft binnen de grenzen', () => {
  const v = tweeVingers({ clientX: 0, clientY: 0 }, { clientX: 30, clientY: 40 });
  assert.deepEqual(v, { afstand: 50, x: 15, y: 20 });
  assert.equal(knijpSchaal(1, 50, 100), 2);
  assert.equal(knijpSchaal(1, 0, 100), 1);
  assert.equal(knijpSchaal(1, 100, 1), MIN_SCHAAL);
  assert.equal(knijpSchaal(4, 10, 100), MAX_SCHAAL);
});

test('een notitievenster schuift het beeld in', () => {
  const vak = { left: 0, top: 48, right: 393, bottom: 700 };
  assert.deepEqual(klemInVak({ x: 350, y: 690 }, { w: 230, h: 150 }, vak), { x: 159, y: 546 });
  assert.deepEqual(klemInVak({ x: 100, y: 100 }, { w: 230, h: 150 }, vak), { x: 100, y: 100 });
  assert.deepEqual(klemInVak({ x: 50, y: 0 }, { w: 500, h: 900 }, vak), { x: 4, y: 52 });
});
