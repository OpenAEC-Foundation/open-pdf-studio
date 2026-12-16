// A dashed dimension is dashed on screen too, as it already was in the saved
// file: the dimension and extension lines follow the line style, the line
// endings stay solid.
import { register } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

register('../../core/app-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../../core/app-test-hooks.mjs');
installeerBrowserStubs();
const { drawDimension } = await import('./measurements.js');
const { applyBorderStyle } = await import('./decorations.js');

function nepCtx() {
  let streep = [];
  const lijnen = [];
  const ctx = new Proxy({}, {
    get: (_d, k) => {
      if (k === 'setLineDash') return (d) => { streep = d; };
      if (k === 'getLineDash') return () => streep;
      if (k === 'stroke') return () => { lijnen.push(streep); };
      if (k === 'measureText') return () => ({ width: 20 });
      return () => {};
    },
    set: () => true,
  });
  return { ctx, lijnen, streep: () => streep };
}

for (const textPosition of [undefined, 'inline']) {
  test(`dashed dimension, text ${textPosition ?? 'above'}: lines dashed, endings solid`, () => {
    const c = nepCtx();
    applyBorderStyle(c.ctx, 'dash-4-4');
    drawDimension(c.ctx, {
      startX: 0, startY: 0, endX: 200, endY: 0, leaderStartX: 0, leaderStartY: 40, leaderEndX: 200, leaderEndY: 40,
      startHead: 'open', endHead: 'open', headSize: 8, color: '#f00', measureText: '1', fontSize: 11, extension: true, textPosition,
    });
    assert.deepEqual(c.lijnen.slice(0, 2), [[4, 4], [4, 4]], 'extension lines and dimension line');
    assert.ok(c.lijnen.length > 2, 'the endings are drawn');
    for (const l of c.lijnen.slice(2)) assert.deepEqual(l, [], 'endings are solid');
    assert.deepEqual(c.streep(), [], 'nothing leaks to what is drawn next');
  });
}

test('the renderer passes the line style of a distance and an angle on', () => {
  const bron = readFileSync(new URL('../rendering.js', import.meta.url), 'utf8');
  for (const soort of ["case 'measureDistance': {", "case 'measureAngle': {"]) {
    const deel = bron.slice(bron.lastIndexOf(soort), bron.lastIndexOf(soort) + 900);
    assert.match(deel, /applyBorderStyle\(ctx, annotation\.borderStyle\)/, soort);
  }
});
