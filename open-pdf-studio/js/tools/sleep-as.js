// Shift tijdens het verplaatsen (#1634): alleen langs de overheersende as.
//
// "Horizontaal" en "verticaal" gelden zoals de gebruiker ze op het SCHERM
// ziet. Bij een gedraaide weergave (#200) is dat op de pagina een andere as,
// dus de verplaatsing gaat eerst naar de weergave en daarna terug.
//
// Puur: de aanroeper geeft de omrekening van de weergave mee.

const zelfde = (x, y) => ({ x, y });

/**
 * De verplaatsing (dx, dy) in paginaruimte, beperkt tot de as met de grootste
 * uitslag op het scherm. De andere as is precies 0, ook na het terugrekenen,
 * zodat de vorm daar niet verschuift. De as wordt bij elke beweging opnieuw
 * gekozen: tijdens het slepen kan hij dus wisselen.
 *
 * @param {number} dx
 * @param {number} dy
 * @param {(dx:number, dy:number) => {x:number,y:number}} [naarWeergave]
 * @param {(dx:number, dy:number) => {x:number,y:number}} [naarPagina]
 * @returns {{dx:number, dy:number}}
 */
export function rechteVerplaatsing(dx, dy, naarWeergave = zelfde, naarPagina = zelfde) {
  const s = naarWeergave(dx, dy);
  const p = Math.abs(s.x) >= Math.abs(s.y) ? naarPagina(s.x, 0) : naarPagina(0, s.y);
  // `+ 0` maakt van -0 een gewone 0.
  return { dx: p.x + 0, dy: p.y + 0 };
}

/** Grepen die de hele vorm verplaatsen in plaats van hem te vervormen. */
export const VERPLAATS_GREPEN = Object.freeze(['rect_center', 'circle_center', 'line_mid', 'callout_move', 'label_move']);

// Een label verplaatsen is geen verplaatsing van de vorm: Shift laat het vrij.
const _HELE_VORM = new Set(VERPLAATS_GREPEN.filter((g) => g !== 'label_move'));

/** Verplaatst deze greep de hele vorm? */
export function verplaatstHeleVorm(greep) {
  return _HELE_VORM.has(greep);
}
