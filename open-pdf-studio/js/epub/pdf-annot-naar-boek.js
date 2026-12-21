// Tekstmarkeringen van een PDF (markeren, onderstrepen, met hun notitie)
// worden aantekeningen van het boek, in dezelfde vorm als de aantekeningen die
// de lezer zelf bewaart (epub-annot-formaat.js). Een markering komt alleen mee
// als haar tekst in het boek terug te vinden is; de rest wordt geteld, zodat
// de gebruiker het kan horen.
//
// Puur: geen DOM, geen pdf.js.

import { maakAnker } from './epub-anker.js';
import { maakAantekening } from './epub-annot-formaat.js';

const PALET = {
  yellow: [255, 212, 59], green: [105, 219, 124], blue: [116, 192, 252], pink: [255, 140, 192],
};

/** De dichtstbijzijnde van onze vier kleuren bij een RGB-kleur (0-255); geel zonder kleur. */
export function dichtstbijzijndeKleur(rgb) {
  if (!Array.isArray(rgb) || rgb.length < 3) return 'yellow';
  let beste = 'yellow';
  let afstand = Infinity;
  for (const [naam, c] of Object.entries(PALET)) {
    const d = (c[0] - rgb[0]) ** 2 + (c[1] - rgb[1]) ** 2 + (c[2] - rgb[2]) ** 2;
    if (d < afstand) { afstand = d; beste = naam; }
  }
  return beste;
}

/**
 * Het deel van de tekst van één box dat onder een horizontaal bereik ligt.
 * Een box is vaak een hele regel (zo schrijven veel programma's tekst): dan
 * telt alleen het stuk onder de markering, geschat naar de breedte en
 * afgerond naar hele woorden.
 */
function deelVanBox(box, links, rechts) {
  const van = Math.max(box.x, links);
  const tot = Math.min(box.x + box.width, rechts);
  if (tot <= van) return '';
  const tekst = String(box.text || '');
  const f1 = (van - box.x) / box.width;
  const f2 = (tot - box.x) / box.width;
  if (f1 <= 0.04 && f2 >= 0.96) return tekst;
  let s = Math.round(f1 * tekst.length);
  let e = Math.round(f2 * tekst.length);
  // Midden in een woord: het woord telt mee als meer dan de helft binnen de markering valt.
  const woord = (i) => {
    let a = i; let z = i;
    while (a > 0 && !/\s/.test(tekst[a - 1])) a--;
    while (z < tekst.length && !/\s/.test(tekst[z])) z++;
    return [a, z];
  };
  if (s > 0 && s < tekst.length && !/\s/.test(tekst[s - 1]) && !/\s/.test(tekst[s])) {
    const [a, z] = woord(s);
    s = s - a <= (z - a) / 2 ? a : z;
  }
  if (e > 0 && e < tekst.length && !/\s/.test(tekst[e - 1]) && !/\s/.test(tekst[e])) {
    const [a, z] = woord(e);
    e = e - a > (z - a) / 2 ? z : a;
  }
  return tekst.slice(s, Math.max(s, e)).trim();
}

/** De tekst die onder de rechthoeken van een markering ligt, in leesvolgorde. */
export function tekstOnderRechthoeken(boxen, rects, marge = 1.5) {
  const delen = [];
  for (const b of boxen) {
    const my = b.y + b.height / 2;
    for (const r of rects) {
      if (my < r.y - marge || my > r.y + r.hoogte + marge) continue;
      const t = deelVanBox(b, r.x, r.x + r.breedte);
      if (t) { delen.push({ x: b.x, y: b.y, h: b.height, t }); break; }
    }
  }
  delen.sort((a, c) => (Math.abs(a.y - c.y) < Math.min(a.h, c.h) * 0.5 ? a.x - c.x : a.y - c.y));
  return delen.map((d) => d.t).join(' ').replace(/\s+/g, ' ').trim();
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Zoek de gemarkeerde tekst in de hoofdstuktekst, bij voorkeur op de pagina zelf. */
export function vindTekst(tekst, gezocht, { vanaf = 0, tot = tekst.length } = {}) {
  const woorden = gezocht.split(/\s+/).filter(Boolean);
  if (!woorden.length) return null;
  const patronen = [
    woorden.map(esc).join('\\s*'),
    woorden.map((w) => esc(w.replace(/-$/, ''))).join('\\s*'),
  ];
  for (const p of patronen) {
    const re = new RegExp(p, 'g');
    for (const bereik of [[vanaf, tot], [0, tekst.length]]) {
      re.lastIndex = bereik[0];
      const m = re.exec(tekst);
      if (m && m.index + m[0].length <= bereik[1] && m[0].length > 0) return { start: m.index, einde: m.index + m[0].length };
    }
  }
  return null;
}

/**
 * @param {Array<{ pagina: number, soort: 'highlight'|'underline', kleur?: number[]|null, notitie?: string, auteur?: string, rects: Array<{x: number, y: number, breedte: number, hoogte: number}> }>} markeringen
 * @param {Map<number, any[]>} boxenPerPagina  de tekstboxen per pagina (zoals bouwElementen ze kreeg)
 * @param {Array<{ pad: string, spine: number, vanPagina: number, totPagina: number, tekst: string, paginaStart: Map<number, number> }>} hoofdstukken
 * @param {{ auteur?: string }} [opties]
 * @returns {{ aantekeningen: object[], gemist: number }}
 */
export function markeringenNaarAantekeningen(markeringen, boxenPerPagina, hoofdstukken, { auteur = '' } = {}) {
  const uit = [];
  let gemist = 0;
  for (const m of markeringen) {
    const h = hoofdstukken.find((x) => m.pagina >= x.vanPagina && m.pagina <= x.totPagina);
    const gezocht = h && tekstOnderRechthoeken(boxenPerPagina.get(m.pagina) || [], m.rects);
    if (!h || !gezocht) { gemist++; continue; }
    const paginas = [...h.paginaStart.keys()].sort((a, b) => a - b);
    const vanaf = h.paginaStart.get(m.pagina) ?? 0;
    const volgende = paginas.find((p) => p > m.pagina);
    const tot = volgende !== undefined ? (h.paginaStart.get(volgende) ?? h.tekst.length) : h.tekst.length;
    const gevonden = vindTekst(h.tekst, gezocht, { vanaf, tot });
    if (!gevonden) { gemist++; continue; }
    const a = maakAnker(h.tekst, gevonden.start, gevonden.einde);
    uit.push(maakAantekening({
      pad: h.pad, spine: h.spine, start: a.start, einde: a.einde, citaat: a.citaat, voor: a.voor, na: a.na,
      kleur: dichtstbijzijndeKleur(m.kleur), soort: m.soort === 'underline' ? 'underline' : 'highlight',
      notitie: m.notitie || '', auteur: m.auteur || auteur,
    }));
  }
  return { aantekeningen: uit, gemist };
}
