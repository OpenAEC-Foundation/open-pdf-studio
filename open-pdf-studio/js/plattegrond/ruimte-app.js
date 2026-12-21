import { isAlleenLezen } from '../pdf/wachtwoord-pdf.js';
import { state, getActiveDocument } from '../core/state.js';
import { createAnnotation, cloneAnnotation } from '../annotations/factory.js';
import { vlakTekst } from '../annotations/measurement.js';
import { beginUndoTransaction, endUndoTransaction, recordAdd, recordModify, recordAnnotationOrder, flushPropertyChange } from '../core/undo-manager.js';
import { bereidRuimteKlikVoor } from './ruimte-bewerken.js';
import { redrawAnnotations, redrawContinuous } from '../annotations/rendering.js';

/** Eén klik, één undo-stap. Het voorbereiden verandert het echte document niet. */
export async function plaatsRuimte(doc, page, punt, geldig = () => true) {
  if (!doc || doc !== getActiveDocument() || isAlleenLezen(doc) || !geldig()) return { ok: false, reason: 'stale' };
  flushPropertyChange();
  const loadId = doc._annotationLoadId, pdf = doc.pdfDoc;
  const schaal = JSON.stringify([doc.measureScale, doc.pageScales, doc.pdfViewports, state.preferences.measureScale]);
  const plan = await bereidRuimteKlikVoor(doc, page, punt, state.preferences.measureScale, createAnnotation, vlakTekst);
  if (doc !== getActiveDocument() || doc._annotationLoadId !== loadId || doc.pdfDoc !== pdf || doc._isLoading || !state.documents.includes(doc) || isAlleenLezen(doc) || !geldig()
    || schaal !== JSON.stringify([doc.measureScale, doc.pageScales, doc.pdfViewports, state.preferences.measureScale])
    || (plan.bron && plan.bron !== JSON.stringify(doc.annotations))) return { ok: false, reason: 'stale' };
  if (!plan.ok) return plan;
  beginUndoTransaction();
  try {
    const bestaand = new Map(doc.annotations.map(a => [a.id, a]));
    for (const a of plan.annotations) {
      const oud = bestaand.get(a.id);
      if (!oud) { doc.annotations.push(a); recordAdd(a); }
      else if (JSON.stringify(oud) !== JSON.stringify(a)) {
        const voor = cloneAnnotation(oud);
        Object.assign(oud, a);
        recordModify(a.id, voor, oud);
      }
    }
    const voor = doc.annotations.map(a => a.id);
    const map = new Map(doc.annotations.map(a => [a.id, a]));
    const na = plan.annotations.map(a => a.id);
    if (JSON.stringify(voor) !== JSON.stringify(na)) {
      doc.annotations.splice(0, doc.annotations.length, ...na.map(id => map.get(id)));
      recordAnnotationOrder(voor, na);
    }
  } finally { endUndoTransaction(); }
  if (doc.viewMode === 'continuous') redrawContinuous(); else redrawAnnotations();
  return plan.result;
}
