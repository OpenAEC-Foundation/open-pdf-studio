// LRU cache for region-tile ImageBitmaps used at high zoom.
// Keys: `${filePath}|p${pageNum}|z${zoomBucket}|r${rotation}|l${lineMode}|reg${regionBucket}`
// regionBucket identifies the exact rendered bounds and scale, or a prewarm cell.
// lineMode = Thin Lines on/off (#595): getters default to the preference; a
// tile is stored under the mode in its regionMeta.thinLines (the mode it was
// rendered in), so a tile that arrives after a toggle never shows up.
// Smaller than bitmap-cache because tiles are bigger; LRU max 8.

import { findBestCoveringTile } from './tile-coverage.js';
import { thinLinesKey, thinLinesOn } from './thin-lines.js';

const CACHE = new Map();
const MAX = 8;
// Bound retained RGBA pixels as well as entry count on large HiDPI screens.
// Two 4096 x 4096 tiles fit. Always allow the newest tile on its own.
const MAX_BYTES = 128 * 1024 * 1024;

function makeKey(filePath, pageNum, zoomBucket, rotation, regionBucket, thin) {
  return `${filePath}|p${pageNum}|z${Math.round(zoomBucket * 10000)}|r${rotation || 0}|l${thinLinesKey(thin)}|reg${regionBucket}`;
}

export function tileCacheGet(filePath, pageNum, zoomBucket, rotation, regionBucket, thin = thinLinesOn()) {
  const key = makeKey(filePath, pageNum, zoomBucket, rotation, regionBucket, thin);
  const entry = CACHE.get(key);
  if (entry) {
    CACHE.delete(key);
    CACHE.set(key, entry);
  }
  return entry || null;
}

export function tileCacheFindCovering(filePath, pageNum, rotation, request, thin = thinLinesOn(), prefer = null) {
  const pagePrefix = `${filePath}|p${pageNum}|`;
  const rotationPart = `|r${rotation || 0}|l${thinLinesKey(thin)}|`;
  const candidates = [];

  for (const [key, entry] of CACHE) {
    if (key.startsWith(pagePrefix) && key.includes(rotationPart)) {
      if (request.exactScaleOnly && (entry.regionMeta?.renderScale !== request.requiredScale
          || !(entry.bitmap?.width > 0))) continue;
      candidates.push({ key, entry, regionMeta: entry.regionMeta });
    }
  }

  // A tile that only just covers the view triggers a new render. Prefer
  // one with pan margin when another cached tile already supplies it.
  const preferred = prefer && findBestCoveringTile(candidates.filter(c => prefer(c.regionMeta)), request);
  const hit = preferred || findBestCoveringTile(candidates, request);
  if (!hit) return null;

  CACHE.delete(hit.key);
  CACHE.set(hit.key, hit.entry);
  return hit.entry;
}

export async function tileCacheSet(filePath, pageNum, zoomBucket, rotation, regionBucket, imageData, regionMeta) {
  const thin = regionMeta && regionMeta.thinLines !== undefined ? !!regionMeta.thinLines : thinLinesOn();
  const key = makeKey(filePath, pageNum, zoomBucket, rotation, regionBucket, thin);
  try {
    const bitmap = await createImageBitmap(imageData);
    // Inspect the live cache after the await: other renders may have landed.
    try { CACHE.get(key)?.bitmap?.close?.(); } catch {}
    CACHE.delete(key);
    let bytes = imageData.width * imageData.height * 4;
    for (const entry of CACHE.values()) bytes += entry.w * entry.h * 4;
    for (const [oldKey, old] of CACHE) {
      if (CACHE.size < MAX && bytes <= MAX_BYTES) break;
      try { old.bitmap.close(); } catch {}
      CACHE.delete(oldKey);
      bytes -= old.w * old.h * 4;
    }
    CACHE.set(key, { bitmap, w: imageData.width, h: imageData.height, regionMeta });
  } catch (e) {
    console.warn('[tile-cache] createImageBitmap failed:', e);
  }
}

export function tileCacheClearForFile(filePath) {
  for (const k of Array.from(CACHE.keys())) {
    if (k.startsWith(filePath + '|')) {
      const e = CACHE.get(k);
      try { e?.bitmap?.close?.(); } catch {}
      CACHE.delete(k);
    }
  }
}

export function tileCacheClearAll() {
  for (const e of CACHE.values()) {
    try { e?.bitmap?.close?.(); } catch {}
  }
  CACHE.clear();
}
