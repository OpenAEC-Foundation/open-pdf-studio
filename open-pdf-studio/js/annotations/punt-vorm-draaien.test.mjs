// Polylijn en vrije hand draaien via hun punten (#1445).
//   node --test js/annotations/punt-vorm-draaien.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { isPuntVorm, puntVormVak, rotatePuntVorm } from './punt-vorm-draaien.js';

const dicht = (a, b, wat) => assert.ok(Math.abs(a - b) < 1e-9, `${wat}: ${a} != ${b}`);

function polylijn() {
  return {
    id: 'p1', type: 'polyline', page: 1,
    points: [{ x: 10, y: 20 }, { x: 50, y: 20 }, { x: 50, y: 60 }],
    curves: [{ c1x: 10, c1y: 0, c2x: -10, c2y: 0 }, null],
    startHead: 'arrow', endHead: 'arrow',
    x: 10, y: 20, width: 40, height: 40,
  };
}

function tekening() {
  return {
    id: 'd1', type: 'draw', page: 1,
    path: [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 10 }, { x: 100, y: 50 }, { x: 80, y: 90 }],
    strokeStarts: [2],
    pressures: [0.1, 0.5, 0.9, 0.3, 0.7],
    lineWidth: 4,
  };
}

test('only a polyline with 2+ points and a drawing with a path are point shapes', () => {
  assert.equal(isPuntVorm(polylijn()), true);
  assert.equal(isPuntVorm(tekening()), true);
  assert.equal(isPuntVorm({ type: 'polyline', points: [{ x: 1, y: 1 }] }), false);
  assert.equal(isPuntVorm({ type: 'box', x: 0, y: 0, width: 5, height: 5 }), false);
  assert.equal(isPuntVorm(null), false);
});

test('a polyline turns 90 degrees about the centre of its point box, curves included', () => {
  const p = polylijn();
  const vak = puntVormVak(p);
  assert.deepEqual([vak.cx, vak.cy], [30, 40]);
  assert.equal(rotatePuntVorm(p, 90), true);
  // (10,20) -> centre + rotate(-20,-20) = (30+20, 40-20)
  dicht(p.points[0].x, 50, 'x0'); dicht(p.points[0].y, 20, 'y0');
  dicht(p.points[1].x, 50, 'x1'); dicht(p.points[1].y, 60, 'y1');
  dicht(p.points[2].x, 10, 'x2'); dicht(p.points[2].y, 60, 'y2');
  // the control points turned with the nodes: (10,0) -> (0,10), (-10,0) -> (0,-10)
  dicht(p.curves[0].c1x, 0, 'c1x'); dicht(p.curves[0].c1y, 10, 'c1y');
  dicht(p.curves[0].c2x, 0, 'c2x'); dicht(p.curves[0].c2y, -10, 'c2y');
  assert.equal(p.curves[1], null);
  // arrow heads stay; no stored rotation appears; the stored box follows the points
  assert.equal(p.startHead, 'arrow');
  assert.equal(p.endHead, 'arrow');
  assert.equal('rotation' in p, false);
  dicht(p.x, 10, 'box x'); dicht(p.y, 20, 'box y'); dicht(p.width, 40, 'box w'); dicht(p.height, 40, 'box h');
});

test('a polyline turns 30 degrees: every point keeps its distance to the centre', () => {
  const p = polylijn();
  rotatePuntVorm(p, 30);
  const rad = 30 * Math.PI / 180;
  // (10,20) relative to (30,40) is (-20,-20)
  dicht(p.points[0].x, 30 + (-20 * Math.cos(rad) + 20 * Math.sin(rad)), 'x0');
  dicht(p.points[0].y, 40 + (-20 * Math.sin(rad) - 20 * Math.cos(rad)), 'y0');
  dicht(p.curves[0].c1x, 10 * Math.cos(rad), 'c1x');
  dicht(p.curves[0].c1y, 10 * Math.sin(rad), 'c1y');
});

test('a drawing with several strokes and pressure data turns, data untouched', () => {
  const d = tekening();
  const druk = d.pressures.slice();
  const vak = puntVormVak(d);
  assert.equal(rotatePuntVorm(d, 90), true);
  assert.equal(d.path.length, 5);
  assert.deepEqual(d.strokeStarts, [2]);
  assert.deepEqual(d.pressures, druk);
  assert.equal('rotation' in d, false);
  // the point (0,0): rotate (-50,-45) by 90 -> (45,-50)
  dicht(d.path[0].x, vak.cx + 45, 'x0'); dicht(d.path[0].y, vak.cy - 50, 'y0');
  // not a 'x/y/width/height' box on this type: none is invented
  assert.equal('width' in d, false);
});

test('rotating by a and then by -a gives the original points back (quarter turns keep the box centre)', () => {
  // A turn of 90/180 degrees maps the box onto a box with the same centre, so
  // the pair is exact. For other angles the box of the turned points has a new
  // centre, so -a turns about that new centre (the same as a rotated polygon).
  for (const maak of [polylijn, tekening]) {
    for (const hoek of [90, 180, -90]) {
      const a = maak();
      const voor = JSON.parse(JSON.stringify(a));
      const sleutel = a.points ? 'points' : 'path';
      rotatePuntVorm(a, hoek);
      rotatePuntVorm(a, -hoek);
      for (let i = 0; i < a[sleutel].length; i++) {
        dicht(a[sleutel][i].x, voor[sleutel][i].x, `x ${maak.name} ${hoek}`);
        dicht(a[sleutel][i].y, voor[sleutel][i].y, `y ${maak.name} ${hoek}`);
      }
      if (a.curves) {
        dicht(a.curves[0].c1x, voor.curves[0].c1x, 'c1x');
        dicht(a.curves[0].c1y, voor.curves[0].c1y, 'c1y');
      }
    }
  }
});

test('rotating by a about the box centre keeps the distance of every point to that centre', () => {
  for (const maak of [polylijn, tekening]) {
    const a = maak();
    const sleutel = a.points ? 'points' : 'path';
    const voor = JSON.parse(JSON.stringify(a));
    const vak = puntVormVak(voor);
    rotatePuntVorm(a, 37);
    for (let i = 0; i < a[sleutel].length; i++) {
      dicht(
        Math.hypot(a[sleutel][i].x - vak.cx, a[sleutel][i].y - vak.cy),
        Math.hypot(voor[sleutel][i].x - vak.cx, voor[sleutel][i].y - vak.cy),
        'distance',
      );
    }
  }
});

test('a locked shape does not change', () => {
  for (const maak of [polylijn, tekening]) {
    const a = maak();
    a.locked = true;
    const voor = JSON.stringify(a);
    assert.equal(rotatePuntVorm(a, 30), false);
    assert.equal(JSON.stringify(a), voor);
  }
});

test('other types are left alone', () => {
  const b = { type: 'box', x: 0, y: 0, width: 10, height: 10 };
  assert.equal(rotatePuntVorm(b, 30), false);
  assert.deepEqual(b, { type: 'box', x: 0, y: 0, width: 10, height: 10 });
});
