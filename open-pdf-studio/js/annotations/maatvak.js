// The size box next to a selected shape (BoxSizeOverlay.jsx): where it stands
// and how its numbers read (#1614). Pure, so it is tested without a screen.
import { MM_PER_UNIT } from './scale-from-measurement.js';
import { roundingStep } from './measurement-rounding.js';
import { standaardDecimalen, geldigeDecimalen } from '../core/maat-opmaak.js';
import { toontVoetInch, formatVoetInch, lengteNotatie, leesLengte } from '../core/voet-inch.js';
import { toonGetal } from '../core/getal-invoer.js';

export const MAATVAK_HOEKEN = Object.freeze(['tr', 'br', 'bl', 'tl']);
export const MAATVAK_EENHEDEN = Object.freeze(['mm', 'cm', 'm', 'in', 'ft']);
const AFSTAND = 10;
const MARGE = 8;

export function volgendeHoek(hoek) {
  return MAATVAK_HOEKEN[(MAATVAK_HOEKEN.indexOf(hoek) + 1) % MAATVAK_HOEKEN.length];
}

/** The stored place: a corner of the shape and how far the box was dragged from it. */
export function leesPlaats(voorkeur) {
  const getal = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return {
    hoek: MAATVAK_HOEKEN.includes(voorkeur?.hoek) ? voorkeur.hoek : 'tr',
    dx: getal(voorkeur?.dx), dy: getal(voorkeur?.dy),
  };
}

/**
 * Top left of the box in screen pixels. `vorm` is the shape on the screen
 * { left, top, width, height }, `vak` the size of the box; the box always
 * stays inside the window.
 */
export function maatvakPlek(vorm, vak, plaats, venster) {
  const rechts = plaats.hoek === 'tr' || plaats.hoek === 'br';
  const onder = plaats.hoek === 'br' || plaats.hoek === 'bl';
  const x = (rechts ? vorm.left + vorm.width + AFSTAND : vorm.left - AFSTAND - vak.width) + plaats.dx;
  const y = (onder ? vorm.top + vorm.height - vak.height : vorm.top) + plaats.dy;
  const klem = (v, max) => Math.max(MARGE, Math.min(v, Math.max(MARGE, max)));
  return {
    x: klem(x, venster.width - vak.width - MARGE),
    y: klem(y, venster.height - vak.height - MARGE),
  };
}

/** The unit the box shows: the chosen one, if the scale has a real length unit. */
export function maatvakEenheid(keuze, schaalEenheid) {
  return MAATVAK_EENHEDEN.includes(keuze) && MM_PER_UNIT[schaalEenheid] ? keuze : schaalEenheid;
}

function omrekenen(waarde, van, naar) {
  return van === naar ? waarde : waarde * MM_PER_UNIT[van] / MM_PER_UNIT[naar];
}

/**
 * A size as text, without the unit. Without a chosen number of decimals it
 * reads like a dimension line in that unit: whole millimetres, metres with
 * two decimals, the rounding step and the feet and inches of the preferences.
 * @param {number} waarde  in the unit of the scale
 */
export function maatvakTekst(waarde, schaalEenheid, eenheid, { decimalen = null, afronding = 'none', taal } = {}) {
  if (!Number.isFinite(waarde)) return '';
  let v = omrekenen(waarde, schaalEenheid, eenheid);
  const eigen = decimalen === null || decimalen === '' ? null : geldigeDecimalen(decimalen);
  if (eigen !== null) return toonGetal(v.toFixed(eigen), taal);
  if (toontVoetInch(eenheid)) return formatVoetInch(v, eenheid, { precisie: lengteNotatie().precisie });
  let cijfers = standaardDecimalen(eenheid);
  const stap = roundingStep(afronding, eenheid);
  if (stap > 0) {
    v = Math.round(v / stap) * stap;
    if (!Number.isInteger(stap)) cijfers = Math.min(9, Math.max(cijfers, Math.ceil(-Math.log10(stap))));
  }
  return toonGetal(v.toFixed(cijfers), taal);
}

/** A typed size in the unit of the scale; NaN when it is not a positive length. */
export function leesMaatvak(tekst, eenheid, schaalEenheid) {
  const v = leesLengte(tekst, eenheid, { begin: true });
  return Number.isFinite(v) && v > 0 ? omrekenen(v, eenheid, schaalEenheid) : NaN;
}
