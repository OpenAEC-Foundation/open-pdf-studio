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
