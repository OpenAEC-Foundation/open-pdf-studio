import { createStore, produce, unwrap } from 'solid-js/store';
import { recordModify } from '../../core/undo-manager.js';
import { cloneAnnotation } from '../../annotations/factory.js';
import { notitieVeld, notitieVan } from '../../pdf/loader/annotatie-opmerking.js';

// Store: array of open popup entries
// Each entry: { annotationId, annotation, textSnapshot }
const [popups, setPopups] = createStore([]);

export function openStickyPopup(annotation) {
  if (!annotation) return;

  // Don't open duplicate
  const existing = popups.find(p => p.annotationId === annotation.id);
  if (existing) return;

  annotation.popupOpen = true;

  setPopups(produce(list => {
    list.push({
      annotationId: annotation.id,
      annotation,
      textSnapshot: notitieVan(annotation)
    });
  }));
}

export function closeStickyPopup(annotationId) {
  const entry = popups.find(p => p.annotationId === annotationId);
  if (!entry) return;

  const ann = entry.annotation;
  ann.popupOpen = false;

  // Record undo if text changed
  if (notitieVan(ann) !== entry.textSnapshot) {
    const oldClone = cloneAnnotation(ann);
    oldClone[notitieVeld(ann.type)] = entry.textSnapshot;
    recordModify(ann.id, oldClone, ann);
  }

  setPopups(produce(list => {
    const idx = list.findIndex(p => p.annotationId === annotationId);
    if (idx !== -1) list.splice(idx, 1);
  }));
}

export function updatePopupText(annotationId, text) {
  const entry = popups.find(p => p.annotationId === annotationId);
  if (!entry) return;
  // Het veld dat de saver bewaart (#1322): bij tekenobjecten `subject`.
  const veld = notitieVeld(entry.annotation.type);
  entry.annotation[veld] = text;
  // Een oude notitie in `text` is nu vervangen door het bewaarde veld.
  if (veld === 'subject' && entry.annotation.text) delete entry.annotation.text;
  entry.annotation.modifiedAt = new Date().toISOString();
}

export function updatePopupPosition(annotationId, x, y) {
  const entry = popups.find(p => p.annotationId === annotationId);
  if (!entry) return;
  entry.annotation.popupX = x;
  entry.annotation.popupY = y;
}

export function closeAllPopups() {
  // Close each popup, recording undo for changed text
  for (const entry of [...popups]) {
    closeStickyPopup(entry.annotationId);
  }
}

export function getOpenPopups() {
  return popups;
}

// Deletion already records the annotation's current text in its undo snapshot.
// Discard orphaned editors without recording another edit against a deleted
// annotation. Identity matters: undo may restore a new object with the same id.
export function pruneStickyPopups(annotations) {
  const live = new Set(annotations.map(annotation => unwrap(annotation)));
  const stale = popups.filter(entry => !live.has(unwrap(entry.annotation)));
  if (stale.length === 0) return;
  for (const entry of stale) entry.annotation.popupOpen = false;
  setPopups(popups.filter(entry => live.has(unwrap(entry.annotation))));
}
