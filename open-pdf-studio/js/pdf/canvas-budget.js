// Canvas memory budget (#1247).
//
// WebKit (Safari, and the macOS app, which runs in WKWebView) gives every
// canvas its backing store out of one budget for the whole page: about a
// quarter of the RAM, at least ~2.1 GB. Once the canvases that are still alive
// pass it, a new or resized canvas silently gets no backing store: getContext
// still answers, but nothing it draws reaches the screen and the page stays
// white. A canvas that is removed from the DOM keeps counting until it is
// garbage collected, unless it is shrunk to 0x0 first. Chromium has no such
// budget, which is why this only showed on macOS after zooming a lot.
//
// This module holds the budgets the app keeps (lower on WebKit), the release
// helpers, a pixel-bounded LRU cache, and a probe that detects a canvas
// without backing store so a render can retry at a lower resolution instead of
// leaving a white page.

const MP = 1024 * 1024;

/**
 * Is this WebKit? Every browser on iOS is; on the desktop Safari and the
 * WKWebView of the macOS app are (their user agent has AppleWebKit but no
 * Chrome/Chromium/Edge token).
 * @param {string} [ua]
 * @returns {boolean}
 */
export function isWebKitEngine(ua) {
  const s = String(ua ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '') ?? '');
  if (!/AppleWebKit/i.test(s)) return false;
  if (/\b(iPhone|iPad|iPod)\b/.test(s)) return true;
  return !/(Chrome|Chromium|HeadlessChrome|Edg|OPR|Android)\//.test(s);
}

function webkitModus() {
  const override = typeof globalThis !== 'undefined' ? globalThis.__opdsCanvasEngine : undefined;
  if (override === 'webkit') return true;
  if (override === 'other') return false;
  return isWebKitEngine();
}

/**
 * The budgets in pixels (4 bytes each).
 *  - maxCanvasPixels: one canvas (page bitmap, overlay). 16 MP is also the
 *    hard limit of WebKit on iOS.
 *  - pagePixels: page canvases of the continuous view together. Pages out of
 *    view are released (oldest first) above this; pages in view never are.
 *  - cachePixels: the JS cache of rendered page bitmaps.
 *  - previewPixels: the low-resolution previews of the continuous view.
 *  - livePixels: what the app aims to stay under in total.
 * @param {{webkit?: boolean}} [o]
 */
export function canvasBudget({ webkit = webkitModus() } = {}) {
  if (webkit) {
    return {
      webkit: true,
      maxCanvasPixels: 16 * MP,
      pagePixels: 96 * MP,
      cachePixels: 48 * MP,
      previewPixels: 24 * MP,
      livePixels: 200 * MP,
    };
  }
  return {
    webkit: false,
    maxCanvasPixels: 16 * MP,
    pagePixels: 256 * MP,
    cachePixels: 256 * MP,
    previewPixels: 64 * MP,
    livePixels: 640 * MP,
  };
}

/**
 * Backing-store size for a canvas of cssW x cssH CSS pixels at `dpr`, kept
 * under `maxPixels` and `maxAxis`. The CSS size stays; only the resolution of
 * the backing store goes down.
 * @returns {{width: number, height: number, scale: number}} scale = backing px per CSS px
 */
export function begrensdeBacking(cssW, cssH, dpr = 1, { maxPixels = 16 * MP, maxAxis = 16384 } = {}) {
  const w = Number(cssW) > 0 ? Number(cssW) : 1;
  const h = Number(cssH) > 0 ? Number(cssH) : 1;
  const r = Number(dpr) > 0 ? Number(dpr) : 1;
  const scale = Math.min(r, maxAxis / Math.max(w, h), Math.sqrt(maxPixels / (w * h)));
  return {
    width: Math.max(1, Math.floor(w * scale)),
    height: Math.max(1, Math.floor(h * scale)),
    scale,
  };
}

/**
 * Give the backing store of a canvas (or OffscreenCanvas) back right away.
 * WebKit frees it on a resize to 0x0; waiting for garbage collection is what
 * fills its budget. Closes an ImageBitmap.
 */
export function releaseCanvas(c) {
  if (!c) return;
  try {
    if (typeof c.close === 'function' && !('getContext' in c)) { c.close(); return; }
    if (c.width !== 0) c.width = 0;
    if (c.height !== 0) c.height = 0;
  } catch { /* already gone */ }
}

/** Release every canvas inside an element (before it is emptied or removed). */
export function releaseCanvasesIn(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  for (const c of root.querySelectorAll('canvas')) releaseCanvas(c);
}

/**
 * Does this canvas really have a backing store? Draws one pixel in a corner
 * and reads it back; a canvas that got none (over the WebKit budget, or over
 * the size limit of the browser) reads back nothing. Leaves the pixel cleared.
 * @param {CanvasRenderingContext2D|null} ctx
 */
export function backingStoreWerkt(ctx) {
  if (!ctx) return false;
  try {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgb(1, 2, 3)';
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    ctx.clearRect(0, 0, 1, 1);
    ctx.restore();
    return d[0] === 1 && d[1] === 2 && d[2] === 3 && d[3] === 255;
  } catch {
    try { ctx.restore(); } catch { /* */ }
    return false;
  }
}

// ── Pressure relief ─────────────────────────────────────────────────────────
// Who keeps canvases that can go (caches, pages out of view) registers a
// function here; a render whose canvas got no backing store calls them all
// before it tries again.
const _ontlasters = new Set();

/** @param {() => void} fn @returns {() => void} unregister */
export function registreerOntlasting(fn) {
  if (typeof fn !== 'function') return () => {};
  _ontlasters.add(fn);
  return () => { _ontlasters.delete(fn); };
}

/** Release whatever can go. Returns how many relief functions ran. */
export function ontlastCanvasGeheugen() {
  let n = 0;
  for (const fn of Array.from(_ontlasters)) {
    try { fn(); n++; } catch (e) { console.warn('[canvas-budget] relief failed:', e); }
  }
  return n;
}

/**
 * Size `canvas` to width x height and make sure it has a backing store. When
 * the probe says it has none (only checked on WebKit, or when `controleer` is
 * set), first relieve memory and try again at the same size, then step the
 * resolution down until it works or falls under `minPixels`.
 * @returns {{ctx: CanvasRenderingContext2D, width: number, height: number, factor: number} | null}
 *   factor = obtained width / asked width; null when no size worked (the
 *   canvas is then released).
 */
export function reserveerBacking(canvas, width, height, {
  controleer = canvasBudget().webkit, minPixels = MP, ontlast = ontlastCanvasGeheugen, werkt = backingStoreWerkt,
} = {}) {
  let w = Math.max(1, Math.floor(width));
  let h = Math.max(1, Math.floor(height));
  for (let poging = 0; poging < 12; poging++) {
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx && (!controleer || werkt(ctx))) {
      if (w < Math.floor(width)) console.warn(`[canvas-budget] canvas ${Math.floor(width)}x${Math.floor(height)} got no backing store; drawn at ${w}x${h}`);
      return { ctx, width: w, height: h, factor: w / Math.max(1, Math.floor(width)) };
    }
    if (poging === 0) {
      // Release first, then the same size once more (a resize asks anew).
      ontlast();
      canvas.width = 0;
      canvas.height = 0;
      continue;
    }
    if (w * h <= minPixels) break;
    w = Math.max(1, Math.floor(w / Math.SQRT2));
    h = Math.max(1, Math.floor(h / Math.SQRT2));
  }
  console.warn(`[canvas-budget] no backing store for a ${Math.floor(width)}x${Math.floor(height)} canvas`);
  releaseCanvas(canvas);
  return null;
}

/**
 * LRU cache bounded by pixels (and optionally by count). Map-like: get/has/
 * set/delete/clear/keys/size. Evicted values go to `opRuimen` (release the
 * canvas, close the bitmap). `get` moves an entry to the back.
 */
export class PixelBudgetCache {
  /**
   * @param {object} o
   * @param {() => number} o.budget pixels (a function, so the budget follows the engine)
   * @param {(value: any) => number} o.pixels pixels of one value
   * @param {(value: any, key: string) => void} [o.opRuimen]
   * @param {number} [o.maxEntries]
   */
  constructor({ budget, pixels, opRuimen = () => {}, maxEntries = Infinity }) {
    this._map = new Map();
    this._budget = budget;
    this._pixels = pixels;
    this._opRuimen = opRuimen;
    this._max = maxEntries;
    this.totaal = 0;
  }
  get size() { return this._map.size; }
  has(key) { return this._map.has(key); }
  keys() { return this._map.keys(); }
  get(key) {
    const e = this._map.get(key);
    if (e === undefined) return undefined;
    this._map.delete(key);
    this._map.set(key, e);
    return e.value;
  }
  set(key, value) {
    const px = Math.max(0, Number(this._pixels(value)) || 0);
    const oud = this._map.get(key);
    if (oud) {
      this._map.delete(key);
      this.totaal -= oud.px;
      if (oud.value !== value) this._ruim(oud.value, key);
    }
    this._map.set(key, { value, px });
    this.totaal += px;
    this.krimp(key);
    return this;
  }
  delete(key) {
    const e = this._map.get(key);
    if (!e) return false;
    this._map.delete(key);
    this.totaal -= e.px;
    this._ruim(e.value, key);
    return true;
  }
  clear() {
    for (const key of Array.from(this._map.keys())) this.delete(key);
  }
  /** Evict oldest entries until under budget (or `tot` pixels); `behalve` stays. */
  krimp(behalve = null, tot = this._budget()) {
    for (const key of Array.from(this._map.keys())) {
      if (this.totaal <= tot && this._map.size <= this._max) break;
      if (key === behalve) continue;
      this.delete(key);
    }
  }
  _ruim(value, key) {
    try { this._opRuimen(value, key); } catch { /* */ }
  }
}
