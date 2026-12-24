// A rotated rectangle, ellipse or wipeout that an earlier version of the app
// saved, brought up to what other PDF readers need (#1330, #1439; see
// ../vorm-rand-inzet.js).
//
// An annotation the user did not change keeps its dictionary on save
// (bron-behoud.js). A rotated shape from before the app laid half a line
// width around the outline in the /BBox of its appearance would so keep its
// border cut in half, and its corners cut off, in every other reader until
// somebody changed the shape. Here only the clip box grows, from what the
// file itself says:
//
// - /BBox  [0 0 w h] becomes [-W/2 -W/2 w+W/2 h+W/2], W being /BS /W;
// - /Rect  becomes the bounding box of that rotated /BBox, around the same
//          centre, so no reader stretches or moves the appearance.
//
// The content of the appearance, its /Matrix and every other key stay as they
// are: the shape is drawn at the same place, at the same size and angle, and
// the loader reads the same shape back (it recognises the margin by the
// negative origin of the /BBox).
//
// Only a shape in exactly the form the app wrote: /OPS_Rotation, a /BBox at
// the origin, a /Matrix that only rotates, and a /Rect that is the bounding
// box of the rotated /BBox. Anything else is left alone. So is a shape with
// /Rotation: those versions did not write that key, so its appearance is of
// a later version or of another editor, with the border already inside.
//
// Only pdf-lib: also testable in node.

import { PDFName, PDFDict, PDFArray, PDFNumber, PDFStream } from 'pdf-lib';

const N = (n) => PDFName.of(n);
const getallen = (o) => (o instanceof PDFArray ? o.asArray().map((v) => (v instanceof PDFNumber ? v.asNumber() : NaN)) : null);
const dicht = (a, b, tol) => Math.abs(a - b) <= tol;
const rond = (v) => Math.round(v * 1e6) / 1e6;

/**
 * Give the appearance of a rotated shape of an earlier version of the app
 * room for its border, in place.
 * @param {import('pdf-lib').PDFContext} context
 * @param {PDFDict} dict  the annotation dictionary
 * @returns {boolean} whether the dictionary or its appearance changed
 */
export function werkOudeGedraaideVormBij(context, dict) {
  if (!(dict instanceof PDFDict)) return false;
  const soort = dict.get(N('Subtype'))?.toString();
  if (soort !== '/Square' && soort !== '/Circle') return false;
  // Only a shape the app rotated: it carries /OPS_Rotation.
  if (!(context.lookup(dict.get(N('OPS_Rotation'))) instanceof PDFNumber)) return false;
  if (dict.get(N('Rotation')) !== undefined) return false;

  const bs = context.lookup(dict.get(N('BS')));
  const w = bs instanceof PDFDict ? context.lookup(bs.get(N('W'))) : null;
  const half = w instanceof PDFNumber ? w.asNumber() / 2 : 0;
  if (!(half > 0) || !Number.isFinite(half)) return false;

  const ap = context.lookup(dict.get(N('AP')));
  const stroom = ap instanceof PDFDict ? context.lookup(ap.get(N('N'))) : null;
  if (!(stroom instanceof PDFStream)) return false;
  const bbox = getallen(context.lookup(stroom.dict.get(N('BBox'))));
  const matrix = getallen(context.lookup(stroom.dict.get(N('Matrix'))));
  const rect = getallen(context.lookup(dict.get(N('Rect'))));
  if (!bbox || bbox.length !== 4 || !matrix || matrix.length !== 6 || !rect || rect.length !== 4) return false;
  if (![...bbox, ...matrix, ...rect].every(Number.isFinite)) return false;

  // The form of before: the bare outline [0 0 w h] ...
  const [bx0, by0, bw, bh] = bbox;
  if (bx0 !== 0 || by0 !== 0 || !(bw > 0) || !(bh > 0)) return false;
  // ... turned by a /Matrix that only rotates ...
  const [a, b, c, d, e, f] = matrix;
  if (!dicht(a, d, 1e-4) || !dicht(b, -c, 1e-4) || !dicht(Math.hypot(a, b), 1, 1e-4) || e !== 0 || f !== 0) return false;
  const cos = Math.abs(a);
  const sin = Math.abs(b);
  // ... in a /Rect that is the bounding box of that rotated outline. A /Rect
  // of another size means another program has been at it.
  const x1 = Math.min(rect[0], rect[2]);
  const x2 = Math.max(rect[0], rect[2]);
  const y1 = Math.min(rect[1], rect[3]);
  const y2 = Math.max(rect[1], rect[3]);
  if (!dicht(x2 - x1, bw * cos + bh * sin, 0.01) || !dicht(y2 - y1, bw * sin + bh * cos, 0.01)) return false;

  const nw = bw + 2 * half;
  const nh = bh + 2 * half;
  const hw = (nw * cos + nh * sin) / 2;
  const hh = (nw * sin + nh * cos) / 2;
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  stroom.dict.set(N('BBox'), context.obj([-half, -half, rond(bw + half), rond(bh + half)]));
  dict.set(N('Rect'), context.obj([rond(cx - hw), rond(cy - hh), rond(cx + hw), rond(cy + hh)]));
  return true;
}
