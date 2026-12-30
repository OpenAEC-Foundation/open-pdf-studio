// Scrollen en zoomen tijdens een sleep (#1594).
import test from 'node:test';
import assert from 'node:assert/strict';
import { herhaalEvent, gebaarBezig, volgtAanwijzer, installeerSleepVolgen, randStap, begrensStap } from './sleep-volgen.js';

test('herhaalEvent neemt de velden over die op het prototype staan', () => {
  class Nep { get clientX() { return 12; } get clientY() { return 34; } get shiftKey() { return false; } get target() { return 'doel'; } }
  const e = herhaalEvent(new Nep(), { shiftKey: true });
  assert.equal(e.clientX, 12);
  assert.equal(e.target, 'doel');
  assert.equal(e.shiftKey, true);
  assert.doesNotThrow(() => { e.preventDefault(); e.stopPropagation(); });
});

test('volgen tijdens elke sleep en tijdens tekenen klik voor klik', () => {
  assert.equal(volgtAanwijzer({}), false);
  for (const v of ['isDragging', 'isResizing', 'isDrawing', 'isRubberBanding']) assert.ok(gebaarBezig({ [v]: true }), v);
  assert.equal(gebaarBezig({ isDrawingPolyline: true }), false);
  assert.ok(volgtAanwijzer({ isDrawingPolyline: true }));
  assert.ok(volgtAanwijzer({ measurePoints: [{ x: 0, y: 0 }] }));
  assert.equal(volgtAanwijzer({ measurePoints: [] }), false);
});

test('alleen een verschoven of gezoomde weergave herhaalt de beweging, en niet eindeloos', () => {
  let meld;
  const stand = { zoom: 1, offsetX: 0, offsetY: 0 };
  const herhaald = [];
  const container = new EventTarget();
  installeerSleepVolgen({
    volgViewport: (fn) => { meld = fn; },
    stand: () => stand,
    container,
    // Het herhalen tekent opnieuw en komt zo weer bij de volger uit.
    herhaal: (direct) => { herhaald.push(direct); if (direct) meld(); },
  });
  meld();
  assert.deepEqual(herhaald, []);
  stand.offsetY = -40; meld(); meld();
  assert.deepEqual(herhaald, [true]);
  stand.zoom = 2; meld();
  assert.deepEqual(herhaald, [true, true]);
  container.dispatchEvent(new Event('scroll'));
  assert.deepEqual(herhaald, [true, true, false]);
});

test('knipsel schuift alleen binnen de randstrook en stopt op de bladrand', () => {
  assert.deepEqual([9, 10, 26, 42, 100, 194, 210, 211].map(x => randStap(x, 10, 210)),
    [0, -16, -8, 0, 0, 8, 16, 0]);
  assert.equal(begrensStap(-16, -4, 800, 600), -4);
  assert.equal(begrensStap(16, -198, 800, 600), 2);
  assert.equal(begrensStap(16, -202, 800, 600), 0);
  assert.equal(begrensStap(-16, 5, 800, 600), 0);
  assert.equal(begrensStap(-16, -20, 500, 600), 0);
});
