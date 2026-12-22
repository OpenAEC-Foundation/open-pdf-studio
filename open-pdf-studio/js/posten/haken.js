// The places where the rest of the app touches the item list. The functions are
// filled in by posten/app.js, which loads only when a document has items or
// the user opens them; until then every hook is absent. Kept tiny: this module
// is part of the start-up chunk.
import { createSignal } from 'solid-js';

export const haken = {};

/** Load the item list support (idempotent). */
export function laadPostenApp() {
  return import('./app.js');
}

// Schedules read this, so they follow when the support or a list arrives.
const [staatVersie, setStaatVersie] = createSignal(0);
export { staatVersie };
export function meldStaat() {
  setStaatVersie(staatVersie() + 1);
}
