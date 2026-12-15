// Links van een gekopieerde pagina naar een pagina van het document (#1399).
// pdf-lib neemt bij het kopiëren de doelpagina als los object mee: die staat dan
// niet in de pagina's en de link is gebroken. Bij het kopiëren wordt per link
// onthouden naar welke pagina hij wees; bij het plakken krijgt hij de
// verwijzing naar die pagina in het document terug. Alleen pdf-lib.

import { PDFName, PDFArray, PDFDict, PDFRef } from 'pdf-lib';

const ANNOTS = PDFName.of('Annots');
const DEST = PDFName.of('Dest');
const A = PDFName.of('A');
const S = PDFName.of('S');
const D = PDFName.of('D');
const GOTO = PDFName.of('GoTo');

// De /Dest-array van een link: direct, of via een GoTo-actie.
function bestemming(annot) {
  const dest = annot.lookup(DEST);
  if (dest instanceof PDFArray) return dest;
  const actie = annot.lookup(A);
  if (actie instanceof PDFDict && actie.lookup(S) === GOTO) {
    const d = actie.lookup(D);
    if (d instanceof PDFArray) return d;
  }
  return null;
}

function annotatiesVan(pagina) {
  const lijst = pagina.node.lookupMaybe(ANNOTS, PDFArray);
  const uit = [];
  if (!lijst) return uit;
  for (let j = 0; j < lijst.size(); j++) {
    const annot = lijst.lookup(j);
    if (annot instanceof PDFDict) uit.push([j, annot]);
  }
  return uit;
}

/**
 * Welke annotaties op de te kopiëren pagina's naar een pagina van dit
 * document wijzen.
 * @param {import('pdf-lib').PDFDocument} bron
 * @param {number[]} indexen  de te kopiëren pagina's (vanaf 0), in kopieervolgorde
 * @returns {{kopie:number, annot:number, doel:number}[]}  de plek van de kopie in
 *   `indexen`, de plek van de annotatie in /Annots en de doelpagina (vanaf 0)
 */
export function verzamelLinkDoelen(bron, indexen) {
  const paginas = bron.getPages();
  const plek = new Map(paginas.map((p, i) => [p.ref.tag, i]));
  const uit = [];
  indexen.forEach((index, kopie) => {
    for (const [annot, dict] of annotatiesVan(paginas[index])) {
      const doel = bestemming(dict)?.get(0);
      if (doel instanceof PDFRef && plek.has(doel.tag)) uit.push({ kopie, annot, doel: plek.get(doel.tag) });
    }
  });
  return uit;
}

/**
 * Zet de links van de geplakte pagina's weer op een pagina van het document.
 * @param {import('pdf-lib').PDFPage[]} kopieen  de geplakte pagina's, in kopieervolgorde
 * @param {{kopie:number, annot:number, doel:number}[]} doelen  uit verzamelLinkDoelen
 * @param {(doel:number) => (import('pdf-lib').PDFRef|null)} verwijzingVoor  de pagina voor
 *   een doelpagina van toen; null laat de link zoals hij is
 * @returns {number} hoeveel links een doel kregen
 */
export function zetLinkDoelen(kopieen, doelen, verwijzingVoor) {
  let gezet = 0;
  for (const { kopie, annot, doel } of doelen) {
    const ref = verwijzingVoor(doel);
    const pagina = kopieen[kopie];
    if (!ref || !pagina) continue;
    const dict = annotatiesVan(pagina).find(([j]) => j === annot)?.[1];
    const dest = dict && bestemming(dict);
    if (!dest) continue;
    dest.set(0, ref);
    gezet++;
  }
  return gezet;
}
