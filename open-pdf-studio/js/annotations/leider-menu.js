// The right-click items "Add Leader", "Remove Leader" and "Leader Side" for a
// text box or callout (#1394, #1422): the app side of leider-bewerken.js.
// Each choice is one undo step on the same object (commitAnnotationMutation).

import { getActiveDocument } from '../core/state.js';
import { commitAnnotationMutation } from './mutations.js';
import { voegLeiderToe, verwijderLeider, leiderOmTeVerwijderen, zetLeiderZijde } from './leider-bewerken.js';
import { paginaViewport } from '../pdf/pagina-viewport.js';

/** The page of an annotation in app space, or null when it cannot be read. */
async function paginaMaat(doc, ann) {
  try {
    const page = await doc?.pdfDoc?.getPage(ann.page);
    if (!page) return null;
    const vp = paginaViewport(page, { scale: 1 });
    return { width: vp.width, height: vp.height };
  } catch (_) {
    return null;
  }
}

function nieuwId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 11);
}

/** Add a leader on the side of the click. Returns what happened, or null. */
export async function leiderToevoegenOpKlik(ann, klik) {
  const doc = getActiveDocument();
  const pagina = await paginaMaat(doc, ann);
  const punt = klik && Number.isFinite(klik.x) ? klik : { x: ann.x + (ann.width || 150), y: ann.y };
  let uitkomst = null;
  commitAnnotationMutation(ann, (a) => { uitkomst = voegLeiderToe(a, punt, pagina, nieuwId()); });
  return uitkomst;
}

/** Remove the leader under the click (or the only one). Returns what happened, or null. */
export function leiderVerwijderenOpKlik(ann, klik, tol) {
  const doel = leiderOmTeVerwijderen(ann, klik?.x, klik?.y, tol);
  if (!doel) return null;
  let uitkomst = null;
  commitAnnotationMutation(ann, (a) => { uitkomst = verwijderLeider(a, doel); });
  return uitkomst;
}

/** Choose the side the leader of a callout leaves from. */
export function leiderZijdeKiezen(ann, zijde) {
  commitAnnotationMutation(ann, (a) => { zetLeiderZijde(a, zijde); });
}
