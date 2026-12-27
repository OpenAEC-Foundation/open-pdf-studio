import test from 'node:test';
import assert from 'node:assert/strict';
import { maatlijnAfstand } from './maatlijn-afstand.js';

const p1 = { x: 100, y: 100 };
const p2 = { x: 300, y: 100 };

test('the click sets the side and the distance of the dimension line', () => {
  assert.equal(maatlijnAfstand(p1, p2, { x: 180, y: 160 }, undefined), 60);
  assert.equal(maatlijnAfstand(p1, p2, { x: 180, y: 75 }, undefined), -25);
  // Along the measured line the position of the click does not matter.
  assert.equal(maatlijnAfstand(p1, p2, { x: 900, y: 160 }, undefined), 60);
});

test('a sloped dimension measures the distance square to the measured points', () => {
  const d = maatlijnAfstand({ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 40 }, null);
  assert.ok(Math.abs(d - 40 * Math.SQRT1_2) < 1e-9);
});

test('measureDistFixedOffset keeps a fixed distance and only takes the side', () => {
  assert.equal(maatlijnAfstand(p1, p2, { x: 180, y: 160 }, 18), 18);
  assert.equal(maatlijnAfstand(p1, p2, { x: 180, y: 75 }, 18), -18);
  assert.equal(maatlijnAfstand(p1, p2, { x: 180, y: 160 }, 0), 60);
});
