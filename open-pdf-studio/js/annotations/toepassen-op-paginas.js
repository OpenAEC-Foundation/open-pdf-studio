// Annotaties op andere pagina's toepassen (#1471): de pure regels, zonder
// app-state. De selectie wordt per doelpagina gekloond met de paste-code
// (cloneAnnotationsInPlace: nieuwe id's, correcties en zones herkoppeld) en
// houdt dezelfde plek vanaf de linkerbovenhoek. Op een kleinere pagina schuift
// de groep naar binnen. Het app-deel staat in toepassen-op-paginas-app.js.

import { cloneAnnotationsInPlace } from './paste-in-place.js';
import { isTextAnchored } from './corrections/model.js';

/** Soorten die aan hun eigen pagina vastzitten: een link wijst vanaf zijn plek. */
const NIET_KOPIEERBAAR = new Set(['link', 'widget', 'formField', 'formfield']);

/** Mag deze annotatie op een andere pagina komen? Niet: koppelingen, formuliervelden, antwoorden en tekstverankerde markeringen. */
export function isKopieerbaar(ann) {
  if (!ann || typeof ann !== 'object') return false;
  if (NIET_KOPIEERBAAR.has(ann.type)) return false;
  if (ann.inReplyTo != null) return false;
  if (isTextAnchored(ann)) return false;
  return true;
}

/** Splitst een selectie in wat mee mag en het aantal dat wegvalt. */
export function splitsSelectie(selectie) {
  const lijst = (Array.isArray(selectie) ? selectie : []).filter(Boolean);
  const toepasbaar = lijst.filter(isKopieerbaar);
  return { toepasbaar, weggelaten: lijst.length - toepasbaar.length };
}

/**
 * De doelpagina's: alle pagina's of de gekozen, zonder de bronpagina, binnen
 * het document, oplopend en zonder dubbelen.
 * @param {{ alles: boolean, paginas?: number[], totaal: number, bron: number }} o
 */
export function kiesDoelpaginas({ alles, paginas = [], totaal, bron }) {
  const basis = alles ? Array.from({ length: Math.max(0, totaal) }, (_, i) => i + 1) : paginas;
  return [...new Set(basis)]
    .filter((p) => Number.isInteger(p) && p >= 1 && p <= totaal && p !== bron)
    .sort((a, b) => a - b);
}

const MAAT_MARGE = 0.5; // punten

/** Zijn twee pagina's even groot (op een halve punt na)? Onbekend telt als gelijk. */
export function zelfdeFormaat(a, b) {
  if (!a || !b) return true;
  return Math.abs(a.breedte - b.breedte) <= MAAT_MARGE && Math.abs(a.hoogte - b.hoogte) <= MAAT_MARGE;
}

/**
 * Verschuiving die een kader binnen een pagina houdt. Past het kader niet,
 * dan blijft de linkerbovenhoek op de pagina. Gelijk of kleiner kader dat al
 * binnen ligt: { dx: 0, dy: 0 }.
 */
export function schuifBinnenPagina(kader, maat) {
  if (!kader || !maat) return { dx: 0, dy: 0 };
  const as = (begin, lengte, totaal) => {
    let d = 0;
    if (begin + lengte + d > totaal) d = totaal - (begin + lengte);
    if (begin + d < 0) d = -begin;
    return d;
  };
  return { dx: as(kader.x, kader.width, maat.breedte), dy: as(kader.y, kader.height, maat.hoogte) };
}

const defaultGroepId = () => 'grp_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9);

/**
 * De kopieën voor alle doelpagina's, per pagina in de volgorde van `bronnen`
 * (de tekenvolgorde blijft). Een groep (groupId) krijgt per pagina een eigen
 * nieuw groupId. De bronnen worden niet gemuteerd.
 * @param {object} o
 * @param {object[]} o.bronnen  toepasbare annotaties, in tekenvolgorde
 * @param {number[]} o.doelpaginas
 * @param {number} o.bronPagina
 * @param {(page:number)=>({breedte:number,hoogte:number}|null)} o.maatVan
 * @param {boolean} [o.alleenZelfdeFormaat]  pagina's van een ander formaat overslaan
 * @param {(a:object)=>({x:number,y:number,width:number,height:number}|null)} o.grens
 * @param {(a:object,dx:number,dy:number)=>void} o.verplaats
 * @param {(kloon:object, bron:object)=>void} [o.naKloon]  bv. een eigen beeld-id
 * @param {()=>string} [o.makeId] @param {()=>string} [o.makeGroepId] @param {()=>string} [o.now]
 * @returns {{ kopieen: object[], paginas: number[], overgeslagen: number[] }}
 */
export function bouwKopieen({
  bronnen, doelpaginas, bronPagina, maatVan, alleenZelfdeFormaat = false,
  grens, verplaats, naKloon = null, makeId, makeGroepId = defaultGroepId, now,
}) {
  const kopieen = [];
  const paginas = [];
  const overgeslagen = [];
  if (!bronnen?.length) return { kopieen, paginas, overgeslagen };
  const bronMaat = maatVan(bronPagina);
  const kaders = bronnen.map((a) => grens(a)).filter((b) => b && [b.x, b.y, b.width, b.height].every(Number.isFinite));
  let kader = null;
  if (kaders.length) {
    const x1 = Math.min(...kaders.map((b) => b.x)), y1 = Math.min(...kaders.map((b) => b.y));
    const x2 = Math.max(...kaders.map((b) => b.x + b.width)), y2 = Math.max(...kaders.map((b) => b.y + b.height));
    kader = { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
  }
  for (const pagina of doelpaginas) {
    const maat = maatVan(pagina);
    if (alleenZelfdeFormaat && !zelfdeFormaat(bronMaat, maat)) { overgeslagen.push(pagina); continue; }
    const klonen = cloneAnnotationsInPlace(bronnen, pagina, { makeId, now });
    const groepen = new Map();
    for (const kloon of klonen) {
      if (kloon.groupId == null || kloon.groupId === '') continue;
      if (!groepen.has(kloon.groupId)) groepen.set(kloon.groupId, makeGroepId());
      kloon.groupId = groepen.get(kloon.groupId);
    }
    // Alleen een kleinere pagina kan de groep buiten beeld zetten.
    const { dx, dy } = maat ? schuifBinnenPagina(kader, maat) : { dx: 0, dy: 0 };
    klonen.forEach((kloon, i) => {
      if (dx || dy) verplaats(kloon, dx, dy);
      naKloon?.(kloon, bronnen[i]);
    });
    kopieen.push(...klonen);
    paginas.push(pagina);
  }
  return { kopieen, paginas, overgeslagen };
}
