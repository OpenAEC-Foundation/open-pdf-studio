// Meetvlak als rechthoek in twee klikken (#1374): pure regels.
//
// De eerste hoek is het anker, de tweede de tegenoverliggende hoek. De vier
// hoekpunten gaan als gewoon meetvlak door dezelfde aanmaakroutine als de
// veelhoek (createMeasureAreaAnnotation). Een pagina met /Rotate (of een
// gedraaide weergave) draait een rechthoek met zijden evenwijdig aan de
// pagina-assen mee naar een rechthoek met zijden evenwijdig aan de
// schermassen; alleen getypte breedte en diepte zijn een SCHERMbegrip
// (breedte = horizontaal op het scherm) en gaan via de omzetters.

import { parseCoordBuffer } from '../coord-invoer.js';

/**
 * De vier hoekpunten van de rechthoek met tegenoverliggende hoeken a en b,
 * of null bij een rechthoek zonder breedte of zonder diepte.
 * @returns {{x:number,y:number}[]|null}
 */
export function rechthoekPunten(a, b) {
  if (!a || !b) return null;
  if (![a.x, a.y, b.x, b.y].every(Number.isFinite)) return null;
  if (Math.abs(b.x - a.x) < 1e-6 || Math.abs(b.y - a.y) < 1e-6) return null;
  return [
    { x: a.x, y: a.y },
    { x: b.x, y: a.y },
    { x: b.x, y: b.y },
    { x: a.x, y: b.y },
  ];
}

/**
 * Tegenoverliggende hoek uit getypte maten: `5400,3600` is breedte en diepte,
 * een enkel getal een vierkant. De richting volgt het kwadrant van de cursor
 * op het scherm; een min voor een maat draait die richting om. Polair en
 * absoluut (`100<45`, `=400,300`) zijn hier geen maten: null.
 *
 * @param {object} p
 * @param {string} p.buffer      getypte tekst
 * @param {string} [p.eenheid]   eenheid van de schaal (mm, m, ft, ...)
 * @param {{x:number,y:number}} p.start   eerste hoek (paginaruimte)
 * @param {{x:number,y:number}} p.cursor  cursor (paginaruimte)
 * @param {number} p.ppu         paginapunten per eenheid
 * @param {(dx:number,dy:number)=>{x:number,y:number}} [p.naarWeergave]  paginavector → scherm
 * @param {(du:number,dv:number)=>{x:number,y:number}} [p.naarPagina]    schermvector → pagina
 * @returns {{x:number,y:number}|null}
 */
export function rechthoekEindUitTekst({ buffer, eenheid, start, cursor, ppu, naarWeergave, naarPagina }) {
  const r = parseCoordBuffer(buffer, eenheid);
  if (r.kind !== 'length' && r.kind !== 'cartesian') return null;
  if (!(r.a != null) || r.a === 0) return null;
  const k = ppu > 0 ? ppu : 1;
  const zetOm = naarWeergave || ((dx, dy) => ({ x: dx, y: dy }));
  const terug = naarPagina || ((du, dv) => ({ x: du, y: dv }));
  const dx = Number.isFinite(cursor?.x) ? cursor.x - start.x : 0;
  const dy = Number.isFinite(cursor?.y) ? cursor.y - start.y : 0;
  const scherm = zetOm(dx, dy);
  const richtingU = scherm.x < -1e-9 ? -1 : 1;
  const richtingV = scherm.y < -1e-9 ? -1 : 1;
  const breedte = Math.abs(r.a) * k * (r.a < 0 ? -richtingU : richtingU);
  let diepte;
  if (r.kind === 'length') diepte = Math.abs(r.a) * k * richtingV;
  else if (r.b == null) diepte = scherm.y;          // diepte nog niet getypt: cursor
  else if (r.b === 0) return null;
  else diepte = Math.abs(r.b) * k * (r.b < 0 ? -richtingV : richtingV);
  const vec = terug(breedte, diepte);
  return { x: start.x + vec.x, y: start.y + vec.y };
}
