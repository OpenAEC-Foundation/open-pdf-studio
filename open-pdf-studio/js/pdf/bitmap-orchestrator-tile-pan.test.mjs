import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

register('../core/app-test-hooks.mjs', import.meta.url, {
  data: { extraStubs: [
    '/js/core/state.ts', '/js/pdf/pdf-viewport.js', '/js/pdf/page-bitmap-cache.js',
    '/js/pdf/progressive-render.js', '/js/pdf/render-queue.js', '/js/pdf/render-sharpen-pref.js',
  ] },
});
globalThis.window = { devicePixelRatio: 1 };
globalThis.ImageData = class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
globalThis.createImageBitmap = async (image) => ({ width: image.width, height: image.height, close() {} });

const { viewport } = await import('./pdf-viewport.js');
const { ensureTileForCurrentView } = await import('./bitmap-orchestrator.js');
const { tileCoversViewport } = await import('./tile-coverage.js');
const { tileCacheClearAll, tileCacheGet, tileCacheSet } = await import('./tile-cache.js');

// A large sheet (1609 x 841 mm) zoomed in so far that the visible part is much
// smaller than a quarter of the page.
const PAGE = { pageW: 4560.84, pageH: 2383.92 };
const ZOOM = 6;
const canvas = { width: 990, height: 1132 };

function tileBytes() {
  const bytes = new Uint8Array(8 + 4);
  new DataView(bytes.buffer).setUint32(0, 1, true);
  new DataView(bytes.buffer).setUint32(4, 1, true);
  return bytes;
}

test('panning within one cache cell renders a tile for the new view', async () => {
  tileCacheClearAll();
  const rendered = [];
  globalThis.__nep = {
    computeZoomBucket: (scale) => 2 ** Math.ceil(Math.log2(scale)),
    invokeTileRegion: (args) => { rendered.push(args); return tileBytes(); },
    sharpenPageRgba: (rgba) => rgba,
    isRenderCancelled: () => false,
  };
  Object.assign(viewport, {
    active: true, pageType: 'raster', filePath: 'sheet.pdf', pageNum: 3, rotation: 0, viewRotation: 0,
    ...PAGE, zoom: ZOOM, offsetX: -2200 * ZOOM, offsetY: -660 * ZOOM,
    currentBitmap: null, currentTile: null, currentTileMeta: null, dirty: false,
  });

  await ensureTileForCurrentView(canvas);
  assert.equal(rendered.length, 1);
  assert.ok(tileCoversViewport(viewport.currentTileMeta, viewport, canvas.width, canvas.height, 1));

  // Scroll down by more than the tile's buffer, but stay inside the same
  // quarter-page cell of the cache key.
  viewport.offsetY = -940 * ZOOM;
  await ensureTileForCurrentView(canvas);

  assert.equal(rendered.length, 2, 'a tile for the new position is rendered');
  assert.ok(
    tileCoversViewport(viewport.currentTileMeta, viewport, canvas.width, canvas.height, 1),
    'the tile on screen covers the visible part of the page',
  );
});

test('panning while a tile is still being rendered gets a fresh tile once it lands', async () => {
  tileCacheClearAll();
  const rendered = [];
  let release;
  const started = Promise.withResolvers();
  globalThis.__nep = {
    computeZoomBucket: (scale) => 2 ** Math.ceil(Math.log2(scale)),
    invokeTileRegion: (args) => {
      rendered.push(args);
      // The first render is slow; later ones answer at once.
      if (rendered.length > 1) return tileBytes();
      started.resolve();
      return new Promise((r) => { release = () => r(tileBytes()); });
    },
    sharpenPageRgba: (rgba) => rgba,
    isRenderCancelled: () => false,
  };
  Object.assign(viewport, {
    active: true, pageType: 'raster', filePath: 'sheet.pdf', pageNum: 3, rotation: 0, viewRotation: 0,
    ...PAGE, zoom: ZOOM, offsetX: -2200 * ZOOM, offsetY: -660 * ZOOM,
    currentBitmap: null, currentTile: null, currentTileMeta: null, dirty: false,
  });

  const first = ensureTileForCurrentView(canvas);
  await started.promise;
  // The user pans on, inside the same cache cell: the new request is dropped
  // because one for that cell is still running.
  viewport.offsetY = -1000 * ZOOM;
  await ensureTileForCurrentView(canvas);
  assert.equal(rendered.length, 1);

  release();
  await first;
  const deadline = performance.now() + 3000;
  while (!tileCoversViewport(viewport.currentTileMeta, viewport, canvas.width, canvas.height, 1) && performance.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 5));
  }

  assert.equal(rendered.length, 2, 'a second tile is rendered for where the view is now');
  assert.ok(
    tileCoversViewport(viewport.currentTileMeta, viewport, canvas.width, canvas.height, 1),
    'the tile on screen covers the visible part of the page',
  );
});

test('a tile that barely covers the view is replaced by a centred one in the background', async () => {
  tileCacheClearAll();
  const rendered = [];
  globalThis.__nep = {
    computeZoomBucket: (scale) => 2 ** Math.ceil(Math.log2(scale)),
    invokeTileRegion: (args) => { rendered.push(args); return tileBytes(); },
    sharpenPageRgba: (rgba) => rgba,
    isRenderCancelled: () => false,
  };
  Object.assign(viewport, {
    active: true, pageType: 'raster', filePath: 'sheet.pdf', pageNum: 3, rotation: 0, viewRotation: 0,
    ...PAGE, zoom: ZOOM, offsetX: -2200 * ZOOM, offsetY: -660 * ZOOM,
    currentBitmap: null, currentTile: null, currentTileMeta: null, dirty: false,
  });
  await ensureTileForCurrentView(canvas);
  assert.equal(rendered.length, 1);

  // Pan until the view sits right against the tile's edge: still covered, but
  // the next step would show the stretched page underneath.
  const meta = viewport.currentTileMeta;
  const zichtbaarH = canvas.height / ZOOM;
  viewport.offsetY = -(meta.regionYpt + meta.regionHpt - zichtbaarH - 2) * ZOOM;
  assert.ok(tileCoversViewport(meta, viewport, canvas.width, canvas.height, 1), 'still covered');
  await ensureTileForCurrentView(canvas);

  assert.equal(rendered.length, 2, 'a centred tile is prepared before the edge shows');
});

for (const [name, secondY, secondZoom] of [
  ['a distant part of the same cell', 940, 6],
  ['an overlapping tile with little margin', 700, 6],
  ['another zoom in the same bucket', 660, 7],
]) {
  test(`returning from ${name} reuses both exact tiles`, async () => {
    tileCacheClearAll();
    let renders = 0;
    globalThis.__nep = {
      computeZoomBucket: (scale) => 2 ** Math.ceil(Math.log2(scale)),
      invokeTileRegion: () => { renders++; return tileBytes(); },
      sharpenPageRgba: (rgba) => rgba,
      isRenderCancelled: () => false,
    };
    Object.assign(viewport, {
      active: true, pageType: 'raster', filePath: 'sheet.pdf', pageNum: 3, rotation: 0, viewRotation: 0,
      ...PAGE, currentBitmap: null, currentTile: null, currentTileMeta: null,
    });
    const firstPair = [];
    for (let i = 0; i < 6; i++) {
      const zoom = i % 2 ? secondZoom : ZOOM;
      const y = i % 2 ? secondY : 660;
      Object.assign(viewport, { zoom, offsetX: -2200 * zoom, offsetY: -y * zoom });
      await ensureTileForCurrentView(canvas);
      assert.ok(tileCoversViewport(viewport.currentTileMeta, viewport, canvas.width, canvas.height, 1));
      assert.equal(viewport.currentTileMeta.renderScale, zoom);
      if (i < 2) firstPair.push(viewport.currentTile);
      else assert.equal(viewport.currentTile, firstPair[i % 2]);
    }
    assert.equal(renders, 2);
  });
}

test('concurrent large tiles evict the least recently used bitmap at the byte limit', async () => {
  tileCacheClearAll();
  const closed = [];
  const original = globalThis.createImageBitmap;
  globalThis.createImageBitmap = async ({ id }) => ({ close: () => closed.push(id) });
  const put = id => tileCacheSet('sheet.pdf', 3, 8, 0, id, { id, width: 4096, height: 4096 }, { thinLines: false });
  const get = id => tileCacheGet('sheet.pdf', 3, 8, 0, id, false);
  try {
    await Promise.all([put('a'), put('b'), put('c')]);
    assert.deepEqual(closed, ['a']);
    assert.equal(get('a'), null);
    assert.ok(get('b'));
    await put('d');
    assert.deepEqual(closed, ['a', 'c']);
    assert.ok(get('b'));
    assert.ok(get('d'));
  } finally {
    tileCacheClearAll();
    globalThis.createImageBitmap = original;
  }
});

for (const [label, width, height, dpr, zoom, x, y] of [
  ['4K at 150%', 3840, 2160, 1.5, 4, 1500, 800],
  ['wide screen', 5120, 2160, 2, 3.25, 1500, 800],
  ['near the worker limit', 4096, 4095, 1, 6, 1500, 800],
  ['top left', 1920, 1080, 1, 6, 0, 0],
  ['bottom right', 1920, 1080, 1, 6, PAGE.pageW - 320, PAGE.pageH - 180],
]) {
  test(`new tile (${label}) keeps the whole visible area sharp without padding past the page or worker budget`, async () => {
    tileCacheClearAll();
    const calls = [];
    globalThis.__nep = {
      computeZoomBucket: (scale) => 2 ** Math.ceil(Math.log2(scale)),
      invokeTileRegion: args => { calls.push(args); return tileBytes(); },
      sharpenPageRgba: rgba => rgba,
      isRenderCancelled: () => false,
    };
    Object.assign(viewport, {
      active: true, pageType: 'raster', filePath: 'sheet.pdf', pageNum: 3, rotation: 0, viewRotation: 0,
      ...PAGE, zoom, offsetX: -x * zoom, offsetY: -y * zoom, currentTile: null, currentTileMeta: null,
    });
    window.devicePixelRatio = dpr;
    try {
      await ensureTileForCurrentView({ width, height });
      await ensureTileForCurrentView({ width, height });
      assert.equal(calls.length, 1, 'a stationary view must not keep refreshing');
      const tile = calls[0];
      assert.equal(tile.scale, zoom * dpr);
      assert.ok(tileCoversViewport(viewport.currentTileMeta, viewport, width / dpr, height / dpr, dpr));
      const pixels = pt => Math.ceil(Math.fround(Math.fround(pt) * Math.fround(tile.scale)));
      const bytes = 4 * pixels(tile.regionWPt) * pixels(tile.regionHPt);
      assert.ok(bytes <= 64 * 1024 * 1024 - 32, `${bytes} exceeds the worker payload`);
      assert.ok(tile.regionXPt + tile.regionWPt <= PAGE.pageW + 1e-6);
      assert.ok(tile.regionYPt + tile.regionHPt <= PAGE.pageH + 1e-6);
      if (x === 0) {
        assert.equal(tile.regionWPt, 400);
        assert.equal(tile.regionHPt, 225);
      }
    } finally {
      window.devicePixelRatio = 1;
    }
  });
}

test('an oversized visible area retains its full bounds for the native fallback', async () => {
  const { fitsTileWorker, planVisibleTile } = await import('./tile-render-policy.js');
  const vis = { x: 100, y: 200, w: 1024, h: 1024 };
  const page = { w: 3000, h: 2000 };
  // 4096² RGBA pixels would fit without the shared memory header.
  const plan = planVisibleTile(vis, page, 4);
  assert.deepEqual(plan.region, vis);
  assert.equal(plan.margin, 0);
  assert.equal(fitsTileWorker(plan.region, 4), false);
  assert.equal(fitsTileWorker({ w: 1024, h: 1023.75 }, 4), true);
});
