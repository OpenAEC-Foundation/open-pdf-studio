import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isWebKitEngine, canvasBudget, begrensdeBacking, releaseCanvas, releaseCanvasesIn,
  backingStoreWerkt, reserveerBacking, registreerOntlasting, ontlastCanvasGeheugen, PixelBudgetCache,
} from './canvas-budget.js';

const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const WKWEBVIEW = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const CHROME_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const EDGE_WEBVIEW = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';
const CHROME_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1';
const FIREFOX = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

test('WebKit: Safari, the macOS app (WKWebView) and every iOS browser; not Chromium, Edge or Firefox', () => {
  assert.equal(isWebKitEngine(SAFARI), true);
  assert.equal(isWebKitEngine(WKWEBVIEW), true);
  assert.equal(isWebKitEngine(CHROME_IOS), true);
  assert.equal(isWebKitEngine(CHROME_MAC), false);
  assert.equal(isWebKitEngine(EDGE_WEBVIEW), false);
  assert.equal(isWebKitEngine(ANDROID), false);
  assert.equal(isWebKitEngine(FIREFOX), false);
  assert.equal(isWebKitEngine(''), false);
});

test('the WebKit budget is lower and stays well under its canvas memory limit', () => {
  const wk = canvasBudget({ webkit: true });
  const anders = canvasBudget({ webkit: false });
  // WebKit on macOS: at least ~2.1 GB = ~537 M pixels of canvas memory.
  assert.ok(wk.livePixels * 4 < 2151 * 1024 * 1024 / 2, 'under half the smallest WebKit limit');
  for (const k of ['pagePixels', 'cachePixels', 'previewPixels', 'livePixels']) {
    assert.ok(wk[k] < anders[k], `${k} is lower on WebKit`);
  }
  assert.ok(wk.pagePixels + wk.cachePixels + wk.previewPixels < wk.livePixels);
  assert.ok(wk.maxCanvasPixels <= 4096 * 4096, 'one canvas stays within the iOS limit');
});

test('the engine override of the browser scenario switches the budget', () => {
  globalThis.__opdsCanvasEngine = 'webkit';
  try {
    assert.equal(canvasBudget().webkit, true);
    globalThis.__opdsCanvasEngine = 'other';
    assert.equal(canvasBudget().webkit, false);
  } finally {
    delete globalThis.__opdsCanvasEngine;
  }
});

test('backing size keeps dpr when it fits and is capped by area and axis otherwise', () => {
  assert.deepEqual(begrensdeBacking(800, 600, 2), { width: 1600, height: 1200, scale: 2 });
  const groot = begrensdeBacking(25000, 17000, 2, { maxPixels: 16 * 1024 * 1024 });
  assert.ok(groot.width * groot.height <= 16 * 1024 * 1024);
  assert.ok(groot.scale < 1);
  assert.ok(Math.abs(groot.width / groot.height - 25000 / 17000) < 0.01, 'aspect ratio kept');
  const lang = begrensdeBacking(40000, 100, 1, { maxAxis: 16384 });
  assert.equal(lang.width, 16384);
  assert.deepEqual(begrensdeBacking(0, -1, NaN), { width: 1, height: 1, scale: 1 });
});

test('release shrinks canvases to 0x0, closes bitmaps and tolerates null', () => {
  const c = { width: 4000, height: 3000, getContext() {} };
  releaseCanvas(c);
  assert.deepEqual([c.width, c.height], [0, 0]);
  let dicht = false;
  releaseCanvas({ width: 10, height: 10, close() { dicht = true; } });
  assert.equal(dicht, true);
  releaseCanvas(null);
  const a = { width: 5, height: 5, getContext() {} };
  const b = { width: 6, height: 6, getContext() {} };
  releaseCanvasesIn({ querySelectorAll: (sel) => (sel === 'canvas' ? [a, b] : []) });
  assert.deepEqual([a.width, b.height], [0, 0]);
  releaseCanvasesIn(null);
});

function nepCtx({ werkt = true } = {}) {
  const log = [];
  return {
    log,
    save() {}, restore() {}, setTransform() {}, fillRect() { log.push('fill'); }, clearRect() { log.push('clear'); },
    getImageData: () => ({ data: werkt ? [1, 2, 3, 255] : [0, 0, 0, 0] }),
  };
}

test('the probe recognises a canvas without backing store', () => {
  assert.equal(backingStoreWerkt(nepCtx()), true);
  assert.equal(backingStoreWerkt(nepCtx({ werkt: false })), false);
  assert.equal(backingStoreWerkt(null), false);
  assert.equal(backingStoreWerkt({ ...nepCtx(), getImageData() { throw new Error('IndexSizeError'); } }), false);
  const ctx = nepCtx();
  backingStoreWerkt(ctx);
  assert.deepEqual(ctx.log, ['fill', 'clear'], 'the probe pixel is cleared again');
});

// A canvas that only gets memory up to `limiet` pixels (like WebKit over its
// budget), optionally only after relief.
function nepCanvas(limiet) {
  const c = {
    width: 300, height: 150, maten: [],
    getContext: () => ({ ...nepCtx(), canvas: c, ok: c.width * c.height <= c.limiet }),
    limiet,
  };
  return c;
}
const werkt = (ctx) => ctx.ok;

test('a refused backing store: relieve memory, same size again, then smaller', () => {
  const c = nepCanvas(1000 * 700);
  let ontlast = 0;
  const r = reserveerBacking(c, 2000, 1400, { controleer: true, ontlast: () => { ontlast++; }, werkt, minPixels: 1000 });
  assert.equal(ontlast, 1);
  assert.ok(r, 'a smaller size worked');
  assert.ok(r.width * r.height <= 1000 * 700);
  assert.ok(r.factor < 1 && r.factor > 0.3);
  assert.equal(c.width, r.width);
});

test('relief that frees enough memory keeps the full resolution', () => {
  const c = nepCanvas(0);
  const r = reserveerBacking(c, 2000, 1400, { controleer: true, ontlast: () => { c.limiet = Infinity; }, werkt });
  assert.deepEqual([r.width, r.height, r.factor], [2000, 1400, 1]);
});

test('no size works: null and the canvas released', () => {
  const c = nepCanvas(0);
  const r = reserveerBacking(c, 2000, 1400, { controleer: true, ontlast: () => {}, werkt, minPixels: 100000 });
  assert.equal(r, null);
  assert.deepEqual([c.width, c.height], [0, 0]);
});

test('without the check (not WebKit) the canvas is sized once and never probed', () => {
  const c = nepCanvas(0);
  let gevraagd = 0;
  const r = reserveerBacking(c, 640, 480, { controleer: false, werkt: () => { gevraagd++; return false; } });
  assert.deepEqual([r.width, r.height, gevraagd], [640, 480, 0]);
});

test('relief functions all run, a failing one does not stop the others', () => {
  const gezien = [];
  const af1 = registreerOntlasting(() => gezien.push('a'));
  const af2 = registreerOntlasting(() => { throw new Error('kapot'); });
  const af3 = registreerOntlasting(() => gezien.push('c'));
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(ontlastCanvasGeheugen(), 2);
  } finally {
    console.warn = warn;
    af1(); af2(); af3();
  }
  assert.deepEqual(gezien, ['a', 'c']);
  assert.equal(ontlastCanvasGeheugen(), 0);
});

test('pixel cache: evicts the least recently used above the budget and releases it', () => {
  const weg = [];
  const cache = new PixelBudgetCache({ budget: () => 100, pixels: (v) => v.px, opRuimen: (v, k) => weg.push(k) });
  cache.set('a', { px: 40 });
  cache.set('b', { px: 40 });
  assert.equal(cache.get('a').px, 40); // a is now the most recent
  cache.set('c', { px: 40 });
  assert.deepEqual(weg, ['b']);
  assert.deepEqual([...cache.keys()], ['a', 'c']);
  assert.equal(cache.totaal, 80);
  assert.equal(cache.has('b'), false);
  assert.equal(cache.get('b'), undefined);
});

test('pixel cache: an entry over the whole budget stays alone; replace, delete and clear release', () => {
  const weg = [];
  const cache = new PixelBudgetCache({ budget: () => 100, pixels: (v) => v.px, opRuimen: (v) => weg.push(v.naam) });
  cache.set('a', { px: 30, naam: 'a' });
  cache.set('groot', { px: 500, naam: 'groot' });
  assert.deepEqual([...cache.keys()], ['groot']);
  cache.set('groot', { px: 10, naam: 'groot2' });
  assert.deepEqual(weg, ['a', 'groot']);
  assert.equal(cache.totaal, 10);
  cache.set('x', { px: 5, naam: 'x' });
  assert.equal(cache.delete('x'), true);
  assert.equal(cache.delete('x'), false);
  cache.clear();
  assert.deepEqual(weg, ['a', 'groot', 'x', 'groot2']);
  assert.equal(cache.size, 0);
  assert.equal(cache.totaal, 0);
});

test('pixel cache: a count limit and krimp() to a lower target', () => {
  const cache = new PixelBudgetCache({ budget: () => 1000, pixels: () => 1, maxEntries: 2 });
  cache.set('a', {}); cache.set('b', {}); cache.set('c', {});
  assert.deepEqual([...cache.keys()], ['b', 'c']);
  cache.krimp(null, 0);
  assert.equal(cache.size, 0);
});
