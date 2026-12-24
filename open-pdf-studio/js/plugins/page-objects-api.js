// The page objects calls of the extension API (readPageObjects,
// removePageObjects, movePageObjects; docs/plugin-page-objects-api.md) on the
// open document. The work on the bytes is in pdf/page-objects.js; the change
// itself goes the way addPdfLinks does: new bytes, reload, one undo step.

import { PDFDocument } from 'pdf-lib';
import { listPageObjects, movePageObjects, removePageObjects, PageObjectsError } from '../pdf/page-objects.js';

const laad = (bytes) => PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
const stale = () => new PageObjectsError('PAGE_OBJECTS_STALE', 'the document changed since the objects were read');

function eisDocument(doc, pageNum) {
  if (!doc?.pdfDoc) throw new Error('No document is open');
  if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > doc.pdfDoc.numPages) {
    throw new PageObjectsError('PAGE_OBJECTS_NO_PAGE', `no page ${pageNum}`);
  }
}

/**
 * @param {object} deps  what the app provides:
 *   activeDocument(), revisionOf(doc), rotationOf(page), bytesOf() (the bytes
 *   of the active document), readOnlyReason(doc) (a message or null),
 *   reloadFromBytes, recordPageStructure
 */
export function maakPageObjectsApi(deps) {
  const bytesVan = () => {
    const bytes = deps.bytesOf();
    if (!bytes) throw new Error('The document bytes are not available');
    return bytes;
  };

  async function read(pageNum, options = {}) {
    const doc = deps.activeDocument();
    eisDocument(doc, pageNum);
    const revision = deps.revisionOf(doc);
    const rotation = deps.rotationOf(pageNum) || 0;
    const pdf = await laad(bytesVan());
    const { objects } = listPageObjects(pdf, pageNum - 1, { extraRotation: rotation, forms: options?.forms !== false });
    return { revision, objects };
  }

  async function edit(pageNum, options, change) {
    const doc = deps.activeDocument();
    eisDocument(doc, pageNum);
    const reason = deps.readOnlyReason(doc);
    if (reason) throw new Error(reason);
    const revision = deps.revisionOf(doc);
    if (options?.revision != null && options.revision !== revision) throw stale();
    const rotation = deps.rotationOf(pageNum) || 0;
    const oldBytes = bytesVan();
    const pdf = await laad(oldBytes);
    const stats = change(pdf, { extraRotation: rotation });
    if (!Object.values(stats).some((n) => n > 0)) return { ...stats, revision };
    const newBytes = new Uint8Array(await pdf.save());
    // The user may have gone on working while the bytes were written.
    if (deps.activeDocument() !== doc || deps.revisionOf(doc) !== revision) throw stale();
    const copy = () => doc.annotations.map((a) => ({ ...a }));
    const oldAnnotations = copy();
    const rotations = { ...doc.pageRotations };
    const page = doc.currentPage;
    const pageMapping = {};
    for (let p = 1; p <= doc.pdfDoc.numPages; p++) pageMapping[p] = p;
    const newAnnotations = copy();
    const inModel = await deps.reloadFromBytes(newBytes, newAnnotations, { ...rotations }, page, { pageMapping });
    deps.recordPageStructure(oldBytes, oldAnnotations, rotations, page, newBytes, inModel || newAnnotations, { ...rotations }, page);
    return { ...stats, revision: deps.revisionOf(doc) };
  }

  return {
    read,
    async remove(pageNum, selection, options) {
      const { paths, subpaths, texts, forms, revision } = await edit(pageNum, options, (pdf, o) => removePageObjects(pdf, pageNum - 1, selection, o));
      return { paths, subpaths, texts, forms, revision };
    },
    move: (pageNum, moves, options) => edit(pageNum, options, (pdf, o) => movePageObjects(pdf, pageNum - 1, moves, o)),
  };
}
