import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FIRST_VIEW_PREVIEW_AXIS_PX,
  firstViewPreviewScale,
  paintPreviewUnderTiles,
  previewSourceRect,
  skipsColdOpenPreRender,
} from './first-view-preview.js';

test('the cold-open pre-render is skipped for a page with a lot of content', () => {
  assert.equal(skipsColdOpenPreRender(273_220), true); // the CAD sheet: 19 s at 1.0
  assert.equal(skipsColdOpenPreRender(250_001), true);
  assert.equal(skipsColdOpenPreRender(250_000), false);
  assert.equal(skipsColdOpenPreRender(40_000), false); // an ordinary page keeps it
  assert.equal(skipsColdOpenPreRender(0), false); // unknown size keeps it
  assert.equal(skipsColdOpenPreRender(undefined), false);
});

test('the preview goes under the tiles that have not landed, never over a landed one', () => {
  const drawn = [];
  const ctx = { drawImage: (_img, sx, sy, sw, sh, dx, dy, dw, dh) => drawn.push({ sx, sy, sw, sh, dx, dy, dw, dh }) };
  const tiles = [
    { px: 0, py: 0, pw: 1000, ph: 800 },
    { px: 1000, py: 0, pw: 1000, ph: 800 },
    { px: 0, py: 800, pw: 1000, ph: 800 },
    { px: 1000, py: 800, pw: 1000, ph: 800 },
  ];
  const landed = new Set([tiles[1]]);
  const n = paintPreviewUnderTiles(ctx, { width: 500, height: 400 }, tiles, landed, 2000, 1600);
  assert.equal(n, 3);
  assert.deepEqual(drawn.map((d) => [d.dx, d.dy]), [[0, 0], [0, 800], [1000, 800]]);
  assert.deepEqual(drawn[2], { sx: 250, sy: 200, sw: 250, sh: 200, dx: 1000, dy: 800, dw: 1000, dh: 800 });
});

test('with every tile landed nothing is painted', () => {
  const tiles = [{ px: 0, py: 0, pw: 10, ph: 10 }];
  const ctx = { drawImage: () => assert.fail('painted over a landed tile') };
  assert.equal(paintPreviewUnderTiles(ctx, { width: 5, height: 5 }, tiles, new Set(tiles), 10, 10), 0);
});

test('a large sheet at fit zoom gets a preview with a 768 px long side', () => {
  // 42 x 30 in sheet (3024 x 2160 pt) at fit zoom on a 1.25x screen.
  const s = firstViewPreviewScale(3024, 2160, 0.828);
  assert.equal(s, 0.254);
  assert.ok(Math.abs(3024 * s - FIRST_VIEW_PREVIEW_AXIS_PX) < 2);
});

test('the long side decides, also for a portrait page', () => {
  assert.equal(firstViewPreviewScale(2160, 3024, 0.828), 0.254);
});

test('no preview for a real render of about twice the preview per axis', () => {
  // 1536 x 1400 px (2.15 MP).
  assert.equal(firstViewPreviewScale(768, 700, 2), null);
});

test('ordinary pages never flash a blurry frame', () => {
  // A4 and Legal above 100%, or at 100% on a scaled screen: bucket 2.
  assert.equal(firstViewPreviewScale(595.28, 841.89, 2), null);
  assert.equal(firstViewPreviewScale(612, 1008, 2), null);
  // Letter at 2x: 1224 x 1584 px = 1.9 MP.
  assert.equal(firstViewPreviewScale(612, 792, 2), null);
  // Letter at 1x.
  assert.equal(firstViewPreviewScale(612, 792, 1), null);
  // The 42 x 30 in sheet at fit zoom on a 1x screen: 2000 x 1430 px = 2.9 MP.
  assert.equal(firstViewPreviewScale(3024, 2160, 0.6626), 0.254);
});

test('bad input never asks for a preview', () => {
  for (const [w, h, s] of [[0, 0, 1], [NaN, 10, 1], [100, 100, 0], [100, 100, -1], [100, 100, NaN], [Infinity, 1, 1]]) {
    assert.equal(firstViewPreviewScale(w, h, s), null, `${w} ${h} ${s}`);
  }
});

test('the source rectangle of a tile scales with the preview size', () => {
  const r = previewSourceRect({ px: 600, py: 400, pw: 600, ph: 400 }, 2400, 1600, 768, 512);
  assert.deepEqual(r, { sx: 192, sy: 128, sw: 192, sh: 128 });
});

test('a full-size tile maps to the whole preview', () => {
  assert.deepEqual(previewSourceRect({ px: 0, py: 0, pw: 2504, ph: 1789 }, 2504, 1789, 768, 549),
    { sx: 0, sy: 0, sw: 768, sh: 549 });
});
