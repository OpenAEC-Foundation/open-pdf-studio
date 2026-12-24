// The view frame on the page thumbnails: which part of each page is in view
// in the main window right now. When the view straddles two pages (or shows
// a row of them in a book or side-by-side layout), every page in view gets
// its own frame. The rekenwerk is here, without the DOM, so it can be tested;
// zichtkader-live.js reads the screen and draws the frames.

/** Overlap of two rectangles {left, top, width, height}; null when they do not overlap. */
export function snijRect(a, b) {
  if (!a || !b) return null;
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.left + a.width, b.left + b.width);
  const bottom = Math.min(a.top + a.height, b.top + b.height);
  if (!(right > left) || !(bottom > top)) return null;
  return { left, top, width: right - left, height: bottom - top };
}

const binnen = (v) => Math.min(1, Math.max(0, v));

/**
 * The part of the page in view as fractions of the page (0..1), for a frame
 * over its thumbnail.
 * @param {{x:number, y:number, width:number, height:number}|null} rectPagina the visible area in page space
 * @param {{breedte:number, hoogte:number}|null} maat the page size in page space
 * @returns {{x:number, y:number, w:number, h:number}|null} null when nothing of the page is in view
 */
export function kaderFracties(rectPagina, maat) {
  if (!rectPagina || !maat || !(maat.breedte > 0) || !(maat.hoogte > 0)) return null;
  const x1 = binnen(rectPagina.x / maat.breedte);
  const y1 = binnen(rectPagina.y / maat.hoogte);
  const x2 = binnen((rectPagina.x + rectPagina.width) / maat.breedte);
  const y2 = binnen((rectPagina.y + rectPagina.height) / maat.hoogte);
  if (!(x2 > x1) || !(y2 > y1)) return null;
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/**
 * The pages whose box overlaps the window. Pages are laid out in reading
 * order (rows from top to bottom), so the search walks out from the current
 * page and stops at the first page entirely above, or below, the window;
 * the cost does not grow with the length of the document.
 * @param {number} aantal number of pages
 * @param {number} huidig the current page (1-based)
 * @param {(page:number) => ({left:number, top:number, width:number, height:number}|null)} vakVan the screen box of a page, null when it is not laid out
 * @param {{left:number, top:number, width:number, height:number}} venster the window
 * @returns {number[]} page numbers in view, ascending
 */
export function paginasInBeeld(aantal, huidig, vakVan, venster) {
  if (!(aantal > 0) || !venster) return [];
  const start = Math.min(aantal, Math.max(1, Math.round(huidig) || 1));
  const onder = venster.top + venster.height;
  const uit = [];
  for (let p = start; p >= 1; p--) {
    const vak = vakVan(p);
    if (!vak) continue;
    if (vak.top + vak.height <= venster.top) break;
    if (snijRect(vak, venster)) uit.push(p);
  }
  for (let p = start + 1; p <= aantal; p++) {
    const vak = vakVan(p);
    if (!vak) continue;
    if (vak.top >= onder) break;
    if (snijRect(vak, venster)) uit.push(p);
  }
  return uit.sort((a, b) => a - b);
}

// ── Moving the view with the frame (#1591) ───────────────────────────────

const VOL = 0.999;

/** Is only a part of the page in view, so that there is something to move? */
export const isDeelInBeeld = (k) => !!k && (k.w < VOL || k.h < VOL);

// One axis: the view is `lengte` of the page long and starts at `begin`
// (fractions). A view as long as the page or longer stays where it is.
function as(begin, lengte, gewenst) {
  if (lengte >= VOL) return begin;
  return Math.min(Math.max(1 - lengte, begin), Math.max(Math.min(0, begin), gewenst));
}

/**
 * The view after moving the frame by (dx, dy), fractions of the page; it
 * stays on the page. Returns the middle of the view in page space.
 * @param {{x:number, y:number, width:number, height:number}} zicht the view in page space, not cut to the page
 * @param {{breedte:number, hoogte:number}} maat the page size
 */
export function middenNaSlepen(zicht, maat, dx, dy) {
  const x = zicht.x / maat.breedte;
  const y = zicht.y / maat.hoogte;
  return {
    x: as(x, zicht.width / maat.breedte, x + dx) * maat.breedte + zicht.width / 2,
    y: as(y, zicht.height / maat.hoogte, y + dy) * maat.hoogte + zicht.height / 2,
  };
}

/** The same, for a click at (fx, fy) in the thumbnail: that point in the middle, as far as the page goes. */
export function middenBijKlik(zicht, maat, fx, fy) {
  const x = zicht.x / maat.breedte;
  const y = zicht.y / maat.hoogte;
  return middenNaSlepen(zicht, maat, fx - zicht.width / maat.breedte / 2 - x, fy - zicht.height / maat.hoogte / 2 - y);
}

/** Do two sets of frames differ by more than a hair (1/10000 of the page)? */
export function kadersVerschillen(a, b) {
  if (a.size !== b.size) return true;
  for (const [p, k] of a) {
    const o = b.get(p);
    if (!o) return true;
    if (Math.abs(o.x - k.x) > 1e-4 || Math.abs(o.y - k.y) > 1e-4
      || Math.abs(o.w - k.w) > 1e-4 || Math.abs(o.h - k.h) > 1e-4) return true;
  }
  return false;
}
