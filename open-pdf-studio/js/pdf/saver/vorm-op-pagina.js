// The appearance of a rectangle, ellipse or wipeout in page coordinates (#1439).
//
// A reader places an appearance by fitting its transformed /BBox on /Rect, so
// it may be drawn in any space; the app drew these shapes from the origin,
// /BBox [-W/2 -W/2 w+W/2 h+W/2]. Another editor takes the /BBox for the place
// of the unrotated shape on the page. Measured in a file it saved: a rectangle
// and an ellipse of the app that were turned there jumped to the corner of the
// page, and their handles were off, while a polygon and a text box, which the
// app draws in page coordinates, stayed where they were.
//
// So: /BBox is the unrotated box on the page, around the centre of /Rect, and
// /Matrix turns it around that centre and moves the lower left corner of the
// result to 0,0 (the form that editor writes itself, and the form the app has
// for a polygon). Every reader draws exactly the same picture.
//
// Only pdf-lib: also testable in node.

import { PDFName, PDFDict, PDFArray, PDFNumber, PDFRef, PDFRawStream, decodePDFRawStream } from 'pdf-lib';

const N = (n) => PDFName.of(n);
const getallen = (o) => (o instanceof PDFArray ? o.asArray().map((v) => (v instanceof PDFNumber ? v.asNumber() : NaN)) : null);
const rond = (v) => Math.round(v * 1e6) / 1e6 || 0;

/** Operators with points as operands: how many numbers, all of them x y pairs. */
const PUNTEN = { m: 2, l: 2, c: 6, v: 4, y: 4 };
/** Operators that do not depend on the place. */
const VAST = new Set(['w', 'J', 'j', 'M', 'd', 'i', 'ri', 'q', 'Q', 'h', 'S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'n', 'W', 'W*',
  'g', 'G', 'rg', 'RG', 'k', 'K']);

/**
 * The content of an appearance moved by (dx, dy). Plain paths get new numbers;
 * with anything else in it (text, an image, a graphics state) the move goes in
 * front as a `cm`. Null for a pattern: that hangs on the space of the form.
 */
export function verschuifInhoud(inhoud, dx, dy) {
  if (/(?:^|\s)(?:scn|SCN)(?:\s|$)/.test(inhoud)) return null;
  const vooraan = `1 0 0 1 ${rond(dx)} ${rond(dy)} cm\n${inhoud}`;
  // Only the numbers change: the spacing stays as it was.
  const delen = inhoud.split(/(\[[^\]]*\]|\s+)/);
  let rij = [];
  for (let i = 0; i < delen.length; i++) {
    const deel = delen[i];
    if (!deel.trim()) continue;
    if (deel[0] === '[' || /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(deel)) { rij.push(i); continue; }
    if (deel === 're' || PUNTEN[deel]) {
      if (rij.length !== (PUNTEN[deel] || 4) || rij.some((k) => delen[k][0] === '[')) return vooraan;
      rij.slice(0, deel === 're' ? 2 : rij.length).forEach((k, n) => { delen[k] = String(rond(Number(delen[k]) + (n % 2 ? dy : dx))); });
    } else if (!VAST.has(deel)) return vooraan;
    rij = [];
  }
  return rij.length ? vooraan : delen.join('');
}

/**
 * Put the appearance of a shape in page coordinates, in place.
 * @param {import('pdf-lib').PDFContext} context
 * @param {PDFDict} dict  the annotation dictionary, with its /AP
 * @returns {boolean} whether the appearance changed
 */
export function zetVormOpPagina(context, dict) {
  if (!(dict instanceof PDFDict) || !['/Square', '/Circle'].includes(dict.get(N('Subtype'))?.toString())) return false;
  const ap = context.lookup(dict.get(N('AP')));
  const ref = ap instanceof PDFDict ? ap.get(N('N')) : null;
  const stroom = ref ? context.lookup(ref) : null;
  if (!(stroom instanceof PDFRawStream)) return false;
  const bbox = getallen(context.lookup(stroom.dict.get(N('BBox'))));
  const matrix = getallen(context.lookup(stroom.dict.get(N('Matrix')))) || [1, 0, 0, 1, 0, 0];
  const rect = getallen(context.lookup(dict.get(N('Rect'))));
  if (bbox?.length !== 4 || matrix.length !== 6 || rect?.length !== 4 || ![...bbox, ...matrix, ...rect].every(Number.isFinite)) return false;

  // Only a /Matrix that turns, on a /Rect that is the bounding box of the
  // turned /BBox: then no reader stretches, before or after.
  const [a, b, c, d, e, f] = matrix;
  if (Math.abs(a - d) > 1e-4 || Math.abs(b + c) > 1e-4 || Math.abs(Math.hypot(a, b) - 1) > 1e-4) return false;
  const bw = bbox[2] - bbox[0], bh = bbox[3] - bbox[1];
  const x1 = Math.min(rect[0], rect[2]), y1 = Math.min(rect[1], rect[3]);
  const w = Math.abs(rect[2] - rect[0]), h = Math.abs(rect[3] - rect[1]);
  if (!(bw > 0) || !(bh > 0) || Math.abs(bw * Math.abs(a) + bh * Math.abs(b) - w) > 0.01
    || Math.abs(bw * Math.abs(b) + bh * Math.abs(a) - h) > 0.01) return false;

  const cx = x1 + w / 2, cy = y1 + h / 2;
  const dx = cx - (bbox[0] + bbox[2]) / 2, dy = cy - (bbox[1] + bbox[3]) / 2;
  const ne = w / 2 - a * cx - c * cy, nf = h / 2 - b * cx - d * cy;
  if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(ne - e), Math.abs(nf - f)) < 0.01) return false;

  let inhoud;
  try {
    inhoud = Array.from(decodePDFRawStream(stroom).decode(), (t) => String.fromCharCode(t)).join('');
  } catch { return false; }
  const verschoven = verschuifInhoud(inhoud, dx, dy);
  if (verschoven === null) return false;

  const nieuw = stroom.dict.clone(context);
  for (const k of ['Filter', 'DecodeParms', 'Length']) nieuw.delete(N(k));
  nieuw.set(N('BBox'), context.obj([bbox[0] + dx, bbox[1] + dy, bbox[2] + dx, bbox[3] + dy].map(rond)));
  nieuw.set(N('Matrix'), context.obj([a, b, c, d, rond(ne), rond(nf)]));
  const vorm = PDFRawStream.of(nieuw, Uint8Array.from(verschoven, (t) => t.charCodeAt(0)));
  if (ref instanceof PDFRef) context.assign(ref, vorm);
  else ap.set(N('N'), context.register(vorm));
  return true;
}

/** The same for a shape already in a file: only one the app or another editor turned. */
export function zetGedraaideVormOpPagina(context, dict) {
  if (!(dict instanceof PDFDict)) return false;
  if (!['OPS_Rotation', 'Rotation'].some((k) => context.lookup(dict.get(N(k))) instanceof PDFNumber)) return false;
  // A symbol or scale bar is a /Square too, with an appearance of its own.
  const soort = context.lookup(dict.get(N('OPS_Subtype')));
  if (soort !== undefined && soort.decodeText?.() !== 'mask') return false;
  return zetVormOpPagina(context, dict);
}
