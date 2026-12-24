// A note of another program with a new text or an open popup is written anew,
// but its icon did not change: the appearance in the file stays, on the place
// the note has now (#1636). Only pdf-lib: also to test in node.

import { PDFName, PDFArray, PDFNumber } from 'pdf-lib';

const N = (n) => PDFName.of(n);

/**
 * @param {import('pdf-lib').PDFContext} context
 * @param {import('pdf-lib').PDFDict} origineel  the note in the file
 * @param {import('pdf-lib').PDFDict} nieuw  the note as the app writes it
 * @param {{x: number, y: number}} van  the anchor in the file, in PDF points
 * @param {{x: number, y: number}} naar  the anchor now
 * @returns {boolean} whether the note kept its icon
 */
export function houdNotitieIcoon(context, origineel, nieuw, van, naar) {
  const ap = origineel.get(N('AP'));
  const rect = context.lookup(origineel.get(N('Rect')));
  const maten = rect instanceof PDFArray ? rect.asArray().map((v) => context.lookup(v)) : [];
  if (!ap || maten.length !== 4 || !maten.every((v) => v instanceof PDFNumber)) return false;
  const d = [naar.x - van.x, naar.y - van.y];
  nieuw.set(N('Rect'), context.obj(maten.map((v, i) => v.asNumber() + d[i % 2])));
  nieuw.set(N('AP'), ap);
  const staat = origineel.get(N('AS'));
  if (staat !== undefined) nieuw.set(N('AS'), staat);
  nieuw.delete(N('OPS_IconSize')); // the size of the icon of the app
  return true;
}
