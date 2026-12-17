import test from 'node:test';
import assert from 'node:assert/strict';
import { rulerTicks, crosshairPoint } from './viewport-guides.js';

const ticks = (extra = {}) => rulerTicks({ origin: 30, pixelsPerPoint: 1, pagePoints: 720, extent: 900, unit: 'in', ...extra });
test('paper rulers place two inches at 144 points and follow pan/zoom', () => {
  const mark = ticks().find(t => t.value === 2);
  assert.equal(mark.position, 174);
  assert.equal(ticks({ origin: -100, pixelsPerPoint: 2 }).find(t => t.value === 2).position, 188);
});
test('mm and inches share paper positions, independent of drawing scale or screen DPI', () => {
  const oneInch = ticks({ pixelsPerPoint: 2 }).find(t => t.value === 1);
  const millimetres = rulerTicks({ origin: 30, pixelsPerPoint: 2, pagePoints: 720, extent: 900, unit: 'mm' });
  const twenty = millimetres.find(t => t.value === 20);
  assert.ok(Math.abs((oneInch.position - 30) / (twenty.position - 30) - 1.27) < 1e-10);
});
test('only visible ticks inside the displayed page are generated', () => {
  for (const zoom of [0.001, 0.1, 1, 10, 100000]) {
    const result = ticks({ pixelsPerPoint: zoom, origin: -50 });
    assert.ok(result.length < 100);
    for (const tick of result) {
      assert.ok(tick.position >= 24 && tick.position <= 900);
      assert.ok(tick.value >= 0 && tick.value <= 10);
    }
  }
  assert.deepEqual(ticks({ origin: 2000 }), []);
  assert.deepEqual(ticks({ origin: -2000 }), []);
});
test('displayed rotated/CropBox dimensions bound each ruler separately', () => {
  assert.ok(ticks({ pagePoints: 144 }).every(t => t.value <= 2));
  assert.ok(ticks({ pagePoints: 72 }).every(t => t.value <= 1));
});
test('invalid geometry does not create loops or misleading ruler marks', () => {
  for (const pixelsPerPoint of [0, -1, NaN, Infinity]) assert.deepEqual(ticks({ pixelsPerPoint }), []);
  for (const pagePoints of [0, -1, NaN, Infinity]) assert.deepEqual(ticks({ pagePoints }), []);
});
test('crosshairs use CSS coordinates, stop at viewport edges, and clear on leave', () => {
  const bounds = { left: 200, top: 100, width: 800, height: 600 };
  assert.deepEqual(crosshairPoint({ x: 350, y: 240 }, bounds), { x: 150, y: 140 });
  for (const p of [null, { x: 199, y: 240 }, { x: 1000, y: 240 }, { x: 350, y: 700 }]) assert.equal(crosshairPoint(p, bounds), null);
});
