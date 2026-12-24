// Regels voor de aanraakgebaren van de mobiele weergave (#1499, #1501), zonder
// DOM. De uitvoering staat in touch-gestures.js.

import { aanraakActie } from '../tools/aanraak-gebaar.js';

export const MIN_SCHAAL = 0.25;
export const MAX_SCHAAL = 5;

export const klemSchaal = (s) => Math.min(MAX_SCHAAL, Math.max(MIN_SCHAAL, s));

/** Hoort een veeg met één vinger bij het gereedschap in plaats van bij het bladeren? */
export function gereedschapNeemtVeeg(tool) {
  return aanraakActie(tool) === 'none';
}

/**
 * Een snelle, vlakke veeg bladert een pagina: +1, -1 of 0 (geen bladerveeg).
 * Alleen in de weergave per pagina, met een gereedschap waarmee je bladert, en
 * niet zolang de ingezoomde pagina in die richting nog verder kan schuiven.
 * @param {{dx: number, dy: number, duur: number, tool: string, viewMode: string,
 *   rtl?: boolean, scrollLeft?: number, maxScroll?: number}} v
 */
export function bladerRichting({
  dx, dy, duur, tool, viewMode, rtl = false, scrollLeft = 0, maxScroll = 0,
}) {
  if (viewMode !== 'single' || gereedschapNeemtVeeg(tool)) return 0;
  if (duur > 400 || Math.abs(dx) < 80 || Math.abs(dy) > Math.abs(dx) * 0.6) return 0;
  // Vinger naar links schuift het beeld naar rechts.
  if (dx < 0 && scrollLeft < maxScroll - 2) return 0;
  if (dx > 0 && scrollLeft > 2) return 0;
  return (dx < 0) === !rtl ? 1 : -1;
}

/** Afstand en midden van twee aanrakingen (clientX/clientY). */
export function tweeVingers(a, b) {
  return {
    afstand: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
    x: (a.clientX + b.clientX) / 2,
    y: (a.clientY + b.clientY) / 2,
  };
}

/** Schaal tijdens een knijpgebaar dat op `beginSchaal` begon. */
export function knijpSchaal(beginSchaal, beginAfstand, afstand) {
  if (!(beginAfstand > 0)) return klemSchaal(beginSchaal);
  return klemSchaal(beginSchaal * (afstand / beginAfstand));
}

/** Schuif een vlak van `maat` {w, h} op `punt` binnen `vak`; past het niet, dan linksboven. */
export function klemInVak(punt, maat, vak, rand = 4) {
  const klem = (v, begin, eind) => Math.max(begin, Math.min(v, eind));
  return {
    x: klem(punt.x, vak.left + rand, vak.right - maat.w - rand),
    y: klem(punt.y, vak.top + rand, vak.bottom - maat.h - rand),
  };
}
