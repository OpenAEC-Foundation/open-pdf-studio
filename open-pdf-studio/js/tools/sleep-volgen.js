// Scrollen en zoomen met het wiel tijdens een sleep (#1594).
//
// Een sleep rekent in paginacoordinaten: de plek van de aanwijzer op de
// pagina min de plek waar de sleep begon. Schuift of zoomt de weergave onder
// een stilstaande muis door, dan ligt er een ander punt van de pagina onder de
// aanwijzer, maar er komt geen pointermove. Daarom gaat na elke wijziging van
// de weergave de laatste beweging nog eens door het gewone pad van
// tool-dispatcher.js: zelfde snap, zelfde maten, zelfde ongedaan-stap.

const VELDEN = ['target', 'clientX', 'clientY', 'pageX', 'pageY', 'screenX', 'screenY',
  'pointerId', 'pointerType', 'isPrimary', 'button', 'buttons', 'detail', 'pressure',
  'shiftKey', 'ctrlKey', 'altKey', 'metaKey'];

/**
 * Een beweging om te herhalen: de velden van het event (die staan op het
 * prototype en gaan bij een spread verloren), met eventuele wijzigingen.
 */
export function herhaalEvent(e, wijziging = {}) {
  const uit = { type: 'pointermove', preventDefault() {}, stopPropagation() {} };
  for (const v of VELDEN) uit[v] = e[v];
  return Object.assign(uit, wijziging);
}

/** Houdt de aanwijzer nu iets vast (verplaatsen, een greep, tekenen, een kader)? */
export function gebaarBezig(state) {
  return !!(state.isDragging || state.isResizing || state.isDrawing || state.isRubberBanding);
}

/** Loopt er een gebaar, of een tekening die klik voor klik ontstaat? */
export function volgtAanwijzer(state) {
  return gebaarBezig(state) || !!(state.isDrawingPolyline || state.isDrawingCloudPolyline
    || state.isDrawingSpline || state.isDrawingSplineArrow || state.isDrawingDimension
    || state.measurePoints?.length || state.filledAreaPoints?.length || state.calibrationPoints?.length);
}

/**
 * Koppel het volgen aan de twee manieren waarop de weergave beweegt.
 * @param {object} o
 * @param {(fn: () => void) => void} o.volgViewport  meldt elke getekende viewport
 * @param {() => {zoom:number, offsetX:number, offsetY:number}} o.stand
 * @param {EventTarget|null} o.container  het scrollende element
 * @param {(direct: boolean) => void} o.herhaal  de laatste beweging herhalen;
 *   direct = nog in dit beeldframe (de viewport is net getekend)
 */
export function installeerSleepVolgen({ volgViewport, stand, container, herhaal }) {
  let vorige = { ...stand() };
  volgViewport(() => {
    const nu = stand();
    if (nu.zoom === vorige.zoom && nu.offsetX === vorige.offsetX && nu.offsetY === vorige.offsetY) return;
    // Eerst onthouden: het herhalen tekent opnieuw en meldt zich hier weer.
    vorige = { ...nu };
    herhaal(true);
  });
  container?.addEventListener('scroll', () => herhaal(false), { passive: true });
}

// Scroll per beeldframe sneller naarmate de aanwijzer dichter bij de rand
// komt. Buiten het venster stopt het schuiven, ook bij pointer capture.
export function randStap(punt, begin, einde) {
  if (punt < begin || punt > einde || einde <= begin) return 0;
  const marge = Math.min(32, (einde - begin) / 2);
  if (punt < begin + marge) return -Math.ceil(16 * (1 - (punt - begin) / marge));
  if (punt > einde - marge) return Math.ceil(16 * (1 - (einde - punt) / marge));
  return 0;
}

// De vectorweergave kan vrij pannen. Schuif automatisch alleen tot de bladrand.
export function begrensStap(stap, offset, blad, venster) {
  if (blad <= venster) return 0;
  return stap < 0 ? Math.max(stap, Math.min(0, offset))
    : Math.min(stap, Math.max(0, offset + blad - venster));
}
