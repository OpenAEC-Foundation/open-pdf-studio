import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leiderAangepast, zetCalloutLeider } from './callout-draaien.js';

const basis = { x: 300, y: 200, width: 150, height: 60, arrowX: 100, arrowY: 230 };

test('an automatic leader is not taken for a placed one (#1601)', () => {
  let zaad = 3;
  const toeval = (n) => (zaad = (zaad * 16807) % 2147483647) % n;
  for (let i = 0; i < 5000; i++) {
    const a = {
      x: toeval(300), y: toeval(300), width: 40 + toeval(200), height: 20 + toeval(100),
      rotation: i % 3 ? 0 : toeval(360), arrowX: toeval(600), arrowY: toeval(600),
      leaderSide: ['auto', 'left', 'right', 'top', 'bottom'][toeval(5)], _leaderVertical: i % 2 === 0,
    };
    zetCalloutLeider(a);
    assert.equal(leiderAangepast(a), null, JSON.stringify(a));
  }
});

test('the leader as the creating tool makes it is automatic, also with the tip above the box', () => {
  assert.equal(leiderAangepast({ ...basis, arrowX: 320, arrowY: 50, armOriginX: 300, armOriginY: 230, kneeX: 292, kneeY: 230 }), null);
});

test('a dragged knee is seen, on every side', () => {
  const a = zetCalloutLeider({ ...basis });
  assert.deepEqual(leiderAangepast({ ...a, kneeX: a.kneeX - 90 }), { vertical: false });
  const b = zetCalloutLeider({ ...basis, arrowX: 380, arrowY: 50 });
  assert.deepEqual(leiderAangepast({ ...b, kneeY: b.kneeY - 40 }), { vertical: true });
});

test('no knee, and a leader of two points from another program, follow the tip', () => {
  assert.equal(leiderAangepast({ ...basis }), null);
  assert.equal(leiderAangepast({ ...basis, armOriginX: 300, armOriginY: 230, kneeX: 100, kneeY: 230 }), null);
});
