// Hoofdstukken van een boek dat uit een PDF komt, en de inhoudsopgave erbij.
// Splitsen gaat in deze volgorde:
//  1. bij de bladwijzers op het hoogste niveau (de outline van de PDF);
//  2. anders bij de grootste koppen (niveau 1) die in de tekst gevonden zijn;
//  3. anders om de N pagina's.
// De inhoudsopgave volgt dezelfde keuze: de bladwijzers met hun onderdelen,
// of de koppen, of de paginagroepen.
//
// Puur: geen DOM.

import { esc } from './pdf-tekst.js';

/** Platte tekst van een kop (de stukken achter elkaar). */
export const kopTekst = (el) => el.runs.map((r) => r.t).join('').replace(/\s+/g, ' ').trim();

/**
 * @param {object[]} elementen  uit bouwElementen
 * @param {{
 *   bladwijzers?: Array<{ id: string, title: string, page: number, parentId: string|null }>,
 *   aantalPaginas: number, paginaNummers: number[], perN?: number, titel: string,
 *   label: { voorwerk: string, paginas: (van: number, tot: number) => string },
 * }} o
 * @returns {{ hoofdstukken: Array<{ titel: string, elementen: object[], vanPagina: number, totPagina: number }>, toc: Array<{ titel: string, hoofdstuk: number, anker: string, kinderen: any[] }>, soort: 'bladwijzers'|'koppen'|'paginas'|'enkel' }}
 */
export function splitsHoofdstukken(elementen, { bladwijzers = [], paginaNummers, perN = 10, titel, label }) {
  const eerste = paginaNummers[0] ?? 1;
  const laatste = paginaNummers.at(-1) ?? eerste;
  const nietLeeg = (lijst) => lijst.some((e) => e.soort !== 'kop' || kopTekst(e));

  // 1. Bladwijzers
  const top = bladwijzers.filter((b) => !b.parentId && Number.isInteger(b.page) && b.page >= eerste && b.page <= laatste);
  const grenzen = [...new Map(top.sort((a, b) => a.page - b.page).map((b) => [b.page, b])).values()];
  if (grenzen.length >= 2 || (grenzen.length === 1 && grenzen[0].page > eerste)) {
    const hoofdstukken = [];
    const starts = grenzen.map((g) => g.page);
    if (starts[0] > eerste) {
      const voor = elementen.filter((e) => e.pagina < starts[0]);
      if (nietLeeg(voor)) hoofdstukken.push({ titel: label.voorwerk || titel, elementen: voor, vanPagina: eerste, totPagina: starts[0] - 1, bron: null });
    }
    grenzen.forEach((g, i) => {
      const van = g.page;
      const tot = i + 1 < starts.length ? starts[i + 1] - 1 : laatste;
      hoofdstukken.push({ titel: g.title, elementen: elementen.filter((e) => e.pagina >= van && e.pagina <= tot), vanPagina: van, totPagina: tot, bron: g });
    });
    const hoofdstukVanPagina = (p) => Math.max(0, hoofdstukken.findIndex((h) => p >= h.vanPagina && p <= h.totPagina));
    const kinderen = (ouder) => bladwijzers
      .filter((b) => b.parentId === ouder.id && Number.isInteger(b.page) && b.page >= eerste && b.page <= laatste)
      .map((b) => ({ titel: b.title, hoofdstuk: hoofdstukVanPagina(b.page), anker: `p${b.page}`, kinderen: kinderen(b) }));
    const toc = hoofdstukken.map((h, i) => ({
      titel: h.titel, hoofdstuk: i, anker: '',
      kinderen: h.bron ? kinderen(h.bron) : [],
    }));
    return { hoofdstukken, toc, soort: 'bladwijzers' };
  }

  // 2. Koppen van niveau 1
  // Een titel die steeds terugkomt (een lopende kop op elke pagina, de titel op omslag en titelpagina) is geen hoofdstuk.
  const telTitels = new Map();
  for (const e of elementen) if (e.soort === 'kop' && e.niveau === 1) telTitels.set(kopTekst(e).toLowerCase(), (telTitels.get(kopTekst(e).toLowerCase()) || 0) + 1);
  const gezien = new Set();
  const kop1 = elementen.map((e, i) => ({ e, i })).filter(({ e }) => {
    if (e.soort !== 'kop' || e.niveau !== 1 || !kopTekst(e)) return false;
    const k = kopTekst(e).toLowerCase();
    if (gezien.has(k)) return false;
    gezien.add(k);
    return true;
  });
  if (kop1.length >= 2) {
    const hoofdstukken = [];
    if (kop1[0].i > 0) {
      const voor = elementen.slice(0, kop1[0].i);
      if (nietLeeg(voor)) hoofdstukken.push({ titel: label.voorwerk || titel, elementen: voor, vanPagina: voor[0].pagina, totPagina: voor.at(-1).pagina });
    }
    kop1.forEach(({ e, i }, k) => {
      const tot = k + 1 < kop1.length ? kop1[k + 1].i : elementen.length;
      const deel = elementen.slice(i, tot);
      hoofdstukken.push({ titel: kopTekst(e), elementen: deel, vanPagina: deel[0].pagina, totPagina: deel.at(-1).pagina });
    });
    const toc = hoofdstukken.map((h, i) => ({
      titel: h.titel, hoofdstuk: i, anker: '',
      kinderen: h.elementen.filter((e) => e.soort === 'kop' && e.niveau === 2 && kopTekst(e))
        .map((e) => ({ titel: kopTekst(e), hoofdstuk: i, anker: e.kopSleutel || '', kinderen: [], _el: e })),
    }));
    return { hoofdstukken, toc, soort: 'koppen' };
  }

  // 3. Om de N pagina's
  if (paginaNummers.length > perN) {
    const hoofdstukken = [];
    for (let s = 0; s < paginaNummers.length; s += perN) {
      const groep = paginaNummers.slice(s, s + perN);
      const van = groep[0];
      const tot = groep.at(-1);
      const deel = elementen.filter((e) => e.pagina >= van && e.pagina <= tot);
      // Naam naar de eerste kop in dit stuk (leesbaar), anders naar de pagina's.
      const eersteKop = deel.find((e) => e.soort === 'kop' && kopTekst(e).length >= 3);
      const naam = eersteKop ? kopTekst(eersteKop).slice(0, 70) : label.paginas(van, tot);
      hoofdstukken.push({ titel: naam, elementen: deel, vanPagina: van, totPagina: tot });
    }
    return { hoofdstukken, toc: hoofdstukken.map((h, i) => ({ titel: h.titel, hoofdstuk: i, anker: '', kinderen: [] })), soort: 'paginas' };
  }

  const een = [{ titel, elementen, vanPagina: eerste, totPagina: laatste }];
  return { hoofdstukken: een, toc: [{ titel, hoofdstuk: 0, anker: '', kinderen: [] }], soort: 'enkel' };
}

/** Bestandsnaam van een hoofdstuk in het boek ("tekst/h001.xhtml"). */
export const hoofdstukBestand = (i) => `tekst/h${String(i + 1).padStart(3, '0')}.xhtml`;

export { esc };
