// The L-shape is a closed polygon whose orientation follows the drag (#1382).
import assert from 'node:assert/strict';
import test from 'node:test';
import { lVormPunten } from './veelhoek-punten.js';

const vak = { x: 0, y: 0, width: 100, height: 100 };
const binnen = (p, ring) => {
  let in_ = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) in_ = !in_;
  }
  return in_;
};
const punten = { TL: { x: 10, y: 10 }, TR: { x: 90, y: 10 }, BL: { x: 10, y: 90 }, BR: { x: 90, y: 90 } };
const uitsnede = (ring) => Object.keys(punten).filter((k) => !binnen(punten[k], ring));

test('a drag down and right keeps the old shape, the other directions mirror it', () => {
  assert.deepEqual(uitsnede(lVormPunten(0, 0, 100, 100, vak)), ['TR']);
  assert.deepEqual(uitsnede(lVormPunten(100, 0, 0, 100, vak)), ['TL']);
  assert.deepEqual(uitsnede(lVormPunten(0, 100, 100, 0, vak)), ['BR']);
  assert.deepEqual(uitsnede(lVormPunten(100, 100, 0, 0, vak)), ['BL']);
});

test('six corners in the same winding for every direction, not repeated', () => {
  const som = (r) => r.reduce((s, a, i) => s + a.x * r[(i + 1) % r.length].y - r[(i + 1) % r.length].x * a.y, 0);
  for (const [sx, sy] of [[0, 0], [100, 0], [0, 100], [100, 100]]) {
    const ring = lVormPunten(sx, sy, 100 - sx, 100 - sy, vak);
    assert.equal(ring.length, 6);
    assert.ok(som(ring) > 0);
  }
});
