// Ctrl+Z / Ctrl+Y op een tekening in aanbouw (#1599).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vorigeStand, maakPuntHerstel } from './punt-stappen.js';

const a = { x: 0, y: 0 }, b = { x: 10, y: 0 }, c = { x: 10, y: 10, arc: true, bulge: 0.3 };

test('een stap terug haalt het laatste punt weg, tot er niets meer is', () => {
  let s = vorigeStand({ points: [a, b, c] });
  assert.deepEqual(s.points, [a, b]);
  s = vorigeStand(vorigeStand(s));
  assert.deepEqual(s.points, []);
  assert.equal(vorigeStand(s), null);
  assert.equal(vorigeStand(null), null);
});

test('in de gatenfase komt eerst het laatste gat en dan de buitenrand weer open', () => {
  const stand = { points: [], phase: 'holes', outer: [a, b, c], holes: [[a, b, c]] };
  const open = vorigeStand(stand);
  assert.deepEqual(open.points, [a, b, c]);
  assert.deepEqual(open.holes, []);
  assert.equal(open.phase, 'holes');
  const buiten = vorigeStand({ points: [], phase: 'holes', outer: [a, b, c], holes: [] });
  assert.deepEqual(buiten, { points: [a, b, c], phase: 'outer', outer: null, holes: [] });
});

test('vooruit zet precies terug wat weg is gehaald, ook na het laatste punt', () => {
  const h = maakPuntHerstel();
  let s = h.terug('polyline:1', { points: [a, b] });
  s = h.terug('polyline:1', s);
  assert.deepEqual(s.points, []);
  s = h.vooruit('polyline:1', s);
  assert.deepEqual(s.points, [a]);
  s = h.vooruit('polyline:1', s);
  assert.deepEqual(s.points, [a, b]);
  assert.equal(h.vooruit('polyline:1', s), null);
});

test('vooruit doet niets na een nieuw punt, een ander gereedschap of wissen', () => {
  const h = maakPuntHerstel();
  const s = h.terug('polyline:1', { points: [a, b] });
  assert.equal(h.vooruit('polyline:1', { points: [a, c] }), null);
  assert.equal(h.vooruit('spline:1', s), null);
  h.wis();
  assert.equal(h.vooruit('polyline:1', s), null);
});
