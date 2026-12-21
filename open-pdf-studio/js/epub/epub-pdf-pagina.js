// Pagina-indeling voor "Opslaan als PDF" van een boek: papierformaten, marges,
// de breedte waarop de tekst uitgelegd wordt, en waar de pagina's breken.
// Puur: geen DOM.

/** Papierformaten in punten (1/72 inch), staand. */
export const PAPIER = Object.freeze({
  A4: [595.28, 841.89],
  Letter: [612, 792],
  A5: [419.53, 595.28],
});

/** Marges in millimeter. */
export const MARGE_MM = Object.freeze({ normaal: 20, smal: 10 });

export const mmNaarPt = (mm) => (mm * 72) / 25.4;
/** Een CSS-pixel is 0,75 punt. */
export const pxNaarPt = (px) => px * 0.75;
export const ptNaarPx = (pt) => pt / 0.75;

/**
 * De maten van een pagina.
 * @param {{ papier?: keyof typeof PAPIER, marge?: keyof typeof MARGE_MM }} o
 */
export function paginaMaten({ papier = 'A4', marge = 'normaal' } = {}) {
  const [breedtePt, hoogtePt] = PAPIER[papier] || PAPIER.A4;
  const margePt = mmNaarPt(MARGE_MM[marge] ?? MARGE_MM.normaal);
  const inhoudBreedtePt = breedtePt - 2 * margePt;
  const inhoudHoogtePt = hoogtePt - 2 * margePt;
  return {
    breedtePt, hoogtePt, margePt, inhoudBreedtePt, inhoudHoogtePt,
    inhoudBreedtePx: Math.floor(ptNaarPx(inhoudBreedtePt)),
    inhoudHoogtePx: Math.floor(ptNaarPx(inhoudHoogtePt)),
  };
}

/**
 * Waar de pagina's beginnen (y in pixels vanaf de bovenkant van het hoofdstuk).
 * Een pagina breekt zo laat mogelijk, maar nooit door een regel of afbeelding
 * heen: valt de grens in een element, dan gaat de grens naar de bovenkant van
 * dat element. Een element dat hoger is dan een pagina wordt wel doorgesneden.
 * @param {Array<{ top: number, bottom: number }>} items
 * @param {number} hoogte  hoogte van één pagina in pixels
 * @returns {number[]} begin-y van elke pagina; altijd minstens [0]
 */
export function bepaalPaginaGrenzen(items, hoogte) {
  const einde = items.reduce((m, it) => Math.max(m, it.bottom), 0);
  const starts = [0];
  let start = 0;
  while (einde - start > hoogte + 0.5) {
    let grens = start + hoogte;
    for (;;) {
      const raakt = items.filter((it) => it.top < grens - 0.01 && it.bottom > grens + 0.01 && it.top > start + 0.01);
      if (!raakt.length) break;
      const hoger = Math.min(...raakt.map((it) => it.top));
      if (hoger >= grens) break;
      grens = hoger;
    }
    if (grens <= start + 0.5) grens = start + hoogte;
    starts.push(grens);
    start = grens;
  }
  return starts;
}

/** Op welke pagina (index) valt y? */
export function paginaVan(starts, y) {
  let p = 0;
  for (let i = 0; i < starts.length; i++) if (y >= starts[i] - 0.01) p = i;
  return p;
}

/**
 * Een plek in de uitgelegde tekst (px, y naar beneden) naar een plek op een
 * PDF-pagina (punten, y omhoog).
 * @returns {{ pagina: number, x: number, y: number }}
 */
export function naarPdfPunt({ x, y }, starts, maten) {
  const pagina = paginaVan(starts, y);
  return {
    pagina,
    x: maten.margePt + pxNaarPt(x),
    y: maten.hoogtePt - maten.margePt - pxNaarPt(y - starts[pagina]),
  };
}

/** Een rechthoek (px, y naar beneden, binnen één pagina) naar PDF-punten [x1, y1, x2, y2] (y omhoog). */
export function naarPdfRechthoek({ x, y, breedte, hoogte }, starts, maten) {
  const a = naarPdfPunt({ x, y }, starts, maten);
  return { pagina: a.pagina, rect: [a.x, a.y - pxNaarPt(hoogte), a.x + pxNaarPt(breedte), a.y] };
}

/**
 * Verdeel de pagina's van een hoofdstuk over het totaal: hoeveel pagina's er
 * bij elk hoofdstuk komen en met welke pagina elk hoofdstuk begint.
 * @param {number[]} aantallen  aantal pagina's per hoofdstuk
 * @returns {number[]} index van de eerste pagina per hoofdstuk
 */
export function eerstePaginas(aantallen) {
  const uit = [];
  let n = 0;
  for (const a of aantallen) { uit.push(n); n += Math.max(1, a); }
  return uit;
}
