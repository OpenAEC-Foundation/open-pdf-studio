// Original .ifcreport v1, with price and protected-document checks.
import { ifcEntityFor } from './ifc-entity.js';
import { saveFileDialog, writeBinaryFileAtomic } from '../core/platform.js';
import { heeftBeveiligdeInhoud } from './wachtwoord-pdf.js';
import { getCachedPdfBytes } from './loader.js';
import { getActiveDocument } from '../core/state.js';
import { kopieZonderPrijzen, documentToontPrijzen, paginasMetBedragen } from './ifcx-export.js';
import { openDialog } from '../solid/stores/dialogStore.js';
import { showConfirm } from '../ui/chrome/confirm-dialog.js';
import { tp } from '../posten/teksten.js';
import i18next from '../i18n/config.js';

/** 'without', 'with' or null (cancelled). */
const vraagPrijzen = () => new Promise((resolve) => openDialog('ifc-report-prices', { resolve }));

function _b64(bytes) {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

function maakRapport(doc, pdfB64) {
  const pages = [];
  const pageCount = doc.pdfDoc?.numPages ?? 1;
  for (let p = 1; p <= pageCount; p++) {
    const dims = doc.pageDims?.[p];
    pages.push({ num: p, widthPt: dims?.widthPt ?? null, heightPt: dims?.heightPt ?? null });
  }

  const entities = (doc.annotations || []).map(ifcEntityFor);
  const counts = {};
  for (const e of entities) counts[e.class] = (counts[e.class] || 0) + 1;

  return {
    header: {
      format: 'ifcx-report',
      version: '1.0',
      generator: 'open-pdf-studio',
      created: new Date().toISOString(),
      source: doc.fileName || null,
      units: 'pt (1/72 inch); real-world sizes in mm where noted',
    },
    document: { fileName: doc.fileName || null, pageCount, pages },
    summary: counts,
    entities,
    pdf: pdfB64
      ? { mimeType: 'application/pdf', encoding: 'base64', data: pdfB64 }
      : null,
  };
}

export async function exportIfcReport() {
  const doc = getActiveDocument();
  if (!doc?.pdfDoc) {
    alert(i18next.t('noDocumentOpen'));
    return;
  }
  if (heeftBeveiligdeInhoud(doc)) {
    alert(i18next.t('protectedPdfReadOnly', { ns: 'common' }));
    return;
  }
  const mislukt = (error) => alert(i18next.t('ifcExport.failed', { ns: 'dialogs', error }));
  try {
    let prijzen = false;
    const heeftPrijzen = await documentToontPrijzen(doc);
    if (heeftPrijzen) {
      const keuze = await vraagPrijzen();
      if (!keuze) return;
      prijzen = keuze === 'with';
    }
    if (!prijzen) {
      // A flattened schedule is page content: its amounts stay in the PDF.
      const paginas = await paginasMetBedragen(doc);
      if (paginas.length && !(await showConfirm({
        title: tp('copyTitle'), message: tp('copyPageAmounts', { pages: paginas.join(', ') }),
      }))) return;
    }
    const suggested = (doc.fileName || 'document').replace(/\.pdf$/i, '') + '.ifcreport';
    const target = await saveFileDialog(suggested, [{ name: 'IFC report', extensions: ['ifcreport'] }]);
    if (!target) return;
    let bytes = doc.filePath ? getCachedPdfBytes(doc.filePath) : null;
    if (!bytes?.length) return mislukt(i18next.t('ifcxExport.noBytes', { ns: 'dialogs' }));
    if (heeftPrijzen && !prijzen) {
      const kopie = await kopieZonderPrijzen(doc);
      if (!kopie.ok) return alert(tp('copyError.' + kopie.error));
      bytes = kopie.bytes;
    }
    const report = maakRapport(doc, _b64(new Uint8Array(bytes)));
    await writeBinaryFileAtomic(target, new TextEncoder().encode(JSON.stringify(report)));
  } catch (e) {
    console.error('[ifc-export] save failed:', e);
    mislukt(e?.message ?? e);
  }
}
