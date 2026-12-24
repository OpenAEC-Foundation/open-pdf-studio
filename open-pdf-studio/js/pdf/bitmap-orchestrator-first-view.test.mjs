import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

register('../core/app-test-hooks.mjs', import.meta.url, {
  data: { extraStubs: [
    '/js/core/state.ts', '/js/pdf/pdf-viewport.js', '/js/pdf/page-bitmap-cache.js',
    '/js/pdf/progressive-render.js', '/js/pdf/render-queue.js', '/js/pdf/render-sharpen-pref.js',
  ] },
});
globalThis.window = { devicePixelRatio: 1.25 };
const { viewport } = await import('./pdf-viewport.js');
const { state } = await import('../core/state.js');
const { ensureBitmapForCurrentView } = await import('./bitmap-orchestrator.js');

const powerOfTwoBucket = (scale) => 2 ** Math.ceil(Math.log2(scale));
const tick = () => new Promise((r) => setTimeout(r, 0));
// The preview rule is imported on demand, which takes longer than one tick.
const until = async (done) => { for (let i = 0; i < 400 && !done(); i++) await new Promise((r) => setTimeout(r, 5)); };

// A 42 x 30 in sheet at fit zoom on a 1.25x screen, nothing cached yet.
const SHEET = { pageW: 3024, pageH: 2160, zoom: 0.6626 };

function setup({ fallback = null } = {}) {
  const calls = [];
  let releaseSharp;
  const sharp = new Promise((r) => { releaseSharp = r; });
  globalThis.__nep = {
    isHeavyPage: () => false,
    isExtremePage: () => false,
    computeZoomBucket: powerOfTwoBucket,
    getBestAvailableBitmap: () => fallback,
    ensurePreviewBitmap: (_p, _n, _r, scale) => { calls.push(`preview@${scale}`); return Promise.resolve({ bitmap: `preview@${scale}` }); },
    ensureBitmap: (_p, _n, _r, scale) => { calls.push(`whole@${scale}`); return sharp.then(() => ({ bitmap: `whole@${scale}` })); },
    ensureExactBitmap: (_p, _n, _r, scale) => { calls.push(`exact@${scale}`); return { bitmap: `exact@${scale}` }; },
  };
  state.preferences = { progressiveRender: false };
  Object.assign(viewport, { active: true, pageType: 'raster', filePath: 'sheet.pdf', pageNum: 1, rotation: 0, currentBitmap: null, ...SHEET });
  return { calls, releaseSharp };
}

test('first view of a slow sheet: the preview is asked first and shown until the sharp render lands', async () => {
  const { calls, releaseSharp } = setup();
  const run = ensureBitmapForCurrentView();
  await until(() => calls.some((c) => c.startsWith('whole')));
  await tick();
  assert.equal(calls[0], 'preview@0.254', `calls: ${calls}`);
  assert.equal(viewport.currentBitmap, 'preview@0.254', 'the preview is on screen while the sharp render runs');
  releaseSharp();
  await run;
  assert.match(String(viewport.currentBitmap), /^(whole|exact)@/, 'the sharp render replaces the preview');
});

test('a cached bitmap of the page means no preview', async () => {
  const { calls, releaseSharp } = setup({ fallback: { bitmap: 'cached' } });
  releaseSharp();
  await ensureBitmapForCurrentView();
  assert.ok(!calls.some((c) => c.startsWith('preview')), `calls: ${calls}`);
});

test('a late preview never replaces the sharp render', async () => {
  const { calls, releaseSharp } = setup();
  let releasePreview;
  globalThis.__nep.ensurePreviewBitmap = (_p, _n, _r, scale) => {
    calls.push(`preview@${scale}`);
    return new Promise((r) => { releasePreview = () => r({ bitmap: `preview@${scale}` }); });
  };
  releaseSharp();
  await ensureBitmapForCurrentView();
  const shown = viewport.currentBitmap;
  releasePreview();
  await tick();
  assert.equal(viewport.currentBitmap, shown);
  assert.doesNotMatch(String(shown), /^preview/);
});

test('a small page at normal zoom gets no preview', async () => {
  const { calls, releaseSharp } = setup();
  Object.assign(viewport, { pageW: 612, pageH: 792, zoom: 1 });
  releaseSharp();
  await ensureBitmapForCurrentView();
  assert.ok(!calls.some((c) => c.startsWith('preview')), `calls: ${calls}`);
});
