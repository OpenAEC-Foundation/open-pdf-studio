// Ongedaan maken en opnieuw voor de aantekeningen van een boek. Elke stap is
// een momentopname van de hele lijst (een boek heeft hooguit honderden
// aantekeningen), zodat elke wijziging, ook samengestelde, in één keer terug
// kan. "Gewijzigd" betekent: de lijst wijkt af van wat er is opgeslagen; wie
// alles ongedaan maakt tot het opgeslagen punt, is dus niet gewijzigd.
//
// Puur: geen DOM.

import { kopieer } from './epub-annot-formaat.js';

/**
 * @param {object[]} begin  de aantekeningen bij het openen (of na laden)
 * @param {{ max?: number }} [opties]
 */
export function maakGeschiedenis(begin, { max = 200 } = {}) {
  let stappen = [kopieer(begin)];
  let nu = 0;
  let opgeslagen = 0; // index van de opgeslagen stand; -1 als die niet meer in de lijst zit

  return {
    /** De huidige lijst (een kopie). */
    huidig: () => kopieer(stappen[nu]),
    /** Leg de nieuwe lijst vast als een stap; wat nog "opnieuw" kon, vervalt. */
    registreer(lijst) {
      stappen = stappen.slice(0, nu + 1);
      if (opgeslagen > nu) opgeslagen = -1;
      stappen.push(kopieer(lijst));
      nu = stappen.length - 1;
      if (stappen.length > max) {
        const teveel = stappen.length - max;
        stappen = stappen.slice(teveel);
        nu -= teveel;
        opgeslagen = opgeslagen >= teveel ? opgeslagen - teveel : -1;
      }
    },
    kanUndo: () => nu > 0,
    kanRedo: () => nu < stappen.length - 1,
    /** Eén stap terug; null als er niets meer is. */
    undo() { if (nu === 0) return null; nu--; return kopieer(stappen[nu]); },
    redo() { if (nu >= stappen.length - 1) return null; nu++; return kopieer(stappen[nu]); },
    isGewijzigd: () => opgeslagen !== nu,
    markeerOpgeslagen() { opgeslagen = nu; },
  };
}
