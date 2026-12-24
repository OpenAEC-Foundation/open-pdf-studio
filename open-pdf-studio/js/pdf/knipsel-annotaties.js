// Annotaties mee in een vectorknipsel (#1402).
//
// Een knipsel neemt de inhoud van een pagina mee; annotaties horen daar niet
// bij. Met de voorkeur `snippetWithAnnotations` gaan de annotaties die het vak
// raken eerst de pagina-inhoud in, als vaste vectorinhoud: de saver bouwt het
// document zoals opslaan dat zou doen en flatten-bytes.js zet de appearances
// in de inhoud. Dat gebeurt op een kopie in het geheugen; het document zelf
// verandert niet.

const RUIMTE_PT = 24; // koppen, wolkbogen, brede lijnen en labels naast het kader

function omhullendeRaakt(b, vak) {
  return b.x - RUIMTE_PT <= vak.x + vak.width && b.x + b.width + RUIMTE_PT >= vak.x
    && b.y - RUIMTE_PT <= vak.y + vak.height && b.y + b.height + RUIMTE_PT >= vak.y;
}

/**
 * De annotaties van de pagina die in het knipsel horen: zichtbaar in beeld en
 * (bijna) binnen het vak. Ruim genomen: wat buiten het vak valt, wordt er toch
 * afgeknipt. Een schaalgebied is een meethulp en gaat niet mee.
 * @param {object[]} annotaties
 * @param {number} pagina
 * @param {{x:number,y:number,width:number,height:number}} vak
 * @param {{grenzen:(a)=>object|null, verborgen:(a)=>boolean}} regels
 */
export function annotatiesInVak(annotaties, pagina, vak, { grenzen, verborgen }) {
  return (annotaties || []).filter((a) => {
    if (!a || a.page !== pagina || a.type === 'scaleRegion' || a.gebakkenIn || verborgen(a)) return false;
    const b = grenzen(a);
    // Een draaiing of verwijslijn reikt verder dan het kader van het model.
    return !b || a.rotation || a.leaders?.length || a.type === 'callout' || omhullendeRaakt(b, vak);
  });
}

/**
 * Zet in een opgebouwd document (bouwAnnotatieDocument) alleen deze
 * annotaties in de pagina-inhoud. De andere blijven annotatie en vallen bij
 * het uitlichten van de pagina weg.
 * @returns {Promise<number>} hoeveel er in de inhoud staan
 */
export async function bakVoorKnipsel(pdfDocLib, ids) {
  const { vlakDocument, MODEL_ID_SLEUTEL } = await import('./flatten-bytes.js');
  const { PDFName } = await import('pdf-lib');
  const mee = new Set([...ids].map(String));
  const sleutel = PDFName.of(MODEL_ID_SLEUTEL);
  const uitkomst = vlakDocument(pdfDocLib, {
    herstelbaar: false,
    isTeVlakken: (_ref, dict) => mee.has(dict.get(sleutel)?.decodeText?.() ?? ''),
  });
  await pdfDocLib.flush();
  return uitkomst.gebakken;
}

/**
 * Het document met de annotaties van dit vak in de pagina-inhoud, of null als
 * er in het vak geen staan.
 * @returns {Promise<{bron:import('pdf-lib').PDFDocument, aantal:number}|null>}
 */
export async function bronMetAnnotaties(doc, paginaNr, vak) {
  const { laadAnnotaties } = await import('./flatten-all.js');
  if (!(await laadAnnotaties(doc, [paginaNr]))) throw new Error('annotations not loaded');
  const { getAnnotationBounds } = await import('../core/state.js');
  const { isAnnotationHiddenInView } = await import('../annotations/view-filters.js');
  const lijst = annotatiesInVak(doc.annotations, paginaNr, vak, {
    grenzen: getAnnotationBounds, verborgen: isAnnotationHiddenInView,
  });
  if (lijst.length === 0) return null;
  const { bouwAnnotatieDocument } = await import('./saver.js');
  const { pdfDocLib } = await bouwAnnotatieDocument(doc);
  const aantal = await bakVoorKnipsel(pdfDocLib, lijst.map((a) => a.id));
  return aantal > 0 ? { bron: pdfDocLib, aantal } : null;
}
