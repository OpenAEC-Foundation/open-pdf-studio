// Every visually closed space gives a room, and an open one says where (#1610).
import assert from 'node:assert/strict';
import test from 'node:test';
import { ruimtenUitWanden, ruimteBijZaad, zoekGaten } from './ruimte.js';

const PT_PER_MM = 72 / 25.4;
const schaal = (n) => PT_PER_MM / n;            // page points per real mm at 1:n
const K = schaal(100);

/** Walls from points in real mm. */
function wanden(lijnen, { dikteMm = 200, k = K, dx = 0, dy = 0 } = {}) {
  return lijnen.map(([x1, y1, x2, y2, d], i) => ({
    id: `w${i}`, startX: dx + x1 * k, startY: dy + y1 * k, endX: dx + x2 * k, endY: dy + y2 * k, dikteMm: d ?? dikteMm,
  }));
}
// 5 x 4 m on the centrelines, 200 mm walls: 4.8 x 3.8 = 18.24 m² net.
const DOOS = [[0, 0, 5000, 0], [5000, 0, 5000, 4000], [5000, 4000, 0, 4000], [0, 4000, 0, 0]];
const punt = (x, y, k = K, dx = 0, dy = 0) => ({ x: dx + x * k, y: dy + y * k });

function kamer(lijnen, opties = {}, zaad = [2000, 2000]) {
  const k = opties.k ?? K;
  const w = wanden(lijnen, opties);
  const { ruimten } = ruimtenUitWanden(w, { pxPerMm: k });
  return ruimteBijZaad(ruimten, punt(...zaad, k, opties.dx ?? 0, opties.dy ?? 0));
}
function m2(lijnen, verwacht, opties, zaad, wat) {
  const r = kamer(lijnen, opties, zaad);
  assert.ok(r, `${wat}: a room`);
  assert.ok(Math.abs(r.oppervlakteM2 - verwacht) < 0.02, `${wat}: ${r.oppervlakteM2} ≈ ${verwacht}`);
  return r;
}

test('joined corners, both drawing directions, any order', () => {
  m2(DOOS, 18.24, {}, undefined, 'box');
  m2([[0, 0, 5000, 0], [5000, 4000, 5000, 0], [5000, 4000, 0, 4000], [0, 0, 0, 4000]], 18.24, {}, undefined, 'mixed directions');
});

test('walls crossing past each other at the corners', () => {
  m2([[-600, 0, 5400, 0], [5000, -500, 5000, 4500], [5500, 4000, -300, 4000], [0, 4700, 0, -700]], 18.24, {}, undefined, 'overshoot');
});

test('ends snapped to a face or a corner of the other wall instead of its centreline', () => {
  // The side walls start on the face of the top and bottom wall.
  m2([[0, 0, 5000, 0], [0, 4000, 5000, 4000], [0, 100, 0, 3900], [5000, 100, 5000, 3900]], 18.24, {}, undefined, 'butting on faces');
  // Snapped to the outer corners: the side walls sit half a wall outwards.
  m2([[0, 0, 5000, 0], [0, 4000, 5000, 4000], [-100, -100, -100, 4100], [5100, -100, 5100, 4100]], 5 * 3.8, {}, undefined, 'outer corners');
});

test('different thicknesses, T-junctions and a dividing inner wall', () => {
  m2([[0, 0, 5000, 0, 300], [5000, 0, 5000, 4000, 100], [5000, 4000, 0, 4000, 200], [0, 4000, 0, 0, 400]],
    4.75 * 3.75, {}, undefined, 'mixed thickness');
  const gedeeld = [...DOOS, [3000, 0, 3000, 4000, 100]];
  m2(gedeeld, 2.85 * 3.8, {}, [1000, 2000], 'left of the inner wall');
  m2(gedeeld, 1.85 * 3.8, {}, [4000, 2000], 'right of the inner wall');
  // An inner wall that stops on the face of the outer walls.
  m2([...DOOS, [3000, 100, 3000, 3900, 100]], 2.85 * 3.8, {}, [1000, 2000], 'inner wall on the faces');
});

test('a wall stub sticking into the room does not lose the room', () => {
  m2([...DOOS, [2500, 0, 2500, 1500, 100]], 18.24 - 0.1 * 1.4, {}, [1000, 2000], 'stub');
});

test('an island is taken off the area and has rooms of its own', () => {
  const zuil = [[2000, 1500, 3000, 1500], [3000, 1500, 3000, 2500], [3000, 2500, 2000, 2500], [2000, 2500, 2000, 1500]];
  const r = m2([...DOOS, ...zuil], 18.24 - 1.2 * 1.2, {}, [1000, 1000], 'around the shaft');
  assert.equal(r.holes.length, 1);
  m2([...DOOS, ...zuil], 0.8 * 0.8, {}, [2500, 2000], 'inside the shaft');
  m2([...DOOS, [2500, 1500, 2500, 2500]], 18.24 - 0.2, {}, [1000, 1000], 'around a free-standing wall');
});

test('three walls meeting and an L-shaped room keep exact corners', () => {
  const l = [[0, 0, 6000, 0], [6000, 0, 6000, 2000], [6000, 2000, 3000, 2000], [3000, 2000, 3000, 5000], [3000, 5000, 0, 5000], [0, 5000, 0, 0]];
  const r = m2(l, 5.8 * 1.8 + 2.8 * 3, {}, [1000, 1000], 'L');
  assert.equal(r.polygoon.length, 6);
});

test('a room with slanted walls', () => {
  m2([[0, 0, 4000, 0, 2], [4000, 0, 0, 3000, 2], [0, 3000, 0, 0, 2]], 6, {}, [800, 800], 'triangle');
});

test('large coordinates and different page scales', () => {
  m2(DOOS, 18.24, { dx: 90000, dy: 120000 }, undefined, 'far from the origin');
  for (const n of [1, 20, 50, 200, 500, 1000]) {
    const k = schaal(n);
    m2(DOOS, 18.24, { k }, undefined, `1:${n}`);
  }
});

test('a door drawn as two wall pieces is still bridged', () => {
  m2([[0, 0, 2000, 0], [2900, 0, 5000, 0], ...DOOS.slice(1)], 18.24, {}, undefined, 'door');
});

function diagnose(lijnen, zaad = [2000, 2000], opties = {}) {
  const k = opties.k ?? K;
  const w = wanden(lijnen, opties);
  assert.equal(ruimteBijZaad(ruimtenUitWanden(w, { pxPerMm: k }).ruimten, punt(...zaad, k)), null, 'no room');
  return zoekGaten(w, punt(...zaad, k), { pxPerMm: k });
}

test('a gap of 1 mm gives no room and points at the gap', () => {
  for (const n of [20, 100, 500]) {
    const k = schaal(n);
    const tKops = diagnose([[0, 0, 5000, 0], [0, 4000, 5000, 4000], [0, 101, 0, 3900], [5000, 100, 5000, 3900]], undefined, { k });
    assert.equal(tKops.reden, 'gat', `1:${n}`);
    assert.equal(tKops.gaten.length, 1);
    assert.ok(Math.abs(tKops.gaten[0].mm - 1) < 0.05, `${tKops.gaten[0].mm} mm`);
    assert.ok(Math.abs(tKops.gaten[0].x1) < 1e-6 && Math.abs(tKops.gaten[0].y1 - 101 * k) < 1e-6, 'at the loose end');
  }
  const inLijn = diagnose([[0, 0, 2000, 0], [2001, 0, 5000, 0], ...DOOS.slice(1)]);
  assert.equal(inLijn.reden, 'gat');
  assert.ok(Math.abs(inLijn.gaten[0].mm - 1) < 0.05);
});

test('two gaps are both reported, a loose wall elsewhere is not', () => {
  const r = diagnose([[0, 0, 4500, 0], [5000, 0, 5000, 4000], [5000, 4000, 0, 4000], [0, 3600, 0, 0],
    [8000, 0, 9000, 0]]);
  assert.equal(r.reden, 'gat');
  assert.equal(r.gaten.length, 2);
});

test('nothing to close, or a click on a wall, says so', () => {
  assert.equal(diagnose([[0, 0, 5000, 0]]).reden, 'open');
  assert.equal(diagnose(DOOS, [2000, 0]).reden, 'opWand');
});
