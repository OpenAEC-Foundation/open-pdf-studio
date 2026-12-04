// A spline becomes a curved polyline with exactly the same shape (#1321).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { splineAlsKrommen, splineAlsPolylijn } from './spline-krommen.js';

register('../core/app-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../core/app-test-hooks.mjs');
installeerBrowserStubs();
const { catmullRomSpline } = await import('../tools/tools/spline-tool.js');

function bezier(a, c1, c2, b, t) {
  const u = 1 - t;
  return {
    x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x,
    y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y,
  };
}

test('the curved polyline runs exactly along the spline the tool drew', () => {
  const punten = [{ x: 10, y: 50 }, { x: 80, y: 10 }, { x: 150, y: 90 }, { x: 230, y: 30 }, { x: 300, y: 70 }];
  const { points, curves } = splineAlsKrommen(punten);
  assert.deepEqual(points, punten);
  assert.equal(curves.length, punten.length - 1);
  const stappen = 16;
  const monsters = catmullRomSpline(punten, stappen);
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const c1 = { x: a.x + curves[i].c1x, y: a.y + curves[i].c1y };
    const c2 = { x: b.x + curves[i].c2x, y: b.y + curves[i].c2y };
    for (let j = 0; j < stappen; j++) {
      const p = bezier(a, c1, c2, b, j / stappen);
      const m = monsters[i * stappen + j];
      assert.ok(Math.hypot(p.x - m.x, p.y - m.y) < 1e-9, `segment ${i}, t=${j / stappen}: ${JSON.stringify([p, m])}`);
    }
  }
});

test('two points give a straight line, bad input nothing', () => {
  assert.deepEqual(splineAlsKrommen([{ x: 0, y: 0 }, { x: 5, y: 5 }]), { points: [{ x: 0, y: 0 }, { x: 5, y: 5 }] });
  assert.equal(splineAlsKrommen([{ x: 0, y: 0 }]), null);
  assert.equal(splineAlsKrommen(null), null);
  assert.equal(splineAlsKrommen([{ x: 0, y: 0 }, { x: NaN, y: 1 }]), null);
});

test('a spline annotation becomes a polyline that keeps its style', () => {
  const p = splineAlsPolylijn({ id: 's', type: 'spline', page: 2, strokeColor: '#ff0000', lineWidth: 2,
    controlPoints: [{ x: 0, y: 0 }, { x: 10, y: 20 }, { x: 30, y: 5 }] });
  assert.equal(p.type, 'polyline');
  assert.equal(p.controlPoints, undefined);
  assert.equal(p.points.length, 3);
  assert.equal(p.curves.length, 2);
  assert.equal(p.strokeColor, '#ff0000');
  assert.equal(p.page, 2);
  assert.deepEqual([p.x, p.y, p.width, p.height], [0, 0, 30, 20]);
});

test('the spline tool and the loader make curved polylines', () => {
  const tool = readFileSync(new URL('../tools/tools/spline-tool.js', import.meta.url), 'utf8');
  assert.match(tool, /splineAlsPolylijn\(/);
  const lader = readFileSync(new URL('../pdf/loader/annotation-converter.js', import.meta.url), 'utf8');
  assert.match(lader, /splineAlsPolylijn\(/);
});
