import { state, getActiveDocument } from '../../core/state.js';
import { isTauri } from '../../core/platform.js';
import { meldingTekst } from '../../core/webfuncties.js';
import {
  openDialog, closeDialog, showMessage,
  openAppMenu, setAppMenuPanel as setActivePanel,
  setLoadingVisible as setVisible, setLoadingMessage as setMessage,
  setLoadingProgress as setProgress, setLoadingCancelHandler as setCancelHandler,
  setLoadingCancelDisabled as setCancelDisabled,
} from '../../bridge.js';
import i18next from '../../i18n/config.js';
import { magPrinten, beschrijfBeveiliging } from '../../pdf/document-beveiliging.js';
import { bronPad } from '../../pdf/wachtwoord-pdf.js';
import { zichtbareWaarden } from '../../pdf/documentgegevens.js';

// Show loading overlay. Met `voortgang` (0..1) een voortgangsbalk, met
// `annuleren` (functie) een knop Annuleren (ook Esc); zonder opties alleen de
// cirkel. `annulerenUit`: de knop blijft staan maar is uit (voorbij het punt
// zonder terugkeer, #766).
export function showLoading(message = 'Loading...', { voortgang = null, annuleren = null, annulerenUit = false } = {}) {
  setMessage(message);
  setProgress(Number.isFinite(voortgang) ? Math.max(0, Math.min(1, voortgang)) : null);
  setCancelHandler(() => (typeof annuleren === 'function' ? annuleren : null));
  setCancelDisabled(!!annulerenUit);
  setVisible(true);
}

// Hide loading overlay
export function hideLoading() {
  setVisible(false);
  setProgress(null);
  setCancelHandler(() => null);
  setCancelDisabled(false);
}

// ============================================
// About Panel (bridge to Solid app menu)
// ============================================

export function showAboutPanel() {
  openAppMenu();
  setActivePanel('about');
}

// ============================================
// Document Properties Dialog (Solid.js)
// ============================================

export async function showDocPropertiesDialog() {
  if (!getActiveDocument()?.pdfDoc) {
    showMessage(i18next.t('noDocumentOpen'));
    return;
  }

  const data = await gatherDocProperties();
  openDialog('doc-properties', data);
}

export function hideDocPropertiesDialog() {
  closeDialog('doc-properties');
}

async function gatherDocProperties() {
  const doc = getActiveDocument();
  // Het bestand van de gebruiker, niet een (ontsleutelde) werkkopie.
  const filePath = doc?.saveTargetPath || bronPad(doc) || '-';
  const fileName = filePath !== '-' ? filePath.split(/[\\/]/).pop() : '-';

  let fileSize = '-';
  if (filePath !== '-' && isTauri() && window.__TAURI__?.fs) {
    try {
      const stats = await window.__TAURI__.fs.stat(filePath);
      fileSize = formatFileSize(stats.size);
    } catch (e) {
      fileSize = '-';
    }
  }

  let title = '-', author = '-', subject = '-', keywords = '-';
  let creator = '-', producer = '-', pdfVersion = '-';
  let created = '-', modified = '-';

  try {
    const metadata = await doc.pdfDoc.getMetadata();
    const info = metadata.info || {};
    // Met wat in het eigenschappen-paneel is ingevuld (#1017).
    const zichtbaar = zichtbareWaarden(info, doc.documentgegevens);
    title = zichtbaar.title || '-';
    author = zichtbaar.author || '-';
    subject = zichtbaar.subject || '-';
    keywords = zichtbaar.keywords || '-';
    creator = zichtbaar.creator || '-';
    producer = info.Producer || '-';
    pdfVersion = info.PDFFormatVersion || '-';
    created = formatPdfDate(info.CreationDate) || '-';
    modified = formatPdfDate(info.ModDate) || '-';
  } catch (e) {
    console.error('Error getting PDF metadata:', e);
  }

  const pageCount = doc.pdfDoc.numPages || '-';

  let pageSize = '-';
  try {
    const page = await doc.pdfDoc.getPage(1);
    const viewport = page.getViewport({ scale: 1 });
    const widthMm = (viewport.width / 72 * 25.4).toFixed(1);
    const heightMm = (viewport.height / 72 * 25.4).toFixed(1);
    pageSize = `${viewport.width.toFixed(0)} x ${viewport.height.toFixed(0)} pts (${widthMm} x ${heightMm} mm)`;
  } catch (e) {
    // keep '-'
  }

  return {
    fileName, filePath, fileSize,
    title, author, subject, keywords, creator, producer,
    pdfVersion, pageCount, pageSize, created, modified,
    // Documentbeveiliging (#378): wat opslaan schrijft.
    security: beschrijfBeveiliging(doc?.beveiliging || null),
  };
}

function formatFileSize(bytes) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function formatPdfDate(pdfDate) {
  if (!pdfDate) return null;
  try {
    if (typeof pdfDate === 'string' && pdfDate.startsWith('D:')) {
      const dateStr = pdfDate.substring(2);
      const year = dateStr.substring(0, 4);
      const month = dateStr.substring(4, 6) || '01';
      const day = dateStr.substring(6, 8) || '01';
      const hour = dateStr.substring(8, 10) || '00';
      const min = dateStr.substring(10, 12) || '00';
      const sec = dateStr.substring(12, 14) || '00';
      const date = new Date(`${year}-${month}-${day}T${hour}:${min}:${sec}`);
      return date.toLocaleString();
    }
    return pdfDate;
  } catch (e) {
    return pdfDate;
  }
}

// ============================================
// New Document Dialog (Solid.js)
// ============================================

export function showNewDocDialog() {
  openDialog('new-doc');
}

export function hideNewDocDialog() {
  closeDialog('new-doc');
}

// ============================================
// Insert Page Dialog (Solid.js)
// ============================================

export function showInsertPageDialog() {
  if (!getActiveDocument()?.pdfDoc) {
    showMessage(i18next.t('noDocumentOpen'));
    return;
  }
  openDialog('insert-page');
}

export function hideInsertPageDialog() {
  closeDialog('insert-page');
}

// ============================================
// Extract Pages Dialog (Solid.js)
// ============================================

export function showExtractPagesDialog() {
  const activeDoc = getActiveDocument();
  if (!activeDoc?.pdfDoc) {
    showMessage(i18next.t('noDocumentOpen'));
    return;
  }
  openDialog('extract-pages', {
    currentPage: activeDoc.currentPage,
    totalPages: activeDoc.pdfDoc.numPages,
  });
}

export function hideExtractPagesDialog() {
  closeDialog('extract-pages');
}

// ============================================
// Merge PDFs Dialog (Solid.js)
// ============================================

export function showMergePdfsDialog() {
  if (!getActiveDocument()?.pdfDoc) {
    showMessage(i18next.t('noDocumentOpen'));
    return;
  }
  openDialog('merge-pdfs');
}

export function hideMergePdfsDialog() {
  closeDialog('merge-pdfs');
}

// ============================================
// Print Dialog (Solid.js)
// ============================================

export async function selectPrintArea() {
  const { startRegionScreenshot } = await import('../../tools/screenshot.js');
  const { maakUitsnede } = await import('../../pdf/print-huidige-weergave.js');
  const { weergaveRotatie } = await import('../../pdf/weergave-ruimte.js');
  startRegionScreenshot({ onSelect: ({ doc, pageNum, rect, pageW, pageH }) => {
    const uitsnede = maakUitsnede(rect, { breedte: pageW, hoogte: pageH }, weergaveRotatie(doc));
    if (uitsnede) showPrintDialog({ pageNum, uitsnede });
  } });
}

export function showPrintDialog(selectedArea = null) {
  // Een EPUB-boek drukt af via de leesweergave (epub/epub-druk-dialoog.js),
  // ook in de webversie: daar gaat het via het afdrukvenster van de browser.
  if (getActiveDocument()?.epub) {
    openDialog('epub-print', {});
    return;
  }
  // De webversie heeft geen spooler. De menu-ingang staat er uit, maar Ctrl+P
  // en het snelmenu komen hier ook langs: dan de ene melding in plaats van een
  // venster met een lege printerlijst (#456).
  if (!isTauri()) {
    showMessage(meldingTekst(i18next.t.bind(i18next), i18next.t('print')));
    return;
  }
  if (!getActiveDocument()?.pdfDoc) {
    showMessage(i18next.t('noDocumentOpen'));
    return;
  }
  // De rechten van een beveiligd document (#378) staan printen niet toe.
  if (!magPrinten(getActiveDocument())) {
    showMessage(i18next.t('protectedPdfNoPrint'));
    return;
  }
  openDialog('print', { selectedArea, currentPage: getActiveDocument()?.currentPage || 1 });
}

// Documentbeveiliging (#378): wachtwoorden en rechten, alleen op het bureaublad
// (Rust versleutelt). Ook voor een alleen-lezen beveiligd document: daar
// wordt de beveiliging juist vervangen of verwijderd.
export function showSecurityDialog() {
  if (!isTauri()) {
    showMessage(meldingTekst(i18next.t.bind(i18next), i18next.t('dialogs:protectPdf.title')));
    return;
  }
  if (!getActiveDocument()?.pdfDoc) {
    showMessage(i18next.t('noDocumentOpen'));
    return;
  }
  openDialog('protect-pdf');
}

export function hidePrintDialog() {
  closeDialog('print');
}

// ============================================
// Page Setup Dialog (Solid.js)
// ============================================

export function showPageSetupDialog() {
  openDialog('page-setup');
}

export function hidePageSetupDialog() {
  closeDialog('page-setup');
}

export { getPageSetupSettings } from '../../solid/components/dialogs/PageSetupDialog.jsx';

