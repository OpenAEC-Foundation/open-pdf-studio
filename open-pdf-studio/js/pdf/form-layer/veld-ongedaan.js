// Ongedaan maken van formulierwaarden (#1442).
//
// Een bevestigde wijziging van een formulierveld (bij verlaten van het veld,
// niet per toetsaanslag) wordt één stap in de geschiedenis van het document,
// net als een annotatiewijziging. De stap bewaart de waarde ervoor en erna;
// ongedaan maken en opnieuw zetten die waarde terug in de annotatieopslag
// van PDF.js én in het zichtbare invoervak. De zichtbare kant zit in
// form-layer.js (`zetVeldToepasser`), zodat deze module zonder DOM te toetsen
// is. Het document wordt door de geschiedenis zelf als gewijzigd of
// ongewijzigd gemarkeerd (undo-manager.js, syncModifiedState).

import { execute, registerUndoHandler } from '../../core/undo-manager.js';

export const VELD_STAP = 'formField';

let toepasser = null;

/** form-layer.js meldt hier hoe een waarde in opslag en invoervak terugkomt. */
export function zetVeldToepasser(fn) {
  toepasser = typeof fn === 'function' ? fn : null;
}

const gelijk = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Leg een bevestigde wijziging vast.
 * @param {{ annotationId: string, fieldName: string, oldValue: unknown, newValue: unknown }} stap
 * @returns {boolean} `false` als de waarde niet veranderde.
 */
export function recordVeldWijziging({ annotationId, fieldName, oldValue, newValue }) {
  if (gelijk(oldValue, newValue)) return false;
  execute({ type: VELD_STAP, annotationId, fieldName, oldValue, newValue });
  return true;
}

/**
 * Zet een waarde terug in de annotatieopslag van alle widgets van dit veld
 * (een veld met meer widgets deelt zijn waarde) en laat `toon(id, waarde)` het
 * zichtbare invoervak bijwerken.
 */
export function pasVeldWaardeToe({ opslag, veldNamen, annotationId, fieldName, waarde, toon }) {
  const ids = new Set([annotationId]);
  if (fieldName) for (const [id, naam] of veldNamen) if (naam === fieldName) ids.add(id);
  for (const id of ids) {
    try { opslag?.setValue(id, { value: waarde }); } catch { /* opslag al weg */ }
    toon?.(id, waarde);
  }
}

registerUndoHandler(VELD_STAP, {
  undo: (cmd) => toepasser?.(cmd.annotationId, cmd.fieldName, cmd.oldValue),
  redo: (cmd) => toepasser?.(cmd.annotationId, cmd.fieldName, cmd.newValue),
});
