// first-view-preview.js
//
// The first time a page is shown there is no bitmap of it in the cache, so
// both render paths (whole page and progressive tiles) show white until the
// full-resolution render lands. On most pages that is a blink. On sheets that
// are slow in PDFium (many clip paths: some CAD exports take 15-20 s for a
// whole A0/E-size page at screen resolution, and the time grows with the pixel
// count) the user stares at an empty page with only the annotations on it for
// half a minute or more, and takes the drawing for unreadable.
//
// A small preview costs a fraction of that (time scales with pixels: a 768 px
// preview of a 3024 x 2160 pt sheet is about 1/12 of the pixels of a fit-width
// render on a 1.25x screen) and goes to the screen as soon as it is there. The
// sharp render replaces it as before.
//
// No imports: the scale rule is unit-tested on its own.

/** Longest side of a first-view preview, in output pixels. */
export const FIRST_VIEW_PREVIEW_AXIS_PX = 768;
/**
 * Smallest real render that gets a preview, in output pixels. Below this the
 * render is quick on any page we have seen, and a preview would only flash a
 * blurry frame before the sharp one. The bucket passed in is a power of two,
 * so an ordinary page above 100% already counts as 2x: Letter 1.9 MP, A4
 * 2.005 MP, Legal 2.47 MP. All of them must stay below this limit.
 */
export const FIRST_VIEW_MIN_TARGET_PIXELS = 2_500_000;

/**
 * Scale of a first-view preview, or null when none is worth rendering.
 *
 * A preview only pays off when the real render is big (at least
 * FIRST_VIEW_MIN_TARGET_PIXELS) and clearly bigger than the preview: at least
 * twice its size along each axis (4x the pixels). Below that the real render
 * is nearly as quick and a preview would only add work and a blurry frame.
 *
 * @param {number} pageWPt     page width in points
 * @param {number} pageHPt     page height in points
 * @param {number} targetScale scale of the real render (zoom x dpr, capped)
 * @returns {number|null}
 */
export function firstViewPreviewScale(pageWPt, pageHPt, targetScale) {
  const axisPt = Math.max(pageWPt, pageHPt);
  if (!Number.isFinite(axisPt) || axisPt <= 0) return null;
  if (!Number.isFinite(targetScale) || targetScale <= 0) return null;
  const targetPixels = pageWPt * targetScale * pageHPt * targetScale;
  if (!Number.isFinite(targetPixels) || targetPixels < FIRST_VIEW_MIN_TARGET_PIXELS) return null;
  const previewScale = Math.round((FIRST_VIEW_PREVIEW_AXIS_PX / axisPt) * 1000) / 1000;
  if (previewScale <= 0) return null;
  return previewScale * 2 <= targetScale ? previewScale : null;
}

/**
 * Page 1 content above which the loader skips its cold-open pre-render.
 *
 * That pre-render is a whole-page render at scale 1.0, started before PDF.js
 * has parsed the file, and it is pinned to the same worker as every later
 * render of page 1. Its picture is only used if it lands before PDF.js is
 * done. On a sheet that is slow in PDFium (a 42 x 30 in CAD export with
 * ~1,500 clip paths: 273 KB of content, 19 s at 1.0) it is never used, and
 * the first-view preview and the real render wait behind it. Ordinary pages
 * have far less content than this and keep the pre-render.
 */
export const PRE_RENDER_MAX_CONTENT_BYTES = 250_000;

/**
 * @param {number} contentBytes  compressed content size of page 1 (0 = unknown)
 * @returns {boolean} true when the loader should skip its cold-open pre-render
 */
export function skipsColdOpenPreRender(contentBytes) {
  return typeof contentBytes === 'number' && contentBytes > PRE_RENDER_MAX_CONTENT_BYTES;
}

/**
 * Source rectangle in a preview bitmap for one output tile of the full
 * render: the tile's pixel rectangle scaled by preview size / full size.
 *
 * @param {{px:number, py:number, pw:number, ph:number}} tile  output-pixel tile
 * @param {number} fullW  full render width in pixels
 * @param {number} fullH  full render height in pixels
 * @param {number} previewW  preview bitmap width in pixels
 * @param {number} previewH  preview bitmap height in pixels
 * @returns {{sx:number, sy:number, sw:number, sh:number}}
 */
export function previewSourceRect(tile, fullW, fullH, previewW, previewH) {
  const kx = previewW / fullW;
  const ky = previewH / fullH;
  return { sx: tile.px * kx, sy: tile.py * ky, sw: tile.pw * kx, sh: tile.ph * ky };
}

/**
 * Progressive path: paint the preview into the accumulator under every tile
 * that has not landed yet (a landed tile is sharper and stays as it is).
 *
 * @param {{drawImage: Function}} ctx  2D context of the accumulator
 * @param {{width:number, height:number}} preview  preview bitmap
 * @param {Array<{px:number, py:number, pw:number, ph:number}>} tiles
 * @param {Set<object>} landed  tiles already in the accumulator
 * @param {number} fullW
 * @param {number} fullH
 * @returns {number} how many tiles got the preview
 */
export function paintPreviewUnderTiles(ctx, preview, tiles, landed, fullW, fullH) {
  let painted = 0;
  for (const t of tiles) {
    if (landed.has(t)) continue;
    const r = previewSourceRect(t, fullW, fullH, preview.width, preview.height);
    try { ctx.drawImage(preview, r.sx, r.sy, r.sw, r.sh, t.px, t.py, t.pw, t.ph); painted++; } catch { /* skip tile */ }
  }
  return painted;
}
