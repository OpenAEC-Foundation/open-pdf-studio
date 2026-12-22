// Een wolk van een ander programma die zegt geen rand te hebben (/BS /W 0) of
// geen randkleur (/C), maar in haar appearance wel een lijn trekt (#1598).
// Andere lezers tonen de appearance; de app tekent uit de sleutels en had dan
// niets (of zwart). Lijndikte en kleur komen dan uit de appearance.
//
// Puur: geen app-imports.

import { lijnkleurUitAp } from './ap-lijnkleur.js';

const LIJN = /(?:^|[\s\]>)])(?:S|s|B\*?|b\*?)(?=\s|$)/;
const DIKTE = /(-?\d*\.?\d+)\s+w(?=\s|$)/g;

/**
 * @param {string[]} inhouden  de appearance en de vormen die zij aanroept
 * @returns {{breedte: number, kleur: string|null}|null} null als niets een lijn trekt
 */
export function wolkStreekUitAp(inhouden) {
  for (const ruw of inhouden || []) {
    const inhoud = String(ruw || '').replace(/\((?:\\[\s\S]|[^\\)])*\)/g, '()');
    const lijn = LIJN.exec(inhoud);
    if (!lijn) continue;
    let breedte = 1;
    for (const m of inhoud.slice(0, lijn.index).matchAll(DIKTE)) breedte = Number(m[1]);
    return { breedte: breedte > 0 ? breedte : 1, kleur: lijnkleurUitAp(inhoud) };
  }
  return null;
}

/**
 * De lijndikte en kleur van een wolk van een ander programma, of niets als
 * haar eigen sleutels volstaan.
 * @param {object} extra  uit color-extraction (borderCloudy, borderWidth, wolkApStreek)
 */
export function wolkStreek(extra, kleur) {
  const ap = extra?.wolkApStreek;
  if (!ap) return {};
  const uit = {};
  if (extra.borderWidth === 0) { uit.lineWidth = ap.breedte; uit.strokeColor = ap.kleur || kleur; }
  if (ap.zonderC && ap.kleur) { uit.strokeColor = ap.kleur; uit.color = ap.kleur; }
  return uit;
}
