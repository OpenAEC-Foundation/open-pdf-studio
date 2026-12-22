// Prices must not leave the document unnoticed: an IFCX file takes them along
// only when asked. What counts as sensitive (price, amount, confidential
// columns and everything calculated from them) is decided by the rules of
// "Save copy without prices" (posten/zonder-prijzen.js), not by a second list.
//
// Only pdf-lib and pure modules.

import { PDFDict, PDFName, PDFString, PDFHexString, PDFStream } from 'pdf-lib';
import { listWithoutPrices, overridesWithoutPrices, sensitiveNames } from '../posten/zonder-prijzen.js';
import { isNewerList } from '../posten/model.js';
import { readItemList } from './saver/posten-catalog.js';

/** Does the item list hold a price or a confidential column? */
export function lijstHeeftPrijzen(lijst) {
  if (!lijst) return false;
  // What a newer version stores is unknown: assume the worst.
  return isNewerList(lijst)
    || (lijst.items || []).some((i) => Number.isFinite(i.price))
    || (lijst.columns || []).some((c) => c.confidential);
}

const overrideGevoelig = (o, geheim) => !!o
  && (Number.isFinite(o.price) || Object.keys(o.fields || {}).some((k) => geheim.has(k)));

const tabelGevoelig = (kolommen, geheim) => Array.isArray(kolommen) && kolommen.some((k) => k === 'itemPrice'
  || k === 'itemAmount' || (String(k).startsWith('col_') && geheim.has(String(k).slice(4))));

/** The item list, an override or a placed schedule in the model holds prices. */
export function documentHeeftPrijzen(lijst, annotaties) {
  if (lijstHeeftPrijzen(lijst)) return true;
  const geheim = sensitiveNames(lijst);
  return (annotaties || []).some((a) => overrideGevoelig(a.itemOverrides, geheim) || tabelGevoelig(a.columnKeys, geheim));
}

/** The same for the file, which also has the pages whose markups were not read. */
export function pdfHeeftPrijzen(pdfDoc) {
  const lijst = readItemList(pdfDoc);
  if (lijstHeeftPrijzen(lijst)) return true;
  const geheim = sensitiveNames(lijst);
  const json = (dict, naam) => {
    const v = dict.lookup(PDFName.of(naam));
    if (!(v instanceof PDFString || v instanceof PDFHexString)) return null;
    try { return JSON.parse(v.decodeText()); } catch { return null; }
  };
  return pdfDoc.context.enumerateIndirectObjects().some(([, o]) => {
    const dict = o instanceof PDFStream ? o.dict : o;
    return dict instanceof PDFDict
      && (overrideGevoelig(json(dict, 'OPS_ItemOverrides'), geheim)
        || tabelGevoelig(json(dict, 'OPS_ScheduleTable')?.columnKeys, geheim));
  });
}

/**
 * The item list and the markups as they may leave without prices. A list of a
 * newer version is left out as a whole (`weggelaten`).
 */
export function zonderPrijzenVoorExport(lijst, annotaties) {
  const nieuwer = !!lijst && isNewerList(lijst);
  const geheim = sensitiveNames(lijst);
  const kolommen = lijst?.columns || [];
  return {
    lijst: !lijst || nieuwer ? null : listWithoutPrices(lijst),
    weggelaten: nieuwer,
    annotaties: (annotaties || []).map((a) => (a.itemOverrides
      ? { ...a, itemOverrides: overridesWithoutPrices(a.itemOverrides, geheim, kolommen) ?? undefined }
      : a)),
  };
}
