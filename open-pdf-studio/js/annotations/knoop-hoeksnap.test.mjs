// Angle snap (Shift) for the segments of a polyline (#1314): while drawing and
// while dragging a vertex the segment to the neighbouring vertex snaps to the
// angle steps, measured from the page axes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { hoekSnapVanaf, knoopHoekSnap } from './knoop-hoeksnap.js';

const bijna = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

test('a new segment snaps to the nearest angle step and keeps its length', () => {
  const p = hoekSnapVanaf({ x: 100, y: 100 }, 200, 108, 45);
  bijna(p.y, 100);
  bijna(p.x, 100 + Math.hypot(100, 8));
  const d = hoekSnapVanaf({ x: 0, y: 0 }, 50, 60, 45);
  bijna(d.x, d.y);
  const v = hoekSnapVanaf({ x: 0, y: 0 }, 3, -80, 15);
  bijna(v.x, 0);
  bijna(v.y, -Math.hypot(3, 80));
});

test('a point on top of its start stays where it is', () => {
  assert.deepEqual(hoekSnapVanaf({ x: 5, y: 5 }, 5, 5, 45), { x: 5, y: 5 });
});

test('a dragged vertex snaps its segment to the page axes, not to its old place', () => {
  // A sloping line; the end vertex is dragged to just above the height of the start.
  const punten = [{ x: 0, y: 0 }, { x: 100, y: 70 }];
  const p = knoopHoekSnap(punten, 1, 120, 6, 45, false);
  bijna(p.y, 0); // horizontal from the first vertex
  assert.ok(p.x > 100);
});

test('with two neighbours the segment that needs the smallest correction wins', () => {
  const punten = [{ x: 0, y: 0 }, { x: 50, y: 50 }, { x: 200, y: 100 }];
  // Close to the horizontal through the next vertex.
  const a = knoopHoekSnap(punten, 1, 60, 97, 90, false);
  bijna(a.y, 100);
  // Close to the vertical through the previous vertex.
  const b = knoopHoekSnap(punten, 1, 4, 60, 90, false);
  bijna(b.x, 0);
});

test('the ends of an open line have one neighbour, a closed ring wraps around', () => {
  const punten = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];
  // Open: the first vertex only looks at the second.
  const open = knoopHoekSnap(punten, 0, 97, -80, 90, false);
  bijna(open.x, 100);
  // Closed: the last vertex is a neighbour too; here it is the closer one.
  const dicht = knoopHoekSnap(punten, 0, 30, 96, 90, true);
  bijna(dicht.y, 100);
});

test('a single point is not snapped', () => {
  assert.deepEqual(knoopHoekSnap([{ x: 1, y: 2 }], 0, 9, 9, 45, true), { x: 9, y: 9 });
});
