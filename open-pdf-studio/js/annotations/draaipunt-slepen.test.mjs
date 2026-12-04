// The pivot crosshair sits in the middle of a shape, exactly where a shape is
// grabbed to move it. A plain drag there moves the shape; Alt+drag sets an own
// pivot. An own pivot (off centre) is dragged directly, as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sleeptDraaipunt, greepOpVizier } from './draaipunt.js';

const vorm = (extra = {}) => ({ type: 'circle', x: 100, y: 100, width: 60, height: 60, ...extra });

test('a plain drag on the pivot in the middle moves the shape', () => {
  assert.equal(sleeptDraaipunt(vorm(), { altKey: false }), false);
  assert.equal(sleeptDraaipunt(vorm(), {}), false);
  assert.equal(sleeptDraaipunt(vorm({ draaipunt: { u: 0.5, v: 0.5 } }), {}), false);
});

test('Alt+drag on the pivot in the middle sets an own pivot', () => {
  assert.equal(sleeptDraaipunt(vorm(), { altKey: true }), true);
});

test('an own pivot is dragged directly, with or without Alt', () => {
  const eigen = vorm({ draaipunt: { u: 0, v: 0 } });
  assert.equal(sleeptDraaipunt(eigen, {}), true);
  assert.equal(sleeptDraaipunt(eigen, { altKey: true }), true);
});

test('the select tool asks before it starts dragging the pivot', () => {
  const bron = readFileSync(new URL('../tools/tools/select-tool.js', import.meta.url), 'utf8');
  assert.match(bron, /handleType === 'pivot' && e\.detail !== 2\) handleType = greepOpVizier\(selAnn, e\)/);
});

test('a press on the crosshair gives the move grip that belongs under it', () => {
  assert.equal(greepOpVizier(vorm(), {}), 'circle_center');
  assert.equal(greepOpVizier(vorm({ type: 'box' }), {}), 'rect_center');
  assert.equal(greepOpVizier(vorm({ type: 'image' }), {}), 'rect_center');
  assert.equal(greepOpVizier(vorm(), { altKey: true }), 'pivot');
  assert.equal(greepOpVizier(vorm({ type: 'stamp', draaipunt: { u: 1, v: 1 } }), {}), 'pivot');
});
