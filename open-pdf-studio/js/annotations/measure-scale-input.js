// #1529: het schaalveld accepteert eenheden per punt of een tekenverhouding.
import { geldigeUserUnit } from './scale-region-scale.js';
import { leesGetal, leesVerhouding } from '../core/getal-invoer.js';
import { eenheidFactor, lengteEenheid } from './vlak-zijden.js';

/** Leeg/0 = documentschaal; null = ongeldig, dus de bestaande schaal bewaren. */
export function leesMeetSchaal(invoer, eenheid = 'mm', userUnit = 1) {
  const tekst = String(invoer ?? '').trim();
  if (!tekst) return 0;
  if (!tekst.includes(':')) {
    const n = leesGetal(tekst);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  const v = leesVerhouding(tekst);
  if (!v || !(v.teller > 0) || !(v.noemer > 0)) return null;
  // De tekening is in PDF-punten (72 per inch), de schaal in de lengte-
  // eenheid van de annotatie. Pixels hebben geen vaste fysieke grootte.
  const perPt = eenheidFactor('pt', lengteEenheid(eenheid));
  if (perPt == null) return null;
  const n = (v.noemer / v.teller) * perPt * geldigeUserUnit(userUnit);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// Afronden voor weergave: hele getallen en één decimaal vanaf 10, daaronder
// drie cijfers.
const rond = (n) => (n >= 10 ? Math.round(n * 10) / 10 : Number(n.toPrecision(3)));

/**
 * Een bewaarde schaal (eenheden per punt) als tekenverhouding "1:N" (#1583),
 * de omgekeerde van leesMeetSchaal. `exact` is false als N afgerond is.
 * null: geen schaal, of een eenheid zonder vaste lengte (pixels).
 * @returns {null | { tekst: string, exact: boolean }}
 */
export function schaalAlsVerhouding(waarde, eenheid = 'mm', userUnit = 1) {
  const n = Number(waarde);
  const perPt = eenheidFactor('pt', lengteEenheid(eenheid || 'mm'));
  if (!(n > 0) || perPt == null) return null;
  const noemer = n / (perPt * geldigeUserUnit(userUnit));
  const kort = rond(noemer);
  if (!(kort > 0) || !Number.isFinite(kort)) return null;
  return { tekst: `1:${kort}`, exact: Math.abs(kort - noemer) <= noemer * 1e-9 };
}
