// Pages copied from one document into another bring the items their markups
// use (issues 1401/1589), merged on code. Only pdf-lib and pure modules.

import { PDFName, PDFArray, PDFDict, PDFString, PDFHexString } from 'pdf-lib';
import { subsetFor, mergeItems } from './samenvoegen.js';
import { writeItemList } from '../pdf/saver/posten-catalog.js';

const N = (s) => PDFName.of(s);

function* annotationsOf(pages) {
  for (const page of pages || []) {
    const annots = page.node.lookup(N('Annots'));
    if (!(annots instanceof PDFArray)) continue;
    for (let i = 0; i < annots.size(); i++) {
      const dict = annots.lookup(i);
      if (dict instanceof PDFDict) yield dict;
    }
  }
}

function idOf(dict) {
  const v = dict.lookup(N('OPS_Item'));
  return v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : null;
}

/** The item ids the markups on these pages refer to. */
export function usedIds(pages) {
  const ids = new Set();
  for (const dict of annotationsOf(pages)) {
    const id = idOf(dict);
    if (id) ids.add(id);
  }
  return ids;
}

/**
 * Put the items of `sourceList` that these (copied) pages use into
 * `targetList`, and point the markups on the pages at the merged ids.
 * @returns {object|null} the new list, or null when nothing was added
 */
export function mergePageItems(sourceList, pages, targetList) {
  const subset = subsetFor(sourceList, usedIds(pages));
  if (!subset) return null;
  const { list, idMap, added } = mergeItems(targetList, subset);
  for (const dict of annotationsOf(pages)) {
    const next = idMap.get(idOf(dict));
    if (next && next !== idOf(dict)) dict.set(N('OPS_Item'), PDFHexString.fromText(next));
  }
  return added.length || !targetList ? list : null;
}

/**
 * A new document made of pages gets the items those pages use.
 * @param {import('pdf-lib').PDFDocument} outDoc
 * @param {{list: object, pages: object[]}[]} parts  pages of outDoc per source list
 */
export function writeItemsForPages(outDoc, parts) {
  let list = null;
  for (const { list: source, pages } of parts) list = mergePageItems(source, pages, list) || list;
  if (list) writeItemList(outDoc, list);
}
