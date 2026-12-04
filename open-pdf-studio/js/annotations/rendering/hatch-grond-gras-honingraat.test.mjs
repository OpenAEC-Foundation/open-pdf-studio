// Earth, grass and honeycomb hatches (#1329): the line families of one
// pattern must lie on one grid, so cells close and tufts are complete.
//
// The segments are worked out the way drawLineFamily places them: line i of a
// family starts at origin + i * deltaY along the normal + i * deltaX along the
// line, and its dashes repeat from there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { getHatchPattern } from './hatch-patterns.js';

const RAD = Math.PI / 180;

/** The dashes of a pattern around the origin, as [x1, y1, x2, y2]. */
function segmenten(id, bereik = 60) {
  const uit = [];
  for (const f of getHatchPattern(id).lineFamilies) {
    const d = { x: Math.cos(f.angle * RAD), y: Math.sin(f.angle * RAD) };
    const n = { x: -d.y, y: d.x };
    const [streep, gat] = f.dashPattern.map(Math.abs);
    const periode = streep + gat;
    for (let i = -20; i <= 20; i++) {
      const ox = f.originX + i * f.deltaY * n.x + i * (f.deltaX || 0) * d.x;
      const oy = f.originY + i * f.deltaY * n.y + i * (f.deltaX || 0) * d.y;
      for (let k = -20; k <= 20; k++) {
        const t = k * periode;
        const s = [ox + t * d.x, oy + t * d.y, ox + (t + streep) * d.x, oy + (t + streep) * d.y];
        if (s.every((v) => Math.abs(v) < bereik)) uit.push(s);
      }
    }
  }
  return uit;
}

const sleutel = (x, y) => `${Math.round(x * 20) / 20 + 0},${Math.round(y * 20) / 20 + 0}`;

function puntenTelling(segs) {
  const telling = new Map();
  for (const [x1, y1, x2, y2] of segs) {
    for (const k of [sleutel(x1, y1), sleutel(x2, y2)]) telling.set(k, (telling.get(k) || 0) + 1);
  }
  return telling;
}

test('honeycomb: three edges meet in every corner, so the cells are closed', () => {
  const segs = segmenten('honingraat', 60);
  assert.ok(segs.length > 100);
  for (const s of segs) assert.ok(Math.abs(Math.hypot(s[2] - s[0], s[3] - s[1]) - 5) < 1e-6, 'every edge has the side length');
  // Corners well inside the sampled area: each is the end of exactly three edges.
  const telling = puntenTelling(segs);
  let binnen = 0;
  for (const [k, n] of telling) {
    const [x, y] = k.split(',').map(Number);
    if (Math.abs(x) > 40 || Math.abs(y) > 40) continue;
    binnen++;
    assert.equal(n, 3, `corner ${k} has ${n} edges`);
  }
  assert.ok(binnen > 50);
});

test('grass: a stem and two blades start in every tuft', () => {
  const segs = segmenten('gras-pollen', 60);
  const start = new Map();
  for (const [x1, y1] of segs) start.set(sleutel(x1, y1), (start.get(sleutel(x1, y1)) || 0) + 1);
  let binnen = 0;
  for (const [k, n] of start) {
    const [x, y] = k.split(',').map(Number);
    if (Math.abs(x) > 40 || Math.abs(y) > 40) continue;
    binnen++;
    assert.equal(n, 3, `tuft ${k} has ${n} strokes`);
  }
  assert.ok(binnen > 20);
  // The strokes point up on the screen (y down), so the tuft opens upwards.
  for (const [, y1, , y2] of segs) assert.ok(y2 < y1 - 1, 'every stroke rises from its tuft');
});

test('earth: blocks of three lines, alternately horizontal and vertical, that meet', () => {
  const families = getHatchPattern('grond-blokjes').lineFamilies;
  assert.equal(families.length, 6);
  for (const f of families) {
    assert.deepEqual(f.dashPattern.map(Math.abs), [12, 12], 'a line is as long as a block, with a block in between');
    assert.equal(f.deltaY, 12);
    assert.equal(f.deltaX, 12, 'the next row is shifted one block: a checkerboard');
  }
  const segs = segmenten('grond-blokjes', 40);
  const horizontaal = segs.filter((s) => Math.abs(s[1] - s[3]) < 1e-6);
  const verticaal = segs.filter((s) => Math.abs(s[0] - s[2]) < 1e-6);
  assert.ok(horizontaal.length > 30 && verticaal.length > 30);
  assert.equal(horizontaal.length + verticaal.length, segs.length);
  // No vertical line crosses a horizontal one: the blocks lie next to each other.
  for (const h of horizontaal) {
    const [hx1, hx2] = [Math.min(h[0], h[2]), Math.max(h[0], h[2])];
    for (const v of verticaal) {
      const [vy1, vy2] = [Math.min(v[1], v[3]), Math.max(v[1], v[3])];
      const kruist = v[0] > hx1 + 0.01 && v[0] < hx2 - 0.01 && h[1] > vy1 + 0.01 && h[1] < vy2 - 0.01;
      assert.equal(kruist, false, `line at x=${v[0]} crosses line at y=${h[1]}`);
    }
  }
});
