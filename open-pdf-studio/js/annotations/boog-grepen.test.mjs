// Vormgrepen van boog en spline (#1622).
//   node --test js/annotations/boog-grepen.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { boogDoorDriePunten, boogPunten, versleepKromPunt } from './boog-grepen.js';

const boog = { type: 'arc', centerX: 100, centerY: 100, radius: 50, startAngle: Math.PI, endAngle: 0 };
const bijna = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test('de drie punten staan op de boog: begin, top en eind', () => {
  const [a, m, b] = boogPunten(boog);
  bijna(a.x, 50); bijna(a.y, 100);
  bijna(m.x, 100); bijna(m.y, 50);
  bijna(b.x, 150); bijna(b.y, 100);
  const terug = boogDoorDriePunten(a, m, b);
  bijna(terug.centerX, 100); bijna(terug.centerY, 100); bijna(terug.radius, 50);
});

test('het middelpunt van de boog slepen verandert de vorm, de uiteinden blijven', () => {
  const nieuw = { ...boog, ...versleepKromPunt(boog, 1, 0, 30) };
  const [a, m, b] = boogPunten(nieuw);
  bijna(a.x, 50); bijna(b.x, 150); bijna(m.y, 80);
  assert.ok(nieuw.radius > 50, 'een vlakkere boog heeft een grotere straal');
});

test('over de koorde heen slepen klapt de boog om', () => {
  const [, m] = boogPunten({ ...boog, ...versleepKromPunt(boog, 1, 0, 90) });
  bijna(m.y, 140);
});

test('drie punten op één lijn geven geen boog', () => {
  assert.equal(versleepKromPunt(boog, 1, 0, 50), null);
});

test('een stuurpunt van een spline verschuift alleen dat punt', () => {
  const s = { type: 'spline', controlPoints: [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 }] };
  assert.deepEqual(versleepKromPunt(s, 1, 2, 3).controlPoints, [{ x: 0, y: 0 }, { x: 12, y: 13 }, { x: 20, y: 0 }]);
  assert.deepEqual(s.controlPoints[1], { x: 10, y: 10 }, 'het origineel blijft');
});
