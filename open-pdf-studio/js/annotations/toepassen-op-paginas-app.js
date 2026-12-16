// Annotaties op andere pagina's toepassen (#1471): het app-deel. De regels
// staan in toepassen-op-paginas.js. Pagina's waarvan de annotaties nog niet
// geladen zijn, worden eerst geladen: anders zou opslaan ze overslaan of
// weigeren (zie laadAnnotatiesVoorPaginas).

import { getActiveDocument, imageCache } from '../core/state.js';
import { recordBulkAdd } from '../core/undo-manager.js';
import { generateImageId } from '../utils/helpers.js';
import { paginaViewport } from '../pdf/pagina-viewport.js';
import { annotationBounds } from './spatial-index.js';
import { applyMoveRigid } from './transforms.js';
import { redrawAnnotations, redrawContinuous } from './rendering.js';
import { showProperties, showMultiSelectionProperties } from '../ui/panels/properties-panel.js';
import i18next from '../i18n/config.js';
import { updateStatusMessage } from '../ui/chrome/status-bar.js';
import { isAlleenLezen } from '../pdf/wachtwoord-pdf.js';
import { splitsSelectie, kiesDoelpaginas, bouwKopieen } from './toepassen-op-paginas.js';

/**
 * De maat van elke genoemde pagina in annotatieruimte (paginaviewport op
 * schaal 1, zoals de loader die gebruikt). doc.pageDims is hier niet goed
 * genoeg: voor pagina's die nog niet getoond zijn staat daar de maat van de
 * eerste pagina.
 */
async function paginaMaten(doc, paginas) {
  const maten = new Map();
  for (const p of paginas) {
    try {
      const vp = paginaViewport(await doc.pdfDoc.getPage(p));
      if (vp.width > 0 && vp.height > 0) maten.set(p, { breedte: vp.width, hoogte: vp.height });
    } catch { /* onbekend: telt als gelijk, geen verschuiving */ }
  }
  return maten;
}

/** De geselecteerde annotaties in tekenvolgorde. */
export function huidigeSelectie(doc = getActiveDocument()) {
  const sel = doc?.selectedAnnotations?.length ? doc.selectedAnnotations : (doc?.selectedAnnotation ? [doc.selectedAnnotation] : []);
  const volgorde = new Map((doc?.annotations || []).map((a, i) => [a.id, i]));
  return [...sel].filter(Boolean).sort((a, b) => (volgorde.get(a.id) ?? Infinity) - (volgorde.get(b.id) ?? Infinity));
}

/**
 * Zet de geselecteerde annotaties (ook een vergrendelde: de bron blijft) op de
 * gekozen pagina's, als één ongedaan te maken stap.
 * @param {{ alles: boolean, paginas?: number[], alleenZelfdeFormaat?: boolean, ids?: string[] }} opties
 * @returns {Promise<{ ok: boolean, kopieen: number, paginas: number[], overgeslagen: number[], weggelaten: number, reden?: string }>}
 */
export async function pasToeOpPaginas({ alles, paginas = [], alleenZelfdeFormaat = false, ids = null } = {}) {
  const doc = getActiveDocument();
  const leeg = { ok: false, kopieen: 0, paginas: [], overgeslagen: [], weggelaten: 0 };
  if (!doc?.pdfDoc || isAlleenLezen(doc)) return { ...leeg, reden: 'geen-document' };
  let selectie = huidigeSelectie(doc);
  if (ids) {
    const gekozen = new Set(ids);
    selectie = (doc.annotations || []).filter((a) => gekozen.has(a.id));
  }
  const { toepasbaar, weggelaten } = splitsSelectie(selectie);
  if (!toepasbaar.length) return { ...leeg, weggelaten, reden: 'niets-te-kopieren' };
  const bronPagina = toepasbaar[0].page;
  const doelpaginas = kiesDoelpaginas({ alles, paginas, totaal: doc.pdfDoc.numPages, bron: bronPagina });
  if (!doelpaginas.length) return { ...leeg, weggelaten, reden: 'geen-paginas' };

  // Bestaande annotaties van de doelpagina's eerst in het model.
  const { laadAnnotatiesVoorPaginas } = await import('../pdf/loader.js');
  await laadAnnotatiesVoorPaginas(doc, doelpaginas);
  if (getActiveDocument() !== doc) return { ...leeg, reden: 'document-gewijzigd' };

  const maten = await paginaMaten(doc, [bronPagina, ...doelpaginas]);
  if (getActiveDocument() !== doc) return { ...leeg, reden: 'document-gewijzigd' };

  const { kopieen, paginas: gedaan, overgeslagen } = bouwKopieen({
    bronnen: toepasbaar,
    doelpaginas,
    bronPagina,
    maatVan: (p) => maten.get(p) ?? null,
    alleenZelfdeFormaat,
    grens: (a) => annotationBounds(a),
    verplaats: (a, dx, dy) => applyMoveRigid(a, dx, dy),
    naKloon: (kloon, bron) => {
      // Afbeeldingen en handtekeningen krijgen een eigen beeld-id, zoals bij plakken.
      if (kloon.type === 'image' || kloon.type === 'signature') {
        const nieuw = generateImageId();
        const beeld = imageCache.get(bron.imageId);
        if (beeld) imageCache.set(nieuw, beeld);
        kloon.imageId = nieuw;
      }
    },
  });
  if (!kopieen.length) return { ok: false, kopieen: 0, paginas: [], overgeslagen, weggelaten, reden: 'alles-overgeslagen' };

  doc.annotations.push(...kopieen);
  recordBulkAdd(kopieen);
  // De selectie blijft op het origineel; alleen opnieuw tekenen.
  if (doc.viewMode === 'continuous') redrawContinuous(); else redrawAnnotations();
  const sel = huidigeSelectie(doc);
  if (sel.length === 1) showProperties(sel[0]); else if (sel.length > 1) showMultiSelectionProperties();
  updateStatusMessage(i18next.t('dialogs:applyToPages.done', { count: kopieen.length }));
  return { ok: true, kopieen: kopieen.length, paginas: gedaan, overgeslagen, weggelaten };
}
