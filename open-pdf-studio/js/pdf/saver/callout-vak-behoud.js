// A callout of another program whose text box moved while the arrow tip stayed
// (#1637). The box keeps its drawing from the file, shifted; only the line and
// its head are drawn again. The new appearance is the line, and under it the
// old appearance as a form, clipped to the text box.
//
// After a second move that old form is used again, not the wrapper around it,
// so the nesting stays one deep however often the box moves.
//
// Only pdf-lib: also testable in node.

import { PDFName, PDFArray, PDFDict, PDFNumber, PDFRef, PDFStream } from 'pdf-lib';
import { matMul } from '../../text/content-stream-text.js';

const N = (n) => PDFName.of(n);
/** Marks the wrapper: the placement of the old appearance in it. */
const PLAATS = 'OPS_BoxPlacement';
const EENHEID = [1, 0, 0, 1, 0, 0];

function getallen(context, raw) {
  const arr = context.lookup(raw);
  if (!(arr instanceof PDFArray)) return null;
  const uit = arr.asArray().map((v) => { const w = context.lookup(v); return w instanceof PDFNumber ? w.asNumber() : NaN; });
  return uit.every(Number.isFinite) ? uit : null;
}
const rond = (v) => Math.round(v * 1e6) / 1e6 || 0;
const tekst = (rij) => rij.map((v) => String(Number(rond(v).toFixed(6)))).join(' ');

/** The placement of an appearance on the page, after its own /Matrix (ISO 32000-1, 12.5.5). */
function plaatsing(rect, bbox, m) {
  const xs = [];
  const ys = [];
  for (const [x, y] of [[bbox[0], bbox[1]], [bbox[2], bbox[1]], [bbox[2], bbox[3]], [bbox[0], bbox[3]]]) {
    xs.push(x * m[0] + y * m[2] + m[4]);
    ys.push(x * m[1] + y * m[3] + m[5]);
  }
  const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  if (!(x1 > x0 && y1 > y0)) return null;
  const sx = Math.abs(rect[2] - rect[0]) / (x1 - x0);
  const sy = Math.abs(rect[3] - rect[1]) / (y1 - y0);
  return [sx, 0, 0, sy, Math.min(rect[0], rect[2]) - x0 * sx, Math.min(rect[1], rect[3]) - y0 * sy];
}

/**
 * Put the kept box into `nieuw`, the dictionary the app built for the callout:
 * its /AP, /Rect and /RD.
 * @param {import('pdf-lib').PDFContext} context
 * @param {PDFDict} origineel  the dictionary in the file
 * @param {PDFDict} nieuw
 * @param {object} o
 * @param {string} o.lijn  the operators of the line and its heads, in page coordinates
 * @param {{knip: number[], vak: number[]}} o.doos  the drawn box and the text box, on their new place
 * @param {{pdx: number, pdy: number}} o.schuif  the shift since the file was written
 * @param {number} [o.dekking]  the opacity of the line
 * @returns {boolean} false when the file does not allow it; `nieuw` is then unchanged
 */
export function houdCalloutVak(context, origineel, nieuw, { lijn, doos, schuif, dekking = 1 }) {
  const ap = context.lookup(origineel.get(N('AP')));
  let bron = ap instanceof PDFDict ? ap.get(N('N')) : null;
  const stream = context.lookup(bron);
  const rect = getallen(context, origineel.get(N('Rect')));
  const nieuweRect = getallen(context, nieuw.get(N('Rect')));
  if (!lijn || !(bron instanceof PDFRef) || !(stream instanceof PDFStream) || rect?.length !== 4 || nieuweRect?.length !== 4) return false;
  const bbox = getallen(context, stream.dict.get(N('BBox')));
  const matrix = getallen(context, stream.dict.get(N('Matrix'))) || EENHEID;
  let plaats = bbox?.length === 4 ? plaatsing(rect, bbox, matrix) : null;
  if (!plaats) return false;
  const oud = getallen(context, stream.dict.get(N(PLAATS)));
  if (oud?.length === 6) {
    const xo = context.lookup(context.lookup(stream.dict.get(N('Resources')))?.get?.(N('XObject')));
    const binnen = xo instanceof PDFDict ? xo.get(N('Box')) : null;
    if (!(binnen instanceof PDFRef)) return false;
    bron = binnen;
    plaats = matMul(oud, matMul(matrix, plaats));
  }
  plaats = matMul(plaats, [1, 0, 0, 1, schuif.pdx, schuif.pdy]);

  const { knip, vak } = doos;
  const r = [Math.min(nieuweRect[0], knip[0], vak[0]), Math.min(nieuweRect[1], knip[1], vak[1]),
    Math.max(nieuweRect[2], knip[2], vak[2]), Math.max(nieuweRect[3], knip[3], vak[3])].map(rond);
  const inhoud = `q\n${dekking < 1 ? '/GSline gs\n' : ''}${lijn}Q\n`
    + `q\n${tekst([knip[0], knip[1], knip[2] - knip[0], knip[3] - knip[1]])} re W n\n${tekst(plaats)} cm\n/Box Do\nQ\n`;
  const vorm = context.stream(inhoud, {
    Type: 'XObject',
    Subtype: 'Form',
    BBox: r,
    Matrix: [1, 0, 0, 1, -r[0], -r[1]],
    Resources: {
      XObject: { Box: bron },
      ...(dekking < 1 ? { ExtGState: { GSline: { CA: dekking, ca: dekking } } } : {}),
    },
    [PLAATS]: plaats.map(rond),
  });
  nieuw.set(N('AP'), context.obj({ N: context.register(vorm) }));
  nieuw.set(N('Rect'), context.obj(r));
  nieuw.set(N('RD'), context.obj([vak[0] - r[0], vak[1] - r[1], r[2] - vak[2], r[3] - vak[3]].map((v) => rond(Math.max(0, v)))));
  return true;
}
