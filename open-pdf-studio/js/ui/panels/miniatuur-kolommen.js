// Per-device thumbnail column preference. Zero means as many as fit.
// Ctrl + wheel over the thumbnails chooses a size in px instead (#1590); the
// columns then follow from that size. The last choice of the two counts.
import { leesOpslag, schrijfOpslag, verwijderOpslag } from '../../core/opslag.js';
const KEY = 'thumbnailColumns';
const listeners = new Set();
const MAAT_KEY = 'thumbnailSize';
const normaliseerMaat = n => (Number.isFinite(n) && n > 0 && n < 10000 ? Math.round(n * 10) / 10 : 0);
const bewaar = (key, waarde) => {
  try {
    if (waarde) schrijfOpslag(key, String(waarde));
    else verwijderOpslag(key);
  } catch { /* still usable for this session */ }
};
const normalize = n => Number.isSafeInteger(n) && n > 0 ? n : 0;
let chosen = 0;
try { chosen = normalize(Number(leesOpslag(KEY))); } catch { /* storage unavailable */ }
let maat = 0;
try { maat = normaliseerMaat(Number(leesOpslag(MAAT_KEY))); } catch { /* storage unavailable */ }
export const gekozenKolommen = () => chosen;
/** The chosen width of a thumbnail tile in px; 0 = the column choice counts. */
export const gekozenMaat = () => maat;
const meld = () => {
  for (const listener of listeners) { try { listener(chosen); } catch { /* notify remaining listeners */ } }
};
export function zetGekozenMaat(value) {
  const next = normaliseerMaat(value);
  if (next === maat) return;
  maat = next;
  bewaar(MAAT_KEY, next);
  meld();
}
export function zetGekozenKolommen(value) {
  const next = normalize(value);
  if (next === chosen && !maat) return;
  if (maat) { maat = 0; bewaar(MAAT_KEY, 0); }
  if (next !== chosen) { chosen = next; bewaar(KEY, next); }
  meld();
}
export function bijKolomWijziging(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
