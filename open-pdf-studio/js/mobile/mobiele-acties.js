// Het ene menu van de mobiele weergave (#1504), in groepen. Tot dan stonden de
// functies verdeeld over de lade (☰) en een menu "Meer" (⋮, #953), deels
// dubbel.
//
// Elk item heeft een eigen handler in MobileApp.jsx en een label
// ("naamruimte:sleutel") in elke taal; mobiele-acties.test.mjs bewaakt beide.
// Wanneer een item uit staat, is puur en ook daar getest.

const groep = (id, label, acties) => Object.freeze({
  id, label, acties: Object.freeze(acties.map(([a, l]) => Object.freeze({ id: a, label: l }))),
});

export const MOBIELE_GROEPEN = Object.freeze([
  groep('file', 'ribbon:tabs.file', [
    ['open', 'common:open'],
    ['save', 'common:save'],
    ['saveAs', 'common:saveAs'],
    ['share', 'common:share.share'],
    ['print', 'common:print'],
    ['scanDocument', 'common:mobileMore.scanDocument'],
  ]),
  groep('insert', 'ribbon:organize.insert', [
    ['text', 'ribbon:home.addText'],
    ['comment', 'ribbon:comment.note'],
    ['signature', 'ribbon:comment.signature'],
    ['insertImage', 'common:mobileMore.insertImage'],
    ['takePhoto', 'common:mobileMore.takePhoto'],
    // Een hyperlink invoegen (#953): uit de tekstselectie of een getrokken vak.
    ['insertLink', 'common:mobileMore.insertLink'],
  ]),
  groep('markup', 'preferences:tabs.markup', [
    ['markup', 'common:mobileMore.drawMarkup'],
    ['copyMarkup', 'common:mobileMore.copyMarkup'],
    ['pasteMarkup', 'common:mobileMore.pasteMarkup'],
    ['deleteMarkup', 'common:mobileMore.deleteMarkup'],
  ]),
  groep('view', 'ribbon:tabs.view', [
    ['find', 'common:find'],
    ['pageOverview', 'properties:leftPanel.thumbnails'],
    ['outline', 'properties:leftPanel.bookmarks'],
    ['viewMode', 'ribbon:view.continuous'],
    ['rotateLeft', 'ribbon:home.rotateLeft'],
    ['rotateRight', 'ribbon:home.rotateRight'],
    ['fullscreen', 'ribbon:view.fullscreen'],
    ['darkMode', 'ribbon:theme.dark'],
  ]),
]);

export const MOBIELE_ACTIES = Object.freeze(MOBIELE_GROEPEN.flatMap((g) => g.acties));

/** Acties die ook zonder open document iets doen. */
const ZONDER_DOCUMENT = new Set(['open', 'scanDocument', 'darkMode']);
/** Acties die het document wijzigen: uit bij een alleen-lezen (PDF/A) document. */
const WIJZIGT = new Set([
  'text', 'comment', 'signature', 'insertImage', 'takePhoto', 'insertLink',
  'markup', 'pasteMarkup', 'deleteMarkup', 'rotateLeft', 'rotateRight',
]);

/** De geselecteerde markeringen van een document (meervoudig of enkel). */
export function geselecteerdeMarkeringen(doc) {
  if (!doc) return [];
  const veel = Array.isArray(doc.selectedAnnotations) ? doc.selectedAnnotations.filter(Boolean) : [];
  if (veel.length > 0) return veel;
  return doc.selectedAnnotation ? [doc.selectedAnnotation] : [];
}

/** Staat er iets op het interne klembord voor markeringen? */
export function heeftKlembord(state) {
  return !!(state?.clipboardAnnotations?.length || state?.clipboardAnnotation);
}

/**
 * Staat een actie uit?
 * @param {string} id
 * @param {{ doc: object|null, state: object, alleenLezen?: boolean }} o
 */
export function actieUit(id, { doc, state, alleenLezen = false }) {
  if (ZONDER_DOCUMENT.has(id)) return false;
  if (!doc?.pdfDoc) return true;
  if (alleenLezen && WIJZIGT.has(id)) return true;
  if (id === 'copyMarkup') return geselecteerdeMarkeringen(doc).length === 0;
  if (id === 'deleteMarkup') {
    const sel = geselecteerdeMarkeringen(doc);
    return sel.length === 0 || sel.every((a) => a.locked);
  }
  if (id === 'pasteMarkup') return !heeftKlembord(state);
  return false;
}
