import test from 'node:test';
import assert from 'node:assert/strict';
import { boogKader, spiegelBoog, isBoog } from './boog-spiegelen.js';

const bijna = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

// Punt op de boog bij een fractie t van begin naar eind (oplopende hoek).
function punt(boog, t) {
  let eind = boog.endAngle;
  while (eind < boog.startAngle) eind += Math.PI * 2;
  const a = boog.startAngle + (eind - boog.startAngle) * t;
  return { x: boog.centerX + boog.radius * Math.cos(a), y: boog.centerY + boog.radius * Math.sin(a) };
}

const boog = { type: 'arc', centerX: 100, centerY: 50, radius: 20, startAngle: 0.2, endAngle: 1.9 };

test('kader van een kwartboog door de onderkant', () => {
  const k = boogKader({ centerX: 0, centerY: 0, radius: 10, startAngle: Math.PI / 4, endAngle: 3 * Math.PI / 4 });
  bijna(k.maxY, 10);
  bijna(k.minY, 10 * Math.sin(Math.PI / 4));
  bijna(k.minX, -10 * Math.cos(Math.PI / 4));
  bijna(k.maxX, 10 * Math.cos(Math.PI / 4));
});

test('verticaal spiegelen klapt elk punt om het midden van het kader', () => {
  const k = boogKader(boog);
  const g = { ...boog, ...spiegelBoog(boog, 'y') };
  for (const t of [0, 0.3, 0.5, 1]) {
    const p = punt(boog, t), q = punt(g, 1 - t);
    bijna(q.x, p.x);
    bijna(q.y, k.minY + k.maxY - p.y);
  }
  const kg = boogKader(g);
  bijna(kg.minY, k.minY); bijna(kg.maxY, k.maxY); bijna(kg.minX, k.minX); bijna(kg.maxX, k.maxX);
});

test('horizontaal spiegelen klapt elk punt om het midden van het kader', () => {
  const k = boogKader(boog);
  const g = { ...boog, ...spiegelBoog(boog, 'x') };
  for (const t of [0, 0.3, 0.5, 1]) {
    const p = punt(boog, t), q = punt(g, 1 - t);
    bijna(q.y, p.y);
    bijna(q.x, k.minX + k.maxX - p.x);
  }
});

test('twee keer spiegelen geeft dezelfde boog terug', () => {
  for (const as of ['x', 'y']) {
    const een = { ...boog, ...spiegelBoog(boog, as) };
    const twee = { ...een, ...spiegelBoog(een, as) };
    for (const t of [0, 0.5, 1]) {
      const p = punt(boog, t), q = punt(twee, t);
      bijna(q.x, p.x); bijna(q.y, p.y);
    }
  }
});

test('een boog over de nulhoek heen (eind kleiner dan begin)', () => {
  const b = { type: 'arc', centerX: 0, centerY: 0, radius: 5, startAngle: 5.5, endAngle: 0.6 };
  const k = boogKader(b);
  bijna(k.maxX, 5);
  const g = { ...b, ...spiegelBoog(b, 'y') };
  const p = punt(b, 0.25), q = punt(g, 0.75);
  bijna(q.x, p.x); bijna(q.y, k.minY + k.maxY - p.y);
});

test('isBoog herkent alleen een boog met hoeken', () => {
  assert.equal(isBoog(boog), true);
  assert.equal(isBoog({ type: 'arc' }), false);
  assert.equal(isBoog({ type: 'line', startAngle: 0, endAngle: 1, radius: 2 }), false);
});
