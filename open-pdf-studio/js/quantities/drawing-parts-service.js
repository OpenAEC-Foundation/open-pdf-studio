// The app side of counting parts in the drawing (#1341, drawing-parts.js):
// the current file, the marks on the page and counts from the result.
import { PDFDocument } from 'pdf-lib';
import { getActiveDocument, getPageRotation } from '../core/state.js';
import { beginUndoTransaction, endUndoTransaction, recordAdd, recordModify, recordDelete } from '../core/undo-manager.js';
import { createAnnotation } from '../annotations/factory.js';
import { redrawAnnotations, redrawContinuous } from '../annotations/rendering.js';
import { applyAnnotationBatch } from '../plugins/annotation-batch.js';
import { isLayerLocked, layerForNewAnnotation } from '../annotations/annotatie-lagen.js';
import { countCategories } from '../solid/stores/countStore.js';
import { planSymbolCounts } from '../search/symbol-matcher.js';
import { countDrawingParts } from './drawing-parts.js';
import { setPartHighlight } from './part-highlight.js';

const redraw = () => (getActiveDocument()?.viewMode === 'continuous' ? redrawContinuous() : redrawAnnotations());

/** Start with the active document; every later call checks it is still the same. */
export function openDrawingParts() {
  const doc = getActiveDocument();
  if (!doc?.pdfDoc) throw new Error('DOCUMENT_CHANGED');
  const pdfDoc = doc.pdfDoc, pageCount = pdfDoc.numPages;
  const rotations = Array.from({ length: pageCount }, (_, i) => getPageRotation(i + 1));
  const check = () => {
    if (getActiveDocument() !== doc || doc.pdfDoc !== pdfDoc || rotations.some((r, i) => getPageRotation(i + 1) !== r)) throw new Error('DOCUMENT_CHANGED');
  };
  return {
    pageCount,
    /** Count on these pages; onProgress(fraction); signal stops between pages. */
    async count(pages, { signal, onProgress } = {}) {
      check();
      const [pm, loader] = await Promise.all([import('../pdf/page-manager.js'), import('../pdf/loader.js')]);
      const bytes = await loader.getCachedPdfBytes(pm.getCacheKey());
      check();
      const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
      let done = 0;
      const result = await countDrawingParts(pdf, pages, {
        rotationOf: (page) => rotations[page - 1],
        pause: async () => {
          onProgress?.(done++ / pages.length);
          await new Promise((resolve) => setTimeout(resolve));
          if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
          check();
        },
      });
      check();
      return result;
    },
    /** Mark all places of a row and bring one of them into view. */
    async show(row, focus = 0, { scroll = true } = {}) {
      check();
      setPartHighlight({ documentId: doc.id, places: row.places, focus });
      if (!scroll) { redraw(); return; }
      const place = row.places[focus];
      const [{ goToPage }, { scrollToAnnotation }] = await Promise.all([import('../pdf/renderer.js'), import('../ui/panels/annotations-list.js')]);
      if (place.page !== doc.currentPage) {
        await goToPage(place.page);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      check();
      scrollToAnnotation({ type: 'box', page: place.page, ...place.bounds });
      redraw();
    },
    clear() {
      setPartHighlight(null);
      if (getActiveDocument()) redraw();
    },
    /** One count marker on every place, one undo step. */
    async placeCounts(row, categoryId) {
      check();
      const { ensureAnnotationsForPage, isPdfAReadOnly } = await import('../pdf/loader.js');
      if (isPdfAReadOnly() || isLayerLocked(doc, { layer: layerForNewAnnotation(doc) })) throw new Error('READ_ONLY');
      for (const page of new Set(row.places.map((p) => p.page))) { await ensureAnnotationsForPage(page, doc); check(); }
      const category = countCategories().find((c) => c.id === categoryId);
      if (!category) throw new Error('CATEGORY_REQUIRED');
      const annotations = planSymbolCounts(row.places.map((p) => ({ id: crypto.randomUUID(), ...p })), doc.annotations, category);
      applyAnnotationBatch(doc, annotations.map((annotation) => ({ op: 'create', annotation })), {
        createAnnotation, beginUndoTransaction, endUndoTransaction, recordAdd, recordModify, recordDelete, redraw,
      });
      return { created: annotations.length, skipped: row.places.length - annotations.length };
    },
  };
}
