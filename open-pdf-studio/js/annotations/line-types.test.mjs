// De tabel met lijntypes (line-types.js): de oude types blijven bit-voor-bit
// gelijk op elke plek die ze gebruikt, de nieuwe zes staan er bij lijndikte 1
// zoals aangeleverd, en het laden herkent ze zonder oude bestanden te veranderen.

import assert from 'node:assert/strict';
import test from 'node:test';
import { LIJNTYPEN, streepPatroon, extraLijntypeUitStreep, lijntypeUitSleutel } from './line-types.js';
import { applyBorderStyle } from './rendering/decorations.js';
import { inktStreepPatroon } from './pressure-ink.js';
import { dashArrayForStyle } from '../pdf/saver/appearance-vectors.js';
import { buildBorderStyle, streepOperator } from '../pdf/saver/utils.js';
import { EIGEN_STREEPPATRONEN, lijnstijlUitStreep } from '../pdf/loader/pdf-helpers.js';

// De patronen zoals ze vóór de tabel in de code stonden (letterlijk overgenomen).
const OUD = {
  solid: null,
  dashed: [3, 4],
  dotted: [2, 4],
  'dash-dot': [10, 8, 2, 8],
  'dash-dot-dot': [10, 8, 2, 8, 2, 8],
  'long-dash': [20, 10],
  'long-dash-dot': [20, 10, 2, 10],
  'long-dash-dot-dot': [20, 10, 2, 10, 2, 10],
};
const NIEUW = {
  'dash-2-2': [2, 2],
  'dash-3-3': [3, 3],
  'dash-4-4': [4, 4],
  'dash-4-3-2-3': [4, 3, 2, 3],
  'dash-4-3-16-3': [4, 3, 16, 3],
  'dash-8-4-4-4': [8, 4, 4, 4],
};
const DIKTES = [0.5, 1, 2, 5];
const ctxStub = () => { const c = { lineWidth: 1, dash: null, setLineDash(d) { c.dash = d; } }; return c; };
const contextStub = { obj: (o) => o };

test('the table holds every old type unchanged and the six new ones', () => {
  for (const [id, p] of Object.entries({ ...OUD, ...NIEUW })) {
    const t = LIJNTYPEN.find((x) => x.id === id);
    assert.ok(t, id);
    assert.deepEqual(t.patroon ? [...t.patroon] : null, p, id);
  }
  assert.equal(LIJNTYPEN.length, Object.keys(OUD).length + Object.keys(NIEUW).length);
  assert.equal(new Set(LIJNTYPEN.map((t) => t.id)).size, LIJNTYPEN.length, 'unique ids');
  assert.equal(new Set(LIJNTYPEN.map((t) => t.i18n)).size, LIJNTYPEN.length, 'unique i18n keys');
});

for (const breedte of DIKTES) {
  for (const [id, oud] of Object.entries(OUD)) {
    test(`old type ${id} at line width ${breedte}: screen, ink, appearance, /BS /D and loader give the old array`, () => {
      const ctx = ctxStub(); ctx.lineWidth = breedte;
      applyBorderStyle(ctx, id);
      assert.deepEqual(ctx.dash, oud || [], 'screen');
      assert.deepEqual(inktStreepPatroon(id), oud, 'ink pen');
      assert.deepEqual(dashArrayForStyle(id), oud, 'appearance');
      assert.equal(streepOperator(id), oud ? `[${oud.join(' ')}] 0 d\n` : '', 'dash operator');
      const bs = buildBorderStyle(contextStub, breedte, id);
      assert.equal(bs.W, breedte);
      assert.equal(bs.S, oud ? 'D' : 'S');
      assert.deepEqual(bs.D, oud || undefined, '/BS /D');
      assert.equal('OPS_LineType' in bs, false, 'old types write no extra key');
      if (oud) {
        assert.deepEqual(EIGEN_STREEPPATRONEN[id], oud, 'loader table');
        assert.equal(lijnstijlUitStreep(oud, breedte), id, 'loader, with width');
        assert.equal(lijnstijlUitStreep(oud), id, 'loader, no width');
      }
    });
  }
}

for (const breedte of DIKTES) {
  for (const [id, p] of Object.entries(NIEUW)) {
    test(`new type ${id} at line width ${breedte}: the same array everywhere (no scaling)`, () => {
      const ctx = ctxStub(); ctx.lineWidth = breedte;
      applyBorderStyle(ctx, id);
      assert.deepEqual(ctx.dash, p);
      assert.deepEqual(inktStreepPatroon(id), p);
      assert.deepEqual(dashArrayForStyle(id), p);
      const bs = buildBorderStyle(contextStub, breedte, id);
      assert.deepEqual(bs.D, p);
      assert.equal(bs.OPS_LineType, id);
      assert.equal(lijnstijlUitStreep(bs.D, breedte, bs.OPS_LineType), id);
    });
  }
}

test('the loader only knows the seven old patterns as own patterns', () => {
  assert.deepEqual(Object.keys(EIGEN_STREEPPATRONEN).sort(), Object.keys(OUD).filter((k) => k !== 'solid').sort());
});

test('a foreign /D equal to one of the new patterns gets that type, with tolerance', () => {
  assert.equal(lijnstijlUitStreep([3, 3]), 'dash-3-3');
  assert.equal(lijnstijlUitStreep([4, 4]), 'dash-4-4');
  assert.equal(lijnstijlUitStreep([4, 3, 2, 3]), 'dash-4-3-2-3');
  assert.equal(lijnstijlUitStreep([4, 3, 16, 3]), 'dash-4-3-16-3');
  assert.equal(lijnstijlUitStreep([8, 4, 4, 4]), 'dash-8-4-4-4');
  assert.equal(lijnstijlUitStreep([4.02, 2.98, 16.01, 3]), 'dash-4-3-16-3');
  assert.equal(lijnstijlUitStreep([4.3, 3, 2, 3]), 'dashed', 'outside the tolerance: as before');
});

test('a foreign /D scaled by the line width gets the type too', () => {
  assert.equal(lijnstijlUitStreep([8, 6, 4, 6], 2), 'dash-4-3-2-3');
  assert.equal(lijnstijlUitStreep([20, 15, 80, 15], 5), 'dash-4-3-16-3');
  assert.equal(lijnstijlUitStreep([12, 12], 4), 'dash-3-3');
  assert.equal(extraLijntypeUitStreep([2, 1.5, 1, 1.5], 0.5), 'dash-4-3-2-3', 'thin line, divided');
  assert.equal(extraLijntypeUitStreep([5, 3, 2, 3], 0.5), null, 'not matching either way');
});

test('old files load as before: the patterns older versions wrote and other classic ones', () => {
  assert.equal(lijnstijlUitStreep([2, 2]), 'dotted', 'older dotted [2 2] stays dotted');
  assert.equal(lijnstijlUitStreep([2, 2], 2), 'dotted');
  assert.equal(lijnstijlUitStreep([8, 4]), 'dashed', 'older dashed [8 4] stays dashed');
  assert.equal(lijnstijlUitStreep([8, 4], 3), 'dashed');
  assert.equal(lijnstijlUitStreep([1, 3]), 'dotted');
  assert.equal(lijnstijlUitStreep([6, 3, 1, 3]), 'dashed', 'unknown pattern: replaced by dashed');
  assert.equal(lijnstijlUitStreep([3]), null);
});

test('only the private key tells the new [2 2] from the older dotted [2 2]', () => {
  assert.equal(lijnstijlUitStreep([2, 2], 1, 'dash-2-2'), 'dash-2-2');
  assert.equal(lijnstijlUitStreep([2, 2], 1, null), 'dotted');
  // A key that does not fit the pattern (edited elsewhere) is ignored.
  assert.equal(lijnstijlUitStreep([8, 4], 1, 'dash-2-2'), 'dashed');
  assert.equal(lijntypeUitSleutel('dashed', [3, 4]), null, 'only extra types use the key');
  assert.equal(lijntypeUitSleutel('nonsense', [2, 2]), null);
});

test('streepPatroon returns a copy', () => {
  const a = streepPatroon('dash-4-4'); a[0] = 99;
  assert.deepEqual(streepPatroon('dash-4-4'), [4, 4]);
  assert.equal(streepPatroon('solid'), null);
  assert.equal(streepPatroon('gas'), null);
});
