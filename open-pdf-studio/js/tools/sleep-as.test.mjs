// Shift tijdens het verplaatsen: horizontaal of verticaal (#1634).
import test from 'node:test';
import assert from 'node:assert/strict';
import { rechteVerplaatsing, verplaatstHeleVorm } from './sleep-as.js';

test('alleen de overheersende as telt, de andere is precies 0', () => {
  assert.deepEqual(rechteVerplaatsing(40, 7.3), { dx: 40, dy: 0 });
  assert.deepEqual(rechteVerplaatsing(-3, -80), { dx: 0, dy: -80 });
  assert.deepEqual(rechteVerplaatsing(0, 0), { dx: 0, dy: 0 });
});

test('de as wisselt mee met de sleep', () => {
  assert.equal(rechteVerplaatsing(20, 19).dy, 0);
  assert.equal(rechteVerplaatsing(20, 21).dx, 0);
});

test('nooit -0: die zou als wijziging in het document belanden', () => {
  const r = rechteVerplaatsing(-5, 0, (x, y) => ({ x, y }), (x, y) => ({ x: -x, y: -y }));
  assert.ok(Object.is(r.dy, 0));
});

test('in een kwartslag gedraaide weergave gelden de assen van het scherm', () => {
  const naarWeergave = (x, y) => ({ x: -y, y: x });
  const naarPagina = (u, v) => ({ x: v, y: -u });
  assert.deepEqual(rechteVerplaatsing(3, 50, naarWeergave, naarPagina), { dx: 0, dy: 50 });
  // Een weergave onder 45 graden: horizontaal op het scherm is schuin op de pagina.
  const w = Math.SQRT1_2;
  const r = rechteVerplaatsing(10, 0, (x, y) => ({ x: w * (x - y), y: w * (x + y) * 0.9 }),
    (u, v) => ({ x: w * (u + v), y: w * (v - u) }));
  assert.ok(Math.abs(r.dx - 5) < 1e-9 && Math.abs(r.dy + 5) < 1e-9);
});

test('de middengrepen verplaatsen de hele vorm, een label of hoek niet', () => {
  for (const g of ['rect_center', 'circle_center', 'line_mid', 'callout_move']) assert.ok(verplaatstHeleVorm(g), g);
  for (const g of ['label_move', 'tl', 'rotate', 'polyline_node_0', null]) assert.ok(!verplaatstHeleVorm(g), String(g));
});
