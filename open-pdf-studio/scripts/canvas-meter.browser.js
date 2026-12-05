// Canvas pixel meter for browser scenarios (#1247). Injected with
// page.addInitScript before the app loads. WebKit refuses new canvas backing
// stores once the canvases that are still alive together pass a memory budget;
// Chromium has no such budget, so this meter counts what WebKit would count:
// the backing store of every canvas and OffscreenCanvas that has a context and
// has not been garbage collected yet, plus open ImageBitmaps.
//
// window.__canvasMeter.snapshot() -> { live, attached, detached, bitmaps, peak, ... }
(() => {
  if (window.__canvasMeter) return;
  const entries = new Map(); // id -> { ref, kind, pixels }
  const ids = new WeakMap();
  const metContext = new WeakSet();
  let nextId = 1;
  let livePixels = 0;
  let peakPixels = 0;
  let bitmapPixels = 0;
  let peakBitmapPixels = 0;
  const stats = { created: 0, collected: 0, nullContexts: 0, bitmapsCreated: 0, bitmapsClosed: 0 };
  const registry = new FinalizationRegistry((id) => {
    const e = entries.get(id);
    if (!e) return;
    if (e.kind === 'bitmap') { if (!e.closed) bitmapPixels -= e.pixels; } else livePixels -= e.pixels;
    entries.delete(id);
    stats.collected++;
  });
  function idOf(obj, kind) {
    let id = ids.get(obj);
    if (id) return id;
    id = nextId++;
    ids.set(obj, id);
    entries.set(id, { ref: new WeakRef(obj), kind, pixels: 0 });
    registry.register(obj, id);
    stats.created++;
    return id;
  }
  function update(obj, kind) {
    const e = entries.get(idOf(obj, kind));
    const pixels = metContext.has(obj) ? (obj.width | 0) * (obj.height | 0) : 0;
    livePixels += pixels - e.pixels;
    e.pixels = pixels;
    if (livePixels > peakPixels) peakPixels = livePixels;
  }
  function wrap(proto, kind) {
    if (!proto) return;
    for (const prop of ['width', 'height']) {
      const d = Object.getOwnPropertyDescriptor(proto, prop);
      if (!d || !d.set) continue;
      Object.defineProperty(proto, prop, {
        configurable: true, enumerable: d.enumerable, get: d.get,
        set(v) { d.set.call(this, v); update(this, kind); },
      });
    }
    const getContext = proto.getContext;
    proto.getContext = function (...args) {
      const ctx = getContext.apply(this, args);
      if (!ctx) stats.nullContexts++;
      else if (!metContext.has(this)) { metContext.add(this); update(this, kind); }
      return ctx;
    };
  }
  wrap(window.HTMLCanvasElement && HTMLCanvasElement.prototype, 'canvas');
  wrap(window.OffscreenCanvas && OffscreenCanvas.prototype, 'offscreen');
  if (window.createImageBitmap && window.ImageBitmap) {
    const create = window.createImageBitmap;
    window.createImageBitmap = async function (...args) {
      const bmp = await create.apply(this, args);
      const id = idOf(bmp, 'bitmap');
      const e = entries.get(id);
      e.pixels = bmp.width * bmp.height;
      bitmapPixels += e.pixels;
      if (bitmapPixels > peakBitmapPixels) peakBitmapPixels = bitmapPixels;
      stats.bitmapsCreated++;
      return bmp;
    };
    const close = ImageBitmap.prototype.close;
    ImageBitmap.prototype.close = function () {
      const id = ids.get(this);
      const e = id && entries.get(id);
      if (e && !e.closed) { e.closed = true; bitmapPixels -= e.pixels; stats.bitmapsClosed++; }
      return close.call(this);
    };
  }
  window.__canvasMeter = {
    snapshot() {
      let attached = 0;
      let detached = 0;
      let count = 0;
      let biggest = 0;
      for (const e of entries.values()) {
        if (e.kind === 'bitmap' || !e.pixels) continue;
        const obj = e.ref.deref();
        if (!obj) continue;
        count++;
        if (e.pixels > biggest) biggest = e.pixels;
        if (e.kind === 'canvas' && obj.isConnected) attached += e.pixels;
        else detached += e.pixels;
      }
      return {
        live: livePixels, attached, detached, canvases: count, biggest,
        bitmaps: bitmapPixels, peak: peakPixels, peakBitmaps: peakBitmapPixels, ...stats,
      };
    },
    resetPeak() { peakPixels = livePixels; peakBitmapPixels = bitmapPixels; },
  };
})();
