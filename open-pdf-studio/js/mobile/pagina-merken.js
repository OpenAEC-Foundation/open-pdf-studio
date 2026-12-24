// Een pagina markeren als bladwijzer (#1500). Een paginamerk is een gewone
// bladwijzer in de inhoudsopgave van de PDF: in de wortel, zonder eigen
// onderdelen, naar de hele pagina en in één vaste kleur. Zo blijft het merk
// bewaard in het bestand, ook voor andere lezers, en raakt wisselen nooit de
// hoofdstukken die al in het document stonden.

import { heeftPlek } from '../pdf/bladwijzer-doel.js';

export const MERK_KLEUR = '#0078d4';

function rgb(kleur) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(kleur || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

/** Dezelfde kleur, met ruimte voor de afronding van de kleurgetallen in het bestand. */
function isMerkKleur(kleur) {
  const a = rgb(kleur);
  const b = rgb(MERK_KLEUR);
  return !!a && a.every((v, i) => Math.abs(v - b[i]) <= 2);
}

export function isPaginaMerk(bm, alle) {
  return !!bm && (bm.parentId ?? null) === null && isMerkKleur(bm.color) && !heeftPlek(bm)
    && !(alle || []).some((b) => b.parentId === bm.id);
}

/** De paginamerken van een pagina (gewoonlijk nul of één). */
export function merkenVan(doc, pagina) {
  const alle = doc?.bookmarks || [];
  return alle.filter((bm) => bm.page === pagina && isPaginaMerk(bm, alle));
}

export const isGemerkt = (doc, pagina) => merkenVan(doc, pagina).length > 0;

/** Alle gemerkte pagina's, oplopend. */
export function gemerktePaginas(doc) {
  const alle = doc?.bookmarks || [];
  return [...new Set(alle.filter((bm) => isPaginaMerk(bm, alle)).map((bm) => bm.page))]
    .sort((a, b) => a - b);
}

/**
 * Het merk van een pagina omzetten, als één ongedaan-stap. Geeft de nieuwe stand.
 * `o` zijn de bewerkfuncties; de tests geven een nagebootste.
 */
export async function wisselPaginaMerk(doc, pagina, titel, o) {
  o = o || await import('../ui/panels/bladwijzer-bewerken.js');
  const er = merkenVan(doc, pagina);
  if (er.length > 0) {
    await o.verwijderBladwijzersUit(doc, er.map((b) => b.id));
    return false;
  }
  await o.voegBladwijzerToe(doc, { title: titel, page: pagina, color: MERK_KLEUR });
  return true;
}
