// Lettergrootte van een tekstvak of callout in het lint (#1370).
//
// Het veld rekent in punten, zoals het eigenschappenpaneel en de PDF zelf
// (/DA, /DS). Wie een teksthoogte op papier zoekt, ziet in de titel van het
// veld de lettergrootte in mm (1 pt = 25,4 / 72 mm). Dat is de grootte van
// het lettertype (de em), niet de hoogte van een hoofdletter.
//
// Puur: geen app-imports, zodat het node-testbaar is.

/** De keuzes in de uitklaplijst, in punten. */
export const LETTERGROOTTES = Object.freeze([6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72]);

const MM_PER_PT = 25.4 / 72;

/**
 * Een lettergrootte in punten als mm op papier, op één decimaal.
 * @param {number} pt
 * @returns {number|null} bv. 2.8 voor 8 pt; null zonder bruikbare grootte
 */
export function lettergrootteInMm(pt) {
  const n = Number(pt);
  if (pt === null || pt === '' || !Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * MM_PER_PT * 10) / 10;
}
