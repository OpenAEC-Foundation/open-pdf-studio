// The item list in the file (issues 1401/1589): one stream in the catalog,
// /OPS_Items, JSON with a version. Only written when the document has items or
// columns; an unchanged list keeps its object, so an incremental save adds
// nothing. A list of a newer version goes back exactly as it was read.
//
// Only pdf-lib and pure modules: testable in node.

import { PDFName, PDFRef, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { parseList, serializeList, hasListContent, MAX_LIST_CHARS } from '../../posten/model.js';

export const ITEMS_KEY = 'OPS_Items';
const N = () => PDFName.of(ITEMS_KEY);

/** The stored text, or null when there is none or it cannot be read. */
export function readItemsText(pdfDocLib) {
  try {
    const obj = pdfDocLib.context.lookup(pdfDocLib.catalog.get(N()));
    if (!obj) return null;
    let bytes = null;
    if (obj instanceof PDFRawStream) bytes = decodePDFRawStream(obj).decode();
    else if (typeof obj.getUnencodedContents === 'function') bytes = obj.getUnencodedContents();
    else if (typeof obj.getContents === 'function') bytes = obj.getContents();
    if (!bytes || bytes.length > MAX_LIST_CHARS) return null;
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return null;
  }
}

/** The list of a document, or null when the file has none that can be read. */
export function readItemList(pdfDocLib) {
  const text = readItemsText(pdfDocLib);
  return text == null ? null : parseList(text);
}

/**
 * Write the list of the model. `undefined` means: not read into the model, so
 * the file is left as it is.
 */
export function writeItemList(pdfDocLib, list) {
  if (list === undefined || list === null) return;
  const catalog = pdfDocLib.catalog;
  const current = catalog.get(N());
  if (!hasListContent(list)) {
    if (current !== undefined) catalog.delete(N());
    return;
  }
  const text = serializeList(list);
  if (current !== undefined && readItemsText(pdfDocLib) === text) return;
  const stream = pdfDocLib.context.flateStream(new TextEncoder().encode(text));
  if (current instanceof PDFRef) pdfDocLib.context.assign(current, stream);
  else catalog.set(N(), pdfDocLib.context.register(stream));
}
