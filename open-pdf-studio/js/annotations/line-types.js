// Eén tabel met de lijntypes (streeppatronen) van de app. Scherm
// (rendering/decorations.js), inktpen (pressure-ink.js), opslaan
// (saver/appearance-vectors.js, /BS /D en de appearance), laden
// (loader/pdf-helpers.js) en de keuzelijsten lezen allemaal hieruit.
//
// Patroon = streep- en gatlengtes in punten, zoals ze op het scherm bij
// schaal 1 en in het PDF-bestand staan. Ze schalen NIET mee met de lijndikte:
// dat deden de bestaande types ook niet, en de nieuwe volgen dat, zodat bij
// lijndikte 1 en bij elke andere dikte hetzelfde patroon staat. Een geïmporteerd
// patroon dat afwijkt van een type blijft als exacte PDF-lengtes behouden
// (preserveDashPattern), ook als een benaderende classificatie een type herkent.
//
// 'groep: basis' zijn de types van vóór deze tabel (id, patroon en uiterlijk
// mogen nooit veranderen); 'extra' zijn de latere toevoegingen.
// Geen imports: ook de laadkant en node-tests gebruiken dit bestand.

export const LIJNTYPEN = Object.freeze([
  { id: 'solid', patroon: null, i18n: 'solid', groep: 'basis' },
  { id: 'dashed', patroon: Object.freeze([3, 4]), i18n: 'dashed', groep: 'basis' },
  { id: 'dotted', patroon: Object.freeze([2, 4]), i18n: 'dotted', groep: 'basis' },
  { id: 'dash-dot', patroon: Object.freeze([10, 8, 2, 8]), i18n: 'dashDot', groep: 'basis' },
  { id: 'dash-dot-dot', patroon: Object.freeze([10, 8, 2, 8, 2, 8]), i18n: 'dashDotDot', groep: 'basis' },
  { id: 'long-dash', patroon: Object.freeze([20, 10]), i18n: 'longDash', groep: 'basis' },
  { id: 'long-dash-dot', patroon: Object.freeze([20, 10, 2, 10]), i18n: 'longDashDot', groep: 'basis' },
  { id: 'long-dash-dot-dot', patroon: Object.freeze([20, 10, 2, 10, 2, 10]), i18n: 'longDashDotDot', groep: 'basis' },
  // Uit een aangeleverd bestand met de gewenste lijntypes (#1392, #1461).
  { id: 'dash-2-2', patroon: Object.freeze([2, 2]), i18n: 'dash2x2', groep: 'extra' },
  { id: 'dash-3-3', patroon: Object.freeze([3, 3]), i18n: 'dash3x3', groep: 'extra' },
  { id: 'dash-4-4', patroon: Object.freeze([4, 4]), i18n: 'dash4x4', groep: 'extra' },
  { id: 'dash-4-3-2-3', patroon: Object.freeze([4, 3, 2, 3]), i18n: 'dash4x3x2x3', groep: 'extra' },
  { id: 'dash-4-3-16-3', patroon: Object.freeze([4, 3, 16, 3]), i18n: 'dash4x3x16x3', groep: 'extra' },
  { id: 'dash-8-4-4-4', patroon: Object.freeze([8, 4, 4, 4]), i18n: 'dash8x4x4x4', groep: 'extra' },
]);

const PER_ID = new Map(LIJNTYPEN.map((t) => [t.id, t]));

/** Het lijntype met dit id, of undefined. */
export function lijntype(id) {
  return PER_ID.get(id);
}

/** Is dit een van de extra lijntypes (die in een eigen sleutel worden bijgehouden)? */
export function isExtraLijntype(id) {
  return PER_ID.get(id)?.groep === 'extra';
}

/** Kopie van het streeppatroon van een lijntype, of null (doorgetrokken of onbekend). */
export function streepPatroon(id) {
  const p = PER_ID.get(id)?.patroon || importedDashPattern(id);
  return p ? p.slice() : null;
}

/** Streepoperator-tekst voor een canvas: een array (leeg = doorgetrokken). */
export function canvasStreep(id) {
  return streepPatroon(id) || [];
}

/** Het patroon van de oudere stijlen, per id (de vorm die de laadkant al had). */
export function basisPatronen() {
  const uit = {};
  for (const t of LIJNTYPEN) if (t.patroon && t.groep === 'basis') uit[t.id] = t.patroon.slice();
  return uit;
}

const TOLERANTIE = 0.05;

function gelijk(d, p, deler = 1) {
  return d.length === p.length && p.every((v, i) => Number.isFinite(d[i]) && Math.abs(d[i] / deler - v) <= TOLERANTIE);
}

/**
 * Het EXTRA lijntype waar dit patroon bij hoort, of null.
 * Eerst letterlijk (binnen een kleine tolerantie), daarna gedeeld door de
 * lijndikte voor schrijvers die het patroon met de dikte vermenigvuldigen.
 * [2 2] hoort niet in deze zoektocht: dat patroon schreven oudere versies
 * van de app als 'dotted'; het nieuwe type [2 2] komt terug via de eigen
 * sleutel (zie lijntypeUitSleutel), anders blijft het gestippeld.
 * @param {number[]} d  /BS /D als getallen
 * @param {number} [breedte]  /BS /W
 */
export function extraLijntypeUitStreep(d, breedte) {
  if (!Array.isArray(d) || d.length < 2) return null;
  const kandidaten = LIJNTYPEN.filter((t) => t.groep === 'extra' && t.id !== 'dash-2-2');
  for (const t of kandidaten) if (gelijk(d, t.patroon)) return t.id;
  if (Number.isFinite(breedte) && breedte > 0 && Math.abs(breedte - 1) > 1e-9) {
    for (const t of kandidaten) if (gelijk(d, t.patroon, breedte)) return t.id;
  }
  return null;
}

/** Het extra lijntype uit de eigen sleutel, als /D er ook echt bij past; anders null. */
export function lijntypeUitSleutel(naam, d) {
  const t = PER_ID.get(naam);
  if (!t || t.groep !== 'extra' || !Array.isArray(d)) return null;
  return gelijk(d, t.patroon) ? t.id : null;
}

/** [2 2] zoals oudere versies het voor 'dotted' schreven (binnen de tolerantie). */
export function isOudGestippeld(d) {
  return Array.isArray(d) && gelijk(d, [2, 2]);
}

// Imported PDF patterns are values, not additions to the fixed style menu.
// Keep them in the existing serializable style property so copying, undo,
// presets, Canvas and PDF appearances all use the same exact array.
const IMPORTED_DASH_PREFIX = 'pdf-dash:';
function validDashPattern(d) {
  return Array.isArray(d) && d.length > 0
    && d.every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0)
    && d.some(v => v > 0) && Number.isFinite(d.reduce((a, b) => a + b, 0));
}
export function importedDashPattern(style) {
  if (typeof style !== 'string' || !style.startsWith(IMPORTED_DASH_PREFIX)) return null;
  try {
    const d = JSON.parse(style.slice(IMPORTED_DASH_PREFIX.length));
    return validDashPattern(d) ? d : null;
  } catch { return null; }
}

/** Retain a named style only when it draws the literal PDF lengths. */
export function preserveDashPattern(d, suggestedStyle) {
  if (!validDashPattern(d)) return suggestedStyle;
  const known = PER_ID.get(suggestedStyle)?.patroon;
  if (known?.length === d.length && known.every((v, i) => v === d[i])) return suggestedStyle;
  return IMPORTED_DASH_PREFIX + JSON.stringify(d);
}
