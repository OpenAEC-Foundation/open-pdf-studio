// Batch links (#1324) in the app: read the text of the pages, pick areas on a
// page, detect sheet numbers, preview and create the links as one undo step.
// The rules (lines, matching, areas, sheet numbers) live in
// batch-links-model.js; this file only talks to PDF.js and the document.
//
// The links are ordinary links of the app (annotations/link): they show,
// follow, edit, save and load like a link drawn by hand. Each carries the run
// it came from in `batchLink` (saved as /OPS_BatchLink), so a later run can
// remove them again.

import { createAnnotation } from '../annotations/factory.js';
import { nieuweLinkVelden } from '../annotations/link/link-model.js';
import { paginaViewport } from '../pdf/pagina-viewport.js';
import {
  BATCH_SLEUTEL, MAX_LINKS, regelsUitItems, woordenUitRegels, kiesBladnummer, bestemmingenUitBladnummers,
  normaliseerTermen, termenPatroon, zoekOpPagina, vakNaarApp, overlaptVeel, isBatchLink, normaliseerGebied,
} from './batch-links-model.js';

// Lines per page, per document and the bytes it was read from: reading a
// hundred sheets once is enough while the dialog is in use.
const _regels = new WeakMap(); // pdfDoc -> Map(page -> regels)

/** The text lines of a page in PDF space. */
export async function paginaRegels(doc, pageNum) {
  const pdf = doc.pdfDoc;
  let perPagina = _regels.get(pdf);
  if (!perPagina) {
    perPagina = new Map();
    _regels.set(pdf, perPagina);
  }
  if (perPagina.has(pageNum)) return perPagina.get(pageNum);
  const page = await pdf.getPage(pageNum);
  const inhoud = await page.getTextContent();
  const regels = regelsUitItems(inhoud.items);
  perPagina.set(pageNum, regels);
  return regels;
}

/**
 * The viewport of a page in app space: scale 1, with /Rotate and the turn the
 * user gave the page in the app, and /UserUnit taken out (paginaViewport).
 */
export async function appViewport(doc, pageNum) {
  const page = await doc.pdfDoc.getPage(pageNum);
  const extra = (((doc.pageRotations?.[pageNum] || 0) % 360) + 360) % 360;
  return paginaViewport(page, { scale: 1, rotation: (page.rotate + extra) % 360 });
}

/**
 * Let the user drag an area on a page. The area comes back in PDF space of
 * that page, so it applies at the same place on every other page.
 * @returns {Promise<{page:number, gebied:{left:number,bottom:number,right:number,top:number}}|null>}
 */
export async function kiesGebied(doc, hint) {
  const { kiesLabelGebied } = await import('../tools/tools/label-gebied-tool.js');
  const keuze = await kiesLabelGebied(hint);
  if (!keuze || !doc?.pdfDoc) return null;
  const viewport = await appViewport(doc, keuze.page);
  const r = keuze.rect;
  const a = viewport.convertToPdfPoint(r.x, r.y);
  const b = viewport.convertToPdfPoint(r.x + r.width, r.y + r.height);
  const rond = (n) => Math.round(n * 100) / 100;
  const gebied = normaliseerGebied({ left: rond(a[0]), bottom: rond(a[1]), right: rond(b[0]), top: rond(b[1]) });
  return gebied ? { page: keuze.page, gebied } : null;
}

/**
 * The sheet number of every page, read from `gebied` (PDF space), as rows
 * "number -> page". `dubbel` lists numbers found on more than one page.
 */
export async function detecteerBladnummers(doc, gebied, { isAfgebroken = () => false, bijVoortgang = null } = {}) {
  const aantal = doc.pdfDoc.numPages;
  const gevonden = [];
  for (let page = 1; page <= aantal; page++) {
    if (isAfgebroken()) break;
    const regels = await paginaRegels(doc, page);
    gevonden.push({ page, term: kiesBladnummer(woordenUitRegels(regels, [gebied])) });
    bijVoortgang?.(page, aantal);
  }
  return { ...bestemmingenUitBladnummers(gevonden), zonder: gevonden.filter((g) => !g.term).map((g) => g.page) };
}

/** The page labels of the document as rows "label -> page" (pages without a label are skipped). */
export function bestemmingenUitLabels(doc) {
  const labels = Array.isArray(doc?.pageLabels) ? doc.pageLabels : [];
  return bestemmingenUitBladnummers(labels.map((l, i) => ({ page: i + 1, term: String(l ?? '').trim() || null })));
}

/**
 * What a run would do, without touching the document.
 * @param {object} doc
 * @param {{ paginas:number[], gebieden:Array, rijen:Array, zelfOverslaan:boolean,
 *           oudeVerwijderen:boolean, bestaandeOverslaan:boolean }} opties
 * @returns {Promise<{ links:Array, zelf:number, bezet:number, oud:number, dubbel:string[],
 *   ongeldig:number, paginasMetTreffers:number, teVeel:boolean }>}
 *   `links` hold page, term, target and the app-space box
 */
export async function planBatchLinks(doc, opties, { isAfgebroken = () => false, bijVoortgang = null } = {}) {
  const aantal = doc.pdfDoc.numPages;
  const { termen, dubbel, ongeldig } = normaliseerTermen(opties.rijen, aantal);
  const patroon = termenPatroon(termen);
  const oude = (doc.annotations || []).filter(isBatchLink);
  // Links that stay: every link, minus the earlier batch links when those go.
  const blijvend = (doc.annotations || []).filter((a) => a.type === 'link' && !(opties.oudeVerwijderen && isBatchLink(a)));
  const links = [];
  let zelf = 0;
  let bezet = 0;
  let teVeel = false;
  const metTreffers = new Set();
  if (patroon) {
    const paginas = opties.paginas || [];
    for (let i = 0; i < paginas.length; i++) {
      if (isAfgebroken()) break;
      const page = paginas[i];
      const regels = await paginaRegels(doc, page);
      const uitkomst = zoekOpPagina(regels, termen, {
        page, gebieden: opties.gebieden, zelfOverslaan: opties.zelfOverslaan !== false, patroon,
      });
      zelf += uitkomst.zelf;
      if (uitkomst.treffers.length) {
        const viewport = await appViewport(doc, page);
        const naarApp = (x, y) => viewport.convertToViewportPoint(x, y);
        const opPagina = blijvend.filter((a) => a.page === page);
        for (const t of uitkomst.treffers) {
          const vak = vakNaarApp(t.vak, naarApp);
          if (!vak) continue;
          if (opties.bestaandeOverslaan !== false && opPagina.some((a) => overlaptVeel(a, vak))) {
            bezet++;
            continue;
          }
          if (links.length >= MAX_LINKS) {
            teVeel = true;
            break;
          }
          links.push({ page, term: t.term, target: t.target, vak });
          metTreffers.add(page);
        }
      }
      bijVoortgang?.(i + 1, paginas.length);
      if (teVeel) break;
    }
  }
  return {
    links, zelf, bezet, oud: oude.length, dubbel, ongeldig, termen: termen.length,
    paginasMetTreffers: metTreffers.size, teVeel,
  };
}

function herteken(doc) {
  import('../annotations/rendering.js').then((m) => {
    if (doc.viewMode === 'continuous') m.redrawContinuous();
    else m.redrawAnnotations();
  }).catch(() => {});
}

/**
 * Put the planned links in the document, and take the links of earlier runs
 * out when asked: one undo step for all of it.
 * @returns {{ added:number, removed:number, run:string|null }}
 */
export async function pasBatchLinksToe(gevraagd, plan, { oudeVerwijderen = false } = {}) {
  const [{ getActiveDocument }, undo] = await Promise.all([
    import('../core/state.js'),
    import('../core/undo-manager.js'),
  ]);
  // The undo history belongs to the active document; work on the document as
  // the state holds it, not on an older reference.
  const doc = getActiveDocument();
  if (!doc || (doc.id ?? null) !== (gevraagd?.id ?? null) || doc.pdfDoc !== gevraagd.pdfDoc) throw new Error('DOCUMENT_CHANGED');
  const weg = oudeVerwijderen ? doc.annotations.filter((a) => isBatchLink(a) && !a.locked) : [];
  if (!weg.length && !plan.links.length) return { added: 0, removed: 0, run: null };
  const run = `run-${Date.now().toString(36)}`;
  const nieuw = plan.links.map((l) => {
    const ann = createAnnotation(nieuweLinkVelden({
      page: l.page, vak: l.vak, doel: { kind: 'page', page: l.target, fit: 'fit' },
    }));
    ann[BATCH_SLEUTEL] = run;
    // The term shows as the tooltip and the comment of the link.
    ann.subject = l.term;
    return ann;
  });
  undo.beginUndoTransaction();
  try {
    if (weg.length) {
      undo.recordBulkDelete(weg);
      const wegIds = new Set(weg.map((a) => a.id));
      const blijft = doc.annotations.filter((a) => !wegIds.has(a.id));
      doc.annotations.splice(0, doc.annotations.length, ...blijft);
      if (doc.selectedAnnotations?.some((a) => wegIds.has(a.id))) {
        doc.selectedAnnotations = [];
        doc.selectedAnnotation = null;
      }
    }
    if (nieuw.length) {
      doc.annotations.push(...nieuw);
      undo.recordBulkAdd(nieuw);
    }
  } finally {
    undo.endUndoTransaction();
  }
  herteken(doc);
  return { added: nieuw.length, removed: weg.length, run };
}

/** Forget the text read for a document (after closing it, or for tests). */
export function vergeetTekst(doc) {
  if (doc?.pdfDoc) _regels.delete(doc.pdfDoc);
}
