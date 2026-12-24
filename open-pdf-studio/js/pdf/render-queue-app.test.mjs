// The render scheduler in the app (#506): the page bitmap cache, the tile
// path and the tab switch together. A fake Rust bridge holds every render
// until the test finishes it.
//
// The callers load their modules with dynamic imports, and under module
// hooks that takes a varying amount of event-loop turns (it differs between
// Node versions and machines). So the test never counts turns: it waits for
// the render calls themselves to arrive and for the callers' promises to
// settle.

import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';

register('../core/app-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../core/app-test-hooks.mjs');
installeerBrowserStubs();

function wire(w = 2, h = 1) {
  const out = new Uint8Array(8 + w * h * 4);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, w, true);
  dv.setUint32(4, h, true);
  return out;
}

// Every render command waits for the test; other commands answer at once.
// Each arriving render call wakes whoever waits for one.
const calls = [];
let waiters = [];
function wake() {
  const ready = waiters;
  waiters = [];
  for (const w of ready) w();
}
/** Resolves on the next render call that arrives. */
const nextCall = () => new Promise((resolve) => waiters.push(resolve));

globalThis.__TAURI__ = {
  core: {
    invoke: (cmd, args) => {
      if (cmd === 'page_content_size') return Promise.resolve(0);
      // Sharpening stays in JS here (pdf/render-sharpen-route.js).
      if (cmd === 'sharpen_rust_beschikbaar') return Promise.resolve(false);
      return new Promise((resolve, reject) => {
        calls.push({ cmd, args, resolve, reject });
        wake();
      });
    },
  },
};
globalThis.ImageData ??= class ImageData {
  constructor(data, width, height) { this.data = data; this.width = width; this.height = height; }
};
globalThis.createImageBitmap = async (src) => ({ width: src.width, height: src.height, close() {} });

const { state } = await import('../core/state.js');
const pbc = await import('./page-bitmap-cache.js');
const { invokeTileRegion } = await import('./progressive-render.js');
const { renderQueue } = await import('./render-queue-state.js');
const { isRenderCancelled } = await import('./render-queue.js');

const renders = (cmd, path) => calls.filter((c) => c.cmd === cmd && c.args.path === path);

/**
 * Waits until `n` render calls of this kind for this file reached the fake
 * Rust side. Fails instead of hanging when all of `pending` settle first
 * (a caller that gave up before calling Rust).
 */
async function untilCalls(cmd, path, n, pending = []) {
  let gaveUp = null;
  const settled = pending.length
    ? Promise.allSettled(pending).then((r) => { gaveUp = r; })
    : new Promise(() => {});
  while (renders(cmd, path).length < n) {
    await Promise.race([nextCall(), settled]);
    if (gaveUp && renders(cmd, path).length < n) {
      assert.fail(`${cmd} ${path}: ${renders(cmd, path).length} of ${n} calls; callers settled with ${JSON.stringify(gaveUp)}`);
    }
  }
}

/** Settles to 'drawn' or 'cancelled', like a caller that only draws what it receives. */
const outcome = (p) => p.then(
  () => 'drawn',
  (e) => (isRenderCancelled(e) ? 'cancelled' : `error: ${e}`),
);

const tile = (path, i) => outcome(invokeTileRegion({
  path, pageIndex: 0, scale: 2, rotation: 0,
  regionXPt: i * 10, regionYPt: 0, regionWPt: 10, regionHPt: 10,
}));

function showTab(index) {
  state.activeDocumentIndex = index;
  renderQueue.activeDocumentChanged();
}

/**
 * Plays the PDFium pool: finishes every render it received, in order, until
 * all `pending` promises have settled.
 */
async function finishEverything(pending) {
  let done = false;
  const all = Promise.allSettled(pending).then((r) => { done = true; return r; });
  while (!done) {
    const arrived = nextCall();
    for (const c of calls) {
      if (!c.done) { c.done = true; c.resolve(wire()); }
    }
    await Promise.race([all, arrived]);
  }
  return all;
}

function reset(documents) {
  calls.length = 0;
  pbc.clearAllBitmaps();
  state.documents = documents;
  showTab(0);
}

test('a tab switch drops the old tiles and renders the new page at once', async () => {
  reset([{ id: 1, filePath: 'A.pdf' }, { id: 2, filePath: 'B.pdf' }]);

  const tilesA = Array.from({ length: 8 }, (_, i) => tile('A.pdf', i));
  await untilCalls('render_pdf_page_region', 'A.pdf', 4, tilesA);

  showTab(1);
  const pageB = pbc.ensureBitmap('B.pdf', 1, 0, 1);
  // B's page reaches Rust while A's four tiles are still running.
  await untilCalls('render_pdf_page', 'B.pdf', 1, [pageB]);
  assert.equal(renders('render_pdf_page_region', 'A.pdf').filter((c) => !c.done).length, 4);

  renders('render_pdf_page', 'B.pdf')[0].done = true;
  renders('render_pdf_page', 'B.pdf')[0].resolve(wire());
  const entry = await pageB;
  assert.ok(entry?.bitmap, 'B\'s page rendered');
  assert.ok(pbc.getCachedBitmap('B.pdf', 1, 0, 1));

  for (const c of renders('render_pdf_page_region', 'A.pdf')) { c.done = true; c.resolve(wire()); }
  const outcomes = await Promise.all(tilesA);
  assert.deepEqual(outcomes, Array(8).fill('cancelled'), 'no stale tile is handed to a caller');
  // Every tile of A has settled, so none can start any more: only the four
  // that were already running ever reached Rust.
  assert.equal(renders('render_pdf_page_region', 'A.pdf').length, 4, 'no further tile of A started');
  assert.deepEqual(renderQueue.stats(), { queued: 0, inFlight: 0, prefetchRunning: 0 });
});

test('a page render that lands after its document was closed stays out of the cache', async () => {
  reset([{ id: 1, filePath: 'C.pdf' }, { id: 2, filePath: 'D.pdf' }]);

  const pageC = pbc.ensureBitmap('C.pdf', 1, 0, 1);
  await untilCalls('render_pdf_page', 'C.pdf', 1, [pageC]);

  // Close C (tabs.js + document-release.js): D shown, C's caches emptied.
  state.documents = [{ id: 2, filePath: 'D.pdf' }];
  showTab(0);
  renderQueue.releaseDocument('C.pdf');
  pbc.invalidateDocumentBitmaps('C.pdf');

  renders('render_pdf_page', 'C.pdf')[0].resolve(wire());
  assert.equal(await pageC, null);
  assert.equal(pbc.getCachedBitmap('C.pdf', 1, 0, 1), null, 'no bitmap of the closed document comes back');
  assert.deepEqual(renderQueue.stats(), { queued: 0, inFlight: 0, prefetchRunning: 0 });
});

test('rapid A -> B -> C switching ends with C rendered', async () => {
  reset(['E.pdf', 'F.pdf', 'G.pdf'].map((filePath, i) => ({ id: i + 10, filePath })));
  const pages = [];
  const tiles = [];
  for (let i = 0; i < 3; i++) {
    showTab(i);
    const path = state.documents[i].filePath;
    pages.push(pbc.ensureBitmap(path, 1, 0, 1));
    for (let t = 0; t < 6; t++) tiles.push(tile(path, t));
    // The page of the shown document goes out at once, whatever is running.
    await untilCalls('render_pdf_page', path, 1, [pages[i]]);
  }
  await finishEverything([...pages, ...tiles]);

  const [e, f, g] = await Promise.all(pages);
  assert.equal(e, null);
  assert.equal(f, null);
  assert.ok(g?.bitmap, 'the last document\'s page is rendered');
  assert.equal(pbc.getCachedBitmap('E.pdf', 1, 0, 1), null);
  assert.equal(pbc.getCachedBitmap('F.pdf', 1, 0, 1), null);
  assert.ok(pbc.getCachedBitmap('G.pdf', 1, 0, 1));
  const results = await Promise.all(tiles);
  assert.deepEqual(results.slice(0, 12), Array(12).fill('cancelled'), 'nothing of E or F is drawn');
  assert.deepEqual(results.slice(12), Array(6).fill('drawn'), 'all of G\'s tiles are drawn');
  // Of E and F, only what was already running reached Rust.
  assert.ok(renders('render_pdf_page_region', 'E.pdf').length <= 4);
  assert.ok(renders('render_pdf_page_region', 'F.pdf').length <= 4);
  assert.equal(renders('render_pdf_page_region', 'G.pdf').length, 6, 'all of G\'s tiles render');
  assert.deepEqual(renderQueue.stats(), { queued: 0, inFlight: 0, prefetchRunning: 0 });
});

test('a progressive run whose tiles are dropped never caches its partial page', async () => {
  // The tiles of a run are dropped as soon as the document is no longer the
  // shown one. If the viewport still shows that page at that moment, the run
  // must not store its half-filled accumulator as the finished page: coming
  // back would then show the holes from the cache instead of rendering again.
  reset([{ id: 30, filePath: 'P.pdf' }, { id: 31, filePath: 'Q.pdf' }]);
  globalThis.OffscreenCanvas ??= class {
    constructor(width, height) { this.width = width; this.height = height; }
    getContext() { return { fillStyle: '', fillRect() {}, drawImage() {}, putImageData() {} }; }
  };
  const { viewport } = await import('./pdf-viewport.js');
  const { ensureProgressiveBitmapForCurrentView, progressiveRunActive } = await import('./progressive-render.js');
  Object.assign(viewport, {
    active: true, filePath: 'P.pdf', pageNum: 1, pageType: 'raster',
    pageW: 800, pageH: 800, zoom: 1, rotation: 0,
  });

  const run = ensureProgressiveBitmapForCurrentView();
  await untilCalls('render_pdf_page_region', 'P.pdf', 4, [run]);
  showTab(1); // Q shown; the viewport has not moved on yet
  for (const c of renders('render_pdf_page_region', 'P.pdf')) { c.done = true; c.resolve(wire(200, 200)); }
  await run;

  assert.equal(pbc.getCachedBitmap('P.pdf', 1, 0, pbc.computeZoomBucket(1)), null, 'no partial page in the cache');
  assert.equal(progressiveRunActive(), false, 'the run no longer counts as in flight, so a revisit renders again');
  assert.equal(renders('render_pdf_page_region', 'P.pdf').length, 4, 'no further tile of P started');
  assert.equal(renders('render_pdf_page', 'P.pdf').length, 0, 'no whole-page fallback for a dropped run');
  viewport.active = false;
});
