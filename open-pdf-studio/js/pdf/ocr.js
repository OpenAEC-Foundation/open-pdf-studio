// OCR (Optical Character Recognition) orchestration: runs the preferred OCR
// engine (ocr-engines.js: an extension's or the built-in ocr_pdf_page Tauri
// command) across a document's pages and stores the results on the
// document so saver.js can write them out as an invisible, searchable text
// layer next time the file is saved (see saver/ocr-text-layer.js).
import { state, getActiveDocument } from '../core/state.js';
import { recordOcrPage, recordOcrPages } from '../core/undo-manager.js';
import { markDocumentModified } from '../ui/chrome/tabs.js';
import {
  startPrintProgress, updatePrintProgress, finishPrintProgress, failPrintProgress, sluitPrintProgress,
} from '../solid/stores/printProgressStore.js';
import i18next from '../i18n/config.js';
import { herkenPagina } from './ocr-engines.js';

// De voorkeursengine: die van een extensie of de ingebouwde Tesseract
// (ocr-engines.js, #970).
async function ocrOnePage(doc, pageIndex, lang) {
  return await herkenPagina(doc, pageIndex + 1, { lang });
}

// Capture the document and page before an asynchronous dialog action can yield.
export async function ocrCurrentPage(lang = 'auto', doc = getActiveDocument(), page = doc?.currentPage) {
  if (!doc?.filePath || !doc.pdfDoc || !Number.isInteger(page) || page < 1 || page > doc.pdfDoc.numPages) return;
  const pageIndex = page - 1;
  const pdf = doc.pdfDoc, path = doc.filePath;

  startPrintProgress(i18next.t('ocr.progress.page', { ns: 'statusbar', page }) || `Recognizing text on page ${page}...`);
  try {
    const words = await ocrOnePage(doc, pageIndex, lang);
    // A page/tab switch is harmless; replacing or closing the source is not.
    if (!state.documents.includes(doc) || doc.pdfDoc !== pdf || doc.filePath !== path) {
      sluitPrintProgress();
      return;
    }
    const oldWords = JSON.parse(JSON.stringify(doc.ocrResults[pageIndex + 1] || []));
    doc.ocrResults[pageIndex + 1] = words;
    recordOcrPage(doc, pageIndex + 1, oldWords, words);
    markDocumentModified(doc);
    finishPrintProgress(i18next.t('ocr.progress.done', { ns: 'statusbar', count: words.length }) || `Recognized ${words.length} words`);
  } catch (e) {
    console.warn('OCR failed:', e);
    failPrintProgress(i18next.t('ocr.progress.failed', { ns: 'statusbar' }) || 'Text recognition failed');
  }
}

/** OCR an explicit set of 1-based pages, or the whole document when omitted. */
export async function ocrAllPages(lang = 'auto', doc = getActiveDocument(), selection = null) {
  if (!doc?.filePath || !doc.pdfDoc) return;
  const count = doc.pdfDoc.numPages;
  const pages = selection == null ? null : [...new Set(selection)];
  if (pages && (!pages.length || pages.some(n => !Number.isInteger(n) || n < 1 || n > count))) return;
  const total = pages?.length ?? count;
  const pdf = doc.pdfDoc, path = doc.filePath;

  startPrintProgress(i18next.t('ocr.progress.starting', { ns: 'statusbar' }) || 'Recognizing text...');
  let totalWords = 0;
  // One undo step for the whole run, also when a later page fails.
  const changes = [];
  try {
    for (let i = 0; i < total; i++) {
      const pageNum = pages ? pages[i] : i + 1;
      updatePrintProgress(
        i18next.t('ocr.progress.page', { ns: 'statusbar', page: pageNum }) || `Recognizing text on page ${pageNum}...`,
        i / total,
      );
      const words = await ocrOnePage(doc, pageNum - 1, lang);
      if (!state.documents.includes(doc) || doc.pdfDoc !== pdf || doc.filePath !== path) {
        sluitPrintProgress();
        return;
      }
      const oldWords = JSON.parse(JSON.stringify(doc.ocrResults[pageNum] || []));
      doc.ocrResults[pageNum] = words;
      changes.push({ page: pageNum, oldWords, newWords: words });
      // Keep successful pages dirty even if a later page fails.
      markDocumentModified(doc);
      totalWords += words.length;
    }
    finishPrintProgress(i18next.t('ocr.progress.doneAll', { ns: 'statusbar', pages: total, count: totalWords }) || `Recognized ${totalWords} words across ${total} pages`);
  } catch (e) {
    console.warn('OCR failed:', e);
    failPrintProgress(i18next.t('ocr.progress.failed', { ns: 'statusbar' }) || 'Text recognition failed');
  } finally {
    if (changes.length && state.documents.includes(doc) && doc.pdfDoc === pdf && doc.filePath === path) {
      recordOcrPages(doc, changes);
    }
  }
}

/** Whether the current document has any unsaved OCR results (Format/Organize tab UI hook). */
export function hasOcrResults() {
  const doc = getActiveDocument();
  return !!(doc && doc.ocrResults && Object.keys(doc.ocrResults).length > 0);
}
