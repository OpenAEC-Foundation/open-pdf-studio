// PDF to IFCX (#876, beta): the app side of the export — reads the document
// from the byte cache, asks the measurement scale per page, builds the IFCX
// text (ifcx-document.js) and writes it. Used by the export dialog
// (IfcxExportDialog.jsx) and the MCP tool app_export_ifcx (mcp-bridge.js).

import { PDFDocument, PDFName } from 'pdf-lib';
import { getCachedPdfBytes, getSharedPdfLibDoc } from './loader.js';
import { laadPostenApp } from '../posten/haken.js';
import { saveFileDialog, writeBinaryFileAtomic } from '../core/platform.js';
import { meetschaalOp } from './cad-export.js';
import { basisnaam } from './cad-export-logica.js';
import { bouwIfcx } from './ifcx-document.js';
import { bladKader } from './ifcx-inhoud.js';
import { heeftBeveiligdeInhoud } from './wachtwoord-pdf.js';
import { documentHeeftPrijzen, lijstHeeftPrijzen, pdfHeeftPrijzen } from './ifcx-prijzen.js';
import { copyWithoutPrices } from '../posten/zonder-prijzen.js';

export const IFCX_EXTENSIE = 'ifcx';

/** Page labels from pdf.js (null per page without a label). */
async function paginaLabels(doc) {
  try {
    const labels = await doc.pdfDoc?.getPageLabels?.();
    return Array.isArray(labels) ? labels : [];
  } catch {
    return [];
  }
}

/** The point of a markup that decides which scale holds for it. */
function ankerVan(ann) {
  const punten = [...(ann.points || []), ann.vertex, { x: ann.startX, y: ann.startY }, { x: ann.endX, y: ann.endY }, { x: ann.x, y: ann.y }]
    .filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y));
  const n = Math.max(1, (ann.points || []).length || 2);
  const deel = punten.slice(0, n);
  if (!deel.length) return null;
  return { x: deel.reduce((a, p) => a + p.x, 0) / deel.length, y: deel.reduce((a, p) => a + p.y, 0) / deel.length, width: 0, height: 0 };
}

/**
 * The item list is read in the background after opening. Wait for it, so an
 * export right after opening has the list and the price checks see it.
 */
export async function wachtOpPostenlijst(doc) {
  if (!doc || doc.postenlijst !== undefined) return;
  try {
    const pdf = await getSharedPdfLibDoc(doc);
    if (!pdf?.catalog.has(PDFName.of('OPS_Items'))) return;
    (await laadPostenApp()).neemLijstUitBestand(doc, pdf);
  } catch (e) {
    console.warn('[ifcx] item list not read:', e?.message || e);
  }
}

/** The item list of the document; the lines cover the markups of the exported pages. */
async function postenVan(doc, paginas) {
  await wachtOpPostenlijst(doc);
  if (!doc?.postenlijst) return null;
  const { estimateOf } = await import('../posten/app.js');
  return {
    lijst: doc.postenlijst,
    regelsVoor: (lijst, annotaties) => estimateOf({ measureScale: doc.measureScale, postenlijst: lijst },
      annotaties.filter((a) => paginas.has(a?.page ?? 1))).lines,
  };
}

/** Does the document have prices that a copy of the PDF would take along? */
export async function documentToontPrijzen(doc) {
  await wachtOpPostenlijst(doc);
  if (documentHeeftPrijzen(doc?.postenlijst, doc?.annotations)) return true;
  const bron = doc?.filePath ? getCachedPdfBytes(doc.filePath) : null;
  if (!bron?.length) return false;
  return pdfHeeftPrijzen(await PDFDocument.load(bron, { ignoreEncryption: true, updateMetadata: false }));
}

/**
 * Pages whose own content shows an amount of the item list (a flattened
 * schedule): that cannot be taken out, so it is reported.
 */
export async function paginasMetBedragen(doc) {
  await wachtOpPostenlijst(doc);
  if (!lijstHeeftPrijzen(doc?.postenlijst)) return [];
  const { pagesShowingAmounts } = await import('../posten/copy.js');
  return pagesShowingAmounts(doc);
}

/** The document as saving would write it, without prices (posten/copy.js). */
export async function kopieZonderPrijzen(doc) {
  const { bouwMomentopname } = await import('./saver.js');
  const { maakCjkFontKeten } = await import('./saver/cjk-fonts.js');
  return copyWithoutPrices(await bouwMomentopname(doc, { deelKopie: true }), { cjkFor: maakCjkFontKeten });
}

/** Save dialog for the target file, with a proposal next to the PDF. */
export async function kiesIfcxDoel(doc, achtervoegsel = '') {
  const map = doc?.filePath && !doc?.isUntitled ? doc.filePath.replace(/[^\\/]*$/, '') : '';
  const voorstel = `${map}${basisnaam(doc?.fileName || doc?.filePath)}${achtervoegsel}.${IFCX_EXTENSIE}`;
  return saveFileDialog(voorstel, [{ name: 'IFCX', extensions: [IFCX_EXTENSIE] }]);
}

/**
 * Exports the document to IFCX.
 * @param {object} doc  the active document
 * @param {{pad:string, paginas:number[], opties:{raster:boolean, tekst:boolean, annotaties:boolean, inhoud?:boolean, prijzen?:boolean, limieten?:object},
 *   metPdf?:boolean, voortgang?:(klaar:number, totaal:number)=>void, afgebroken?:()=>boolean}} o
 * @returns {Promise<{ok:true, pad:string, bytes:number, verslag:object} | {ok:false, code:string, error?:string, verslag?:object}>}
 */
export async function exporteerIfcx(doc, { pad, paginas, opties, metPdf = false, voortgang, afgebroken }) {
  // A protected document (password or permissions, #378): its decrypted
  // content never leaves the app as an unprotected copy (wachtwoord-pdf.js).
  // An IFCX file carries all page content.
  if (heeftBeveiligdeInhoud(doc)) return { ok: false, code: 'protected' };
  const bron = doc?.filePath ? getCachedPdfBytes(doc.filePath) : null;
  if (!bron?.length) return { ok: false, code: 'noBytes' };
  let pdf;
  try {
    pdf = await PDFDocument.load(bron, { ignoreEncryption: true, updateMetadata: false });
  } catch (e) {
    return { ok: false, code: 'failed', error: String(e?.message ?? e) };
  }
  const labels = await paginaLabels(doc);
  const gekozen = new Set(paginas?.length ? paginas : Array.from({ length: pdf.getPageCount() }, (_, i) => i + 1));
  const posten = await postenVan(doc, gekozen);
  let ingesloten = metPdf ? bron : null;
  if (metPdf && !opties.prijzen && (documentHeeftPrijzen(doc.postenlijst, doc.annotations) || pdfHeeftPrijzen(pdf))) {
    const kopie = await kopieZonderPrijzen(doc);
    if (!kopie.ok) return { ok: false, code: kopie.error };
    ingesloten = kopie.bytes;
  }
  const maten = (nr) => {
    const { breedte, hoogte } = bladKader(pdf.getPage(nr - 1));
    return { breedte, hoogte };
  };
  const { tekst, verslag } = await bouwIfcx(pdf, {
    paginas,
    labels,
    schaalVoor: (nr, kader) => meetschaalOp(nr, null, { breedte: kader.breedte, hoogte: kader.hoogte }),
    annotaties: doc.annotations || [],
    annotatieLagen: doc.annotationLayers || [],
    schaalOp: (ann) => meetschaalOp(ann.page ?? 1, ankerVan(ann), maten(ann.page ?? 1)),
    posten,
    pdfBytes: ingesloten,
    opties,
    bron: doc.fileName || null,
    voortgang,
    afgebroken,
    // Give the interface a moment between pages.
    wacht: () => new Promise((r) => setTimeout(r, 0)),
  });
  if (verslag.cancelled || tekst === null) return { ok: false, code: 'cancelled', verslag };
  const bytes = new TextEncoder().encode(tekst);
  await writeBinaryFileAtomic(pad, bytes);
  return { ok: true, pad, bytes: bytes.length, verslag };
}

export { waarschuwingTeksten } from './ifcx-document.js';
