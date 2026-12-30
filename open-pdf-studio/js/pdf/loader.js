import { DOCUMENT_EXTENSIES } from './document-extensies.js';
import { openOmzetten } from './open-omzetten.js';
import { sharpenPageRgba } from './render-sharpen-pref.js';
import { state, getNextUntitledName, getActiveDocument } from '../core/state.js';
import { showLoading, hideLoading } from '../ui/chrome/dialogs.js';
import { updateAllStatus } from '../ui/chrome/status-bar.js';
import { setViewMode } from './renderer.js';
import { indelingVan } from '../core/standaard-weergave.js';
import { generateThumbnails, refreshActiveTab } from '../ui/panels/left-panel.js';
import { createTab, closeTab, updateWindowTitle, markDocumentModified } from '../ui/chrome/tabs.js';
import { bereidTekstvakFontsVoor } from './loader/tekstvak-lettertype.js';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'virtual:opds-pdfjs-worker-url';
import { isTauri, isMobile, heeftRustRenderer, readBinaryFile, openFileDialog, lockFile, unlockFile, leesHostPad, invoke } from '../core/platform.js';
import { leesDocument, vergrendelDocument, OpenBestandFout } from './bestand-openen.js';
import { PDFDocument, PDFName } from 'pdf-lib';
import { resetAnnotationStorage } from './form-layer.js';
import { addRecentFile, getRecentFiles } from '../mobile/recent-files.js';
import { resumeReaderTracking } from './reader-mode-view.js';
import { extractFileName } from '../core/platform.js';
import { foutBericht } from '../core/fout-bericht.js';
import { bestandsnaamUitPad } from '../core/bestandsnaam.js';
import i18next from '../i18n/config.js';
import { showMessage, refreshAnnotationLayers } from '../bridge.js';
import { verifieerHandtekeningen } from './handtekeningen/verificatie.js';
import { onthoudOpgeslagenVersie } from './handtekeningen/opgeslagen-versie.js';

// Sub-module imports
import { extractStampImagesHybrid } from './loader/image-extraction.js';
import { createStempelRender } from './loader/stempel-beeld-rust.js';
import { paginaViewport } from './pagina-viewport.js';
import { zetPaginaAnnotatiesOm } from './loader/annotaties-omzetten.js';
import { loadIfNeeded } from './queued-load.js';
import { leesAnnotatieLagen, pasGelezenLagenToe } from './saver/annotatie-lagen.js';
import { voegAnnotatiesToe } from './loader/annotaties-toevoegen.js';
import { laadHostingKern, raaktHosting } from '../plattegrond/hosting-haak.js';
import { pdfjsBronnen } from '../core/basis-url.js';
import { GAST_MODUS } from '../core/gehost.js';
import { maakBlobWorker } from '../core/blob-worker.js';
import { isWachtwoordFout, vraagEnOntsleutel, markeerBeveiligd, isAlleenLezen, isBeveiligdDocument, bronPad } from './wachtwoord-pdf.js';
import { beveiligingUitSessie, onbekendeBeveiliging } from './document-beveiliging.js';
import { onthoudSessie } from './beveiliging-toepassen.js';


// Convert one batch of pdf.js annotations and push them to doc.annotations.
// Het omzetten zelf, met de aanhaallijnen, statussen, antwoorden en
// koppelingen tussen annotaties, staat in loader/annotaties-omzetten.js.
// De hele reeks gaat pas aan het eind, in één keer, in doc.annotations (zie
// annotaties-toevoegen.js): losse pushes lieten per annotatie alles opnieuw
// rekenen wat de lijst leest.
async function _convertAndPushAnnotations(annots, pageNum, viewport, stampImageMap, annotColorMap, doc, page) {
  if (annotColorMap?.uiterlijken?.size) {
    const bron = doc.pdfDoc;
    const loadId = doc._annotationLoadId;
    const actueel = () => doc.pdfDoc === bron && doc._annotationLoadId === loadId && state.documents.includes(doc);
    bereidTekstvakFontsVoor(page, annots, annotColorMap.uiterlijken, pdfjsLib, actueel, async () => {
      const { redrawAnnotations, redrawContinuous } = await import('../annotations/rendering.js');
      if (!actueel() || doc !== getActiveDocument()) return;
      if (doc.viewMode === 'continuous') redrawContinuous();
      else if (doc.currentPage === pageNum) redrawAnnotations();
    });
  }
  const eerder = doc.annotations.length;
  voegAnnotatiesToe(doc, await zetPaginaAnnotatiesOm(annots, pageNum, viewport, stampImageMap, annotColorMap));
  // Gehoste deuren en ramen (#1229): het meebewegen met de wand laadt pas
  // als een document er een heeft. Alleen wat er nu bij kwam wordt bekeken.
  for (let i = eerder; i < doc.annotations.length; i++) {
    if (raaktHosting(doc.annotations[i])) { laadHostingKern(); break; }
  }
  // Links van de app (#953): de linklaag van deze pagina kan al staan; haal
  // hun klikvlak uit het bestand eruit, de app volgt ze zelf.
  if (annots.some((a) => a?.subtype === 'Link') && typeof document !== 'undefined') {
    import('./link-layer.js').then((m) => m.verbergAppLinks(doc)).catch(() => {});
  }
}

// Cache for original PDF bytes (used by saver to avoid re-reading)
const originalBytesCache = new Map(); // filePath -> Uint8Array

export function getCachedPdfBytes(filePath) {
  return originalBytesCache.get(filePath);
}

export function setCachedPdfBytes(filePath, bytes) {
  originalBytesCache.set(filePath, bytes);
}

// The bytes of a document as they were before its last save, so Compare can
// set the saved version against the one before it (#465). Only the last one
// per path is kept.
const previousSavedBytes = new Map(); // filePath -> Uint8Array

export function rememberPreviousPdfBytes(filePath) {
  const bytes = originalBytesCache.get(filePath);
  if (bytes && bytes.length) previousSavedBytes.set(filePath, bytes);
}

export function getPreviousPdfBytes(filePath) {
  return previousSavedBytes.get(filePath) || null;
}

/**
 * Reload a document's pdfDoc from new bytes (used by Find & Replace).
 * Updates the pdf.js document object without reloading the entire UI.
 */
export async function reloadDocumentFromBytes(doc, bytes) {
  if (!doc) return;

  doc._sharedPdfLibDoc = null;
  doc._sharedPdfLibDocPromise = null;

  // Replace the pdf.js document with one loaded from the new bytes
  doc.pdfDoc = await pdfjsLib.getDocument({
    data: bytes.slice(), // copy — pdf.js transfers the buffer
    ...pdfjsBronnen(),
    isEvalSupported: false,
    verbosity: 0,
  }).promise;

  doc.modified = true;
}

export function clearCachedPdfBytes(filePath) {
  if (filePath) {
    originalBytesCache.delete(filePath);
  } else {
    originalBytesCache.clear();
  }
}

// Vite serves/emits the pinned worker with the PostScript progress (#839),
// zero-size initial font (#878), XRef stream offset (#638), 32-bit sampled
// function (#949) and bidi combining-mark (#957) backports
// (scripts/pdfjs-postscript-progress.mjs).
// The build hashes the patched bytes; dev retains a same-origin /node_modules/
// URL so a fresh WebView cannot hit the historical /@fs/ access failure.
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

// Gehoste bouw (#704): in de werkplek (opaque origin) start PDF.js zijn
// worker niet zelf; hij zou een module-worker uit een blob maken, en die
// weigert Chromium daar. Eén klassieke blob-worker die de worker uit de
// bundel laadt (core/blob-worker.js), gedeeld door alle documenten.
if (import.meta.env?.MODE === GAST_MODUS && typeof Worker !== 'undefined') {
  try {
    pdfjsLib.GlobalWorkerOptions.workerPort = maakBlobWorker(pdfjsLib.GlobalWorkerOptions.workerSrc, { type: 'module' });
  } catch (e) {
    console.warn('[loader] PDF.js-worker uit een blob niet gestart; PDF.js valt terug op de hoofdthread:', e);
  }
}

/**
 * Wrap doc.pdfDoc.getPage with a recovery layer that re-loads the doc when
 * PDF.js's shared-static PagesMapper rejects a valid page (see callsite for
 * full bug description). The recovery rebinds `doc.pdfDoc` to a freshly
 * loaded WorkerTransport whose PagesMapper static reflects THIS doc's
 * numPages. Re-attaches the wrapper to the new pdfDoc so the next bug hit
 * also recovers automatically.
 */
function _attachPdfDocGetPageRecovery(doc, filePath) {
  if (!doc?.pdfDoc) return;
  const orig = doc.pdfDoc.getPage.bind(doc.pdfDoc);
  doc.pdfDoc.getPage = async function (pageNum) {
    try {
      return await orig(pageNum);
    } catch (e) {
      const msg = e?.message || '';
      if (msg === 'Invalid page request.' && Number.isInteger(pageNum)
          && pageNum > 0 && pageNum <= doc.pdfDoc.numPages) {
        console.warn(`[loader] PDF.js pagesMapper out of sync (numPages=${doc.pdfDoc.numPages}, requested ${pageNum}); reloading doc to reset.`);
        const cached = originalBytesCache.get(filePath);
        if (!cached) throw e;
        const fresh = await pdfjsLib.getDocument({
          data: cached.slice(),
          ...pdfjsBronnen(),
          isEvalSupported: false,
          verbosity: 0,
        }).promise;
        doc.pdfDoc = fresh;
        _attachPdfDocGetPageRecovery(doc, filePath); // protect future calls
        return await doc.pdfDoc.getPage(pageNum);
      }
      throw e;
    }
  };
}

// ─── PDF/A compliance bar ──────────────────────────────────────────────────────

async function checkPdfACompliance(doc) {
  try {
    if (!doc || !doc.pdfDoc) return;
    const meta = await doc.pdfDoc.getMetadata();
    const metadata = meta && meta.metadata;
    if (!metadata) return;
    const part = metadata.get('pdfaid:part');
    const conformance = metadata.get('pdfaid:conformance');
    if (part) {
      doc.pdfaCompliance = { part, conformance: conformance || null };
      // Only show bar if this document is active
      if (state.documents[state.activeDocumentIndex] === doc) {
        showPdfABar(part, conformance, doc);
      }
    }
  } catch (e) {
    // Metadata not available – ignore
  }
}

function showPdfABar(part, conformance, doc) {
  if (!doc) return;
  if (doc.pdfADismissed) return;
  // Met een wachtwoord geopend: die balk zegt het al, en bewerken inschakelen
  // kan daar niet.
  if (isBeveiligdDocument(doc)) return;
  const label = `PDF/A-${part}${conformance ? conformance.toLowerCase() : ''}`;
  import('../solid/stores/pdfaBarStore.js').then(m => m.showPdfABar(label));

  // Disable annotation tool buttons
  import('../tools/manager.js').then(m => m.updatePdfAToolState());
}

export function hidePdfABar() {
  import('../solid/stores/pdfaBarStore.js').then(m => m.hidePdfABar());
}

/**
 * Bewerken inschakelen in een PDF/A-document. `opslaan` is de keuze uit de
 * waarschuwing (#379): 'herconverteer' maakt bij opslaan weer PDF/A,
 * 'verwijder' slaat op als gewone PDF.
 */
export function dismissPdfAForActiveDoc(opslaan = 'herconverteer') {
  const activeDoc = state.documents[state.activeDocumentIndex];
  if (activeDoc) {
    activeDoc.pdfADismissed = true;
    activeDoc.pdfaOpslaan = opslaan === 'verwijder' ? 'verwijder' : 'herconverteer';
  }
  hidePdfABar();
  import('../tools/manager.js').then(m => m.updatePdfAToolState());
}

// Is the active document read-only? PDF/A while editing has NOT been enabled,
// and always for a PDF that was opened with a password (wachtwoord-pdf.js).
// The name stays: every tool, ribbon button and palette gates on it.
export function isPdfAReadOnly() {
  return isAlleenLezen(state.documents[state.activeDocumentIndex]);
}

// Desktop: Rust ontsleutelt het origineel met `wachtwoord` (leeg voor een
// bestand dat zonder wachtwoord opent maar rechten heeft) naar een werkkopie
// en neemt de beveiliging over (#378). Geeft { filePath, pdfDoc, bytes, security }.
async function _openUitWerkkopie(origineelPad, wachtwoord) {
  const { path: kopie, security } = await invoke('open_protected_pdf', { path: origineelPad, password: wachtwoord });
  try {
    const data = await readBinaryFile(kopie);
    if (!data) throw new Error('File system access not available');
    const bytes = new Uint8Array(data);
    const pdfDoc = await pdfjsLib.getDocument({
      data: bytes.slice(), // PDF.js neemt de buffer over
      ...pdfjsBronnen(),
      isEvalSupported: false,
      verbosity: 0,
    }).promise;
    return { filePath: kopie, pdfDoc, bytes, security: security || null };
  } catch (e) {
    _laatWerkkopieLos({ filePath: kopie, security }, origineelPad);
    throw e;
  }
}

/** Een werkkopie (en haar beveiligingssessie) die niet gebruikt wordt, loslaten. */
function _laatWerkkopieLos(beveiligd, origineelPad) {
  if (beveiligd?.filePath && beveiligd.filePath !== origineelPad) {
    invoke('release_protected_pdf', { path: beveiligd.filePath }).catch(() => {});
  }
  if (beveiligd?.security?.handle) {
    invoke('pdf_security_release', { handles: [beveiligd.security.handle] }).catch(() => {});
  }
}

// Een PDF met een openingswachtwoord: het wachtwoord vragen en het document
// openen. In de desktop-app maakt Rust een ontsleutelde werkkopie (alle
// renderpaden werken op pad); in de browser ontsleutelt PDF.js zelf.
// Geeft { filePath, pdfDoc, bytes, security } of null (geannuleerd of tabblad dicht).
async function _openMetWachtwoord(origineelPad, isClosed) {
  const naam = extractFileName(origineelPad) || origineelPad || '';
  const { metWachtwoordDialoog, vraagWachtwoord } = await import('../solid/stores/wachtwoordDialoogStore.js');
  hideLoading();
  return metWachtwoordDialoog(() => vraagEnOntsleutel({
    vraag: ({ verkeerd }) => (isClosed() ? null : vraagWachtwoord({ fileName: naam, verkeerd })),
    ontsleutel: async (wachtwoord) => {
      if (isTauri()) return _openUitWerkkopie(origineelPad, wachtwoord);
      // Browser: geen werkkopie; PDF.js opent de bytes met het wachtwoord
      // (een onjuist wachtwoord geeft weer een PasswordException).
      const bron = originalBytesCache.get(origineelPad);
      if (!bron) throw new Error('PDF bytes not available');
      const pdfDoc = await pdfjsLib.getDocument({
        data: bron.slice(),
        password: wachtwoord,
        ...pdfjsBronnen(),
        isEvalSupported: false,
        verbosity: 0,
      }).promise;
      return { filePath: origineelPad, pdfDoc, bytes: null };
    },
  }));
}

// Load PDF from file path into a specific document by index.
// Optional preloadedData (Uint8Array) bypasses FS plugin read.
export async function loadPDF(filePath, docIndex, preloadedData = null) {
  const doc = state.documents[docIndex];
  if (!doc) return;

  // Een EPUB is geen PDF: hij opent in de leesweergave, in hetzelfde tabblad.
  // Zo bereiken alle open-routes (bestandskiezer, slepen, opstart, tweede
  // instantie, recente bestanden, sessieherstel) hem zonder eigen tak.
  if (/\.epub$/i.test(String(filePath || ''))) {
    const { openEpubInTab } = await import('../epub/epub-openen.js');
    await openEpubInTab(filePath, docIndex, preloadedData);
    return;
  }

  // Guard against loading into a document that's already loading
  if (doc._isLoading) return;
  doc._isLoading = true;

  // Helper: check if this document is the currently active one
  const isActive = () => state.documents[state.activeDocumentIndex] === doc;
  // Helper: check if document was closed during async operations
  const isClosed = () => !state.documents.includes(doc);

  try {
    const _t0 = performance.now();
    console.log('[PERF] ===== loadPDF START =====', filePath);
    if (isActive()) showLoading('Loading PDF...');

    // Ensure Tauri FS scope access for this file path (needed for Rust backend)
    if (filePath && window.__TAURI__) {
      try { await window.__TAURI__.core.invoke('allow_fs_scope', { path: filePath }); } catch {}
    }

    // ─── COLD-OPEN PARALLEL PRE-RENDER ───────────────────────────────────────
    // PDF.js getDocument burns 500-1000 ms on construction PDFs (24 MB NKD1a:
    // ~590 ms) just parsing xref/catalog/page-tree, blocking the first-page
    // render. But Rust render_pdf_page doesn't need PDF.js — it reads the
    // file itself (std::fs) and renders via PDFium. By firing it in parallel
    // with the JS file-read + getDocument, we can paint a bitmap PREVIEW of
    // page 1 hundreds of ms before the proper render runs. The proper
    // vector/raster path paints over it once PDF.js is ready; for vector
    // pages the bitmap is harmlessly overdrawn by sharper vector commands.
    //
    // Race / correctness:
    //   - !isActive() (user switched tab during async) → skip paint
    //   - doc.pdfDoc already set (proper render won the race) → skip paint
    //   - Pre-render fails (parse error, etc.) → silent, normal flow continues
    //   - scale=1.0 means w pixels = w points; viewport stretches to user zoom
    //   - originX/originY assumed 0; if MediaBox origin is non-zero (rare),
    //     preview is briefly mis-positioned by a few pt — corrected once
    //     proper render fires
    let _preT0 = performance.now();
    // Zware pagina's (grote content-stream) slaan de pre-render over: een
    // whole-page render kost daar SECONDEN en zou — gepind op één worker —
    // vóór de progressieve tegels in de rij staan. Het progressieve pad
    // levert de eerste content daar zelf. (isHeavyPage cachet per bestand;
    // de check zelf kost ~100 ms eenmalig.)
    // Het Rust-pad (PDFium, lopdf) bestaat alleen op het bureaublad; mobiel
    // slaat pre-render, analyse en prefetch over en tekent met PDF.js (#593).
    const _rustPad = heeftRustRenderer();
    let _skipPre = false;
    if (filePath && _rustPad) {
      try {
        const prog = await import('./progressive-render.js');
        _skipPre = !!(state.preferences && state.preferences.progressiveRender)
          && await prog.isHeavyPage(filePath, 1);
        if (_skipPre) console.log('[prog-guard] zware pagina → cold-open pre-render overgeslagen');
        // Ook onder de prog-drempel kan een whole-page render op 1.0 lang duren
        // (veel clip-paden), en hij staat dan vóór de snelle eerste-weergave
        // van de viewport op dezelfde worker (first-view-preview.js).
        if (!_skipPre) {
          const fv = await import('./first-view-preview.js');
          if (fv.skipsColdOpenPreRender(await prog.pageContentBytes(filePath, 1))) {
            _skipPre = true;
            console.log('[prog-guard] grote content → cold-open pre-render overgeslagen');
          }
        }
      } catch {}
    }
    // The pre-render is an optimisation, not a requirement: when the PDFium
    // worker pool hasn't finished spawning (cold start via file association),
    // it would fall back to an in-process parse in the main process while
    // PDF.js parses the same bytes — on large documents that doubles peak
    // memory during boot and can take the whole load down. Skip it then.
    let _poolReady = false;
    if (filePath && _rustPad && !_skipPre) {
      try { _poolReady = await invoke('worker_pool_ready'); } catch { _poolReady = false; }
      if (!_poolReady) console.log('[prog-guard] worker pool not ready → cold-open pre-render skipped');
    }
    if (filePath && _rustPad && !_skipPre && _poolReady) {
      const { renderPdfPage: _renderPdfPage } = await import('./engine-router.js');
      _renderPdfPage({
        path: filePath,
        pageIndex: 0,
        scale: 1.0,
        rotation: 0,
        sharpen: true,
      }).then(async (rgbaData) => {
        if (!rgbaData || isClosed() || doc.pdfDoc || !isActive()) return;
        try {
          const bytes = rgbaData instanceof Uint8Array ? rgbaData : new Uint8Array(rgbaData);
          if (bytes.length <= 8) return;
          const view = new DataView(bytes.buffer, bytes.byteOffset, 8);
          const w = view.getUint32(0, true);
          const h = view.getUint32(4, true);
          const rgba = sharpenPageRgba(new Uint8ClampedArray(bytes.buffer, bytes.byteOffset + 8, bytes.length - 8), w, h);
          const imageData = new ImageData(rgba, w, h);
          const bitmap = await createImageBitmap(imageData);
          if (isClosed() || doc.pdfDoc || !isActive()) { bitmap.close(); return; }
          const vp = await import('./pdf-viewport.js');
          vp.setPage(filePath, 1, w, h, 0, 0, 0);
          window.__pdfViewport.currentBitmap = bitmap;
          window.__pdfViewport.pageType = 'raster';
          window.__pdfViewport.dirty = true;
          console.log(`[PERF] cold-open preview painted: ${(performance.now() - _preT0).toFixed(0)}ms (${w}x${h})`);
        } catch (e) {
          console.warn('[PERF] cold-open preview paint failed:', e?.message ?? e);
        }
      }).catch((e) => {
        if (e?.renderCancelled) return; // another document was opened meanwhile (#506)
        console.warn('[PERF] cold-open pre-render failed:', e?.message ?? e);
      });
    }

    let typedArray;

    if (preloadedData) {
      // Use pre-loaded bytes (e.g. from virtual printer capture, or browser file input)
      typedArray = preloadedData instanceof Uint8Array ? preloadedData : new Uint8Array(preloadedData);
    } else {
      // Bureaublad: Rust leest het bestand zelf (delen voor lezen, schrijven
      // en verwijderen, buiten de fs-scope om; een bestand dat alleen online
      // staat wordt daarbij opgehaald) en vergrendelt het pas daarna, zodat de
      // vergrendeling het ophalen door de synchronisatie-app niet blokkeert.
      // Lukt vergrendelen niet, dan opent het alleen-lezen (#1005).
      // Mobiel (content://-URI's) en de webversie lezen zoals altijd.
      const bureaublad = isTauri() && !isMobile() && !leesHostPad(filePath);
      let data;
      if (bureaublad) {
        data = await leesDocument(filePath, {
          invoke,
          leesTerugval: readBinaryFile,
          t: (k, o) => i18next.t(k, o),
        });
        if (isClosed()) return;
        const vergrendeling = await vergrendelDocument(filePath, { invoke, vergrendelTerugval: lockFile });
        if (isClosed()) {
          unlockFile(filePath).catch(() => {});
          return;
        }
        doc.bestandAlleenLezen = vergrendeling.alleenLezen ? { reden: vergrendeling.reden } : null;
        if (vergrendeling.fout) console.warn('[open] file not locked, opened read-only:', vergrendeling.fout);
      } else {
        // Read file using Tauri fs plugin or web file cache
        data = await readBinaryFile(filePath);
      }
      if (isClosed()) return;
      if (!data) throw new Error('File system access not available');
      // leesDocument geeft al een eigen array; de andere routes kunnen een
      // gedeelde array geven (de bestandscache van de webversie) die pdf.js
      // anders zou overdragen en leegmaken: die kopiëren zoals altijd.
      typedArray = bureaublad ? data : new Uint8Array(data);
    }
    // PDF.js draagt de invoerbuffer over aan de worker. Bewaar de eigen
    // kopie van deze laadopdracht, ook als een ander tabblad het pad heropent.
    const geladenBytes = typedArray.slice();
    originalBytesCache.set(filePath, geladenBytes);
    console.log(`[PERF] File read done: ${(performance.now() - _t0).toFixed(0)}ms, size: ${typedArray.length} bytes`);

    // Load PDF using pdf.js (this transfers the buffer to a worker)
    let pdfDoc;
    let beveiligd = null;
    let gevraagd = false;
    try {
      pdfDoc = await pdfjsLib.getDocument({
        data: typedArray,
        ...pdfjsBronnen(),
        isEvalSupported: false,
        verbosity: 0,
      }).promise;
    } catch (fout) {
      // Een openingswachtwoord: vragen, en dan openen uit een ontsleutelde
      // werkkopie (bewerkbaar als de beveiliging terug te schrijven is, #378).
      // Annuleren sluit het tabblad stil.
      if (!isWachtwoordFout(fout) || isClosed()) throw fout;
      beveiligd = await _openMetWachtwoord(filePath, isClosed);
      gevraagd = true;
      if (!beveiligd || isClosed()) {
        if (beveiligd) {
          // Tabblad intussen gesloten: niets vasthouden.
          try { beveiligd.pdfDoc?.destroy?.(); } catch { /* best effort */ }
          _laatWerkkopieLos(beveiligd, filePath);
        }
        if (!isClosed()) {
          const index = state.documents.indexOf(doc);
          if (index !== -1) await closeTab(index, true);
        }
        return;
      }
    }
    // Versleuteld maar zonder openwachtwoord (alleen rechten, #378): PDF.js en
    // PDFium openen het, maar pdf-lib kan het niet opslaan. Ook zo'n bestand
    // opent uit een ontsleutelde werkkopie, zodat bewerken en opslaan de
    // beveiliging behouden. Lukt dat niet, dan blijft het zoals het was.
    if (!beveiligd && isTauri() && _rustPad && filePath && !preloadedData) {
      let versleuteld = false;
      try {
        versleuteld = (await pdfDoc.getMetadata())?.info?.EncryptFilterName === 'Standard';
      } catch { versleuteld = false; }
      if (versleuteld && !isClosed()) {
        try {
          const r = await _openUitWerkkopie(filePath, '');
          if (isClosed()) {
            try { r.pdfDoc?.destroy?.(); } catch { /* best effort */ }
            _laatWerkkopieLos(r, filePath);
            return;
          }
          try { await (pdfDoc.loadingTask || pdfDoc).destroy(); } catch { /* best effort */ }
          beveiligd = r;
        } catch (e) {
          console.warn('[beveiliging] werkkopie van een beveiligd bestand mislukt:', e?.message || e);
        }
      }
    }
    if (beveiligd) {
      const origineelPad = filePath;
      // Desktop: de beveiliging van het origineel (een sessie om terug te
      // schrijven, of alleen een beschrijving). Onleesbaar: alleen-lezen.
      const beveiliging = isTauri()
        ? (beveiligingUitSessie(beveiligd.security) || onbekendeBeveiliging({ openWachtwoord: gevraagd }))
        : null;
      markeerBeveiligd(doc, origineelPad, { gevraagd, beveiliging });
      onthoudSessie(doc, beveiligd.security?.handle);
      if (beveiligd.bytes) {
        // De versleutelde bytes van het origineel zijn niet meer nodig.
        originalBytesCache.delete(origineelPad);
        originalBytesCache.set(beveiligd.filePath, beveiligd.bytes);
      }
      // Vanaf hier rendert alles uit de werkkopie; tabblad, recente bestanden
      // en sessie gebruiken het originele pad (bronPad).
      filePath = beveiligd.filePath;
      pdfDoc = beveiligd.pdfDoc;
      if (isActive()) showLoading('Loading PDF...');
    }
    doc.pdfDoc = pdfDoc;
    if (isClosed()) return;
    if (!beveiligd) onthoudOpgeslagenVersie(doc, geladenBytes);
    console.log(`[PERF] PDF.js getDocument done: ${(performance.now() - _t0).toFixed(0)}ms, pages: ${doc.pdfDoc.numPages}`);

    // ─── PDF.js v5.4 multi-doc pagesMapper RECOVERY PATCH ─────────────────
    // PDF.js 5.4 introduced a regression: PagesMapper.#pagesNumber is a
    // STATIC class field shared across all WorkerTransport instances. The
    // GetDoc message handler does
    //   this.#pagesMapper.pagesNumber = pdfInfo.numPages;
    // which OVERWRITES the static every time a new doc loads. After
    // opening a 5-page doc and then switching back to a 7-page doc,
    // pdfDoc.numPages still says 7 but pagesMapper says 5 — getPage(6)
    // and getPage(7) reject with "Invalid page request."
    //
    // We can't access the private static directly. Recovery: when getPage
    // fails for a page within doc.numPages, re-load the doc via
    // pdfjsLib.getDocument which re-runs the GetDoc handler and resets
    // pagesMapper to the correct count. ~500 ms cost on recovery only.
    _attachPdfDocGetPageRecovery(doc, filePath);

    // ─── BACKGROUND ANALYZE PRE-WARM ─────────────────────────────────────
    // analyze_page_type is what makes per-page navigation feel slow on
    // construction PDFs — the lopdf operator decoder takes 500-2800 ms per
    // huge content-stream page (NKD1a p2: ~2787 ms). Even with the new
    // size-shortcut in analyze_page_type, the FIRST call to each page still
    // pays the dict + size check. Fire one batch invoke for all pages in
    // parallel (rayon on the Rust side, populates PageTypeCache) so by the
    // time the user navigates anywhere, the result is a cached HashMap
    // lookup. Total batch cost on NKD1a: ~50 ms total instead of ~600 ms
    // × 7 pages sequentially as the user scrolls.
    if (filePath && _rustPad && doc.pdfDoc.numPages > 1) {
      const _abT0 = performance.now();
      const allPages = Array.from({ length: doc.pdfDoc.numPages }, (_, i) => i);
      window.__TAURI__.core.invoke('analyze_page_type_batch', {
        path: filePath,
        pageIndices: allPages,
      }).then(async (results) => {
        // Populate the JS-side cache so renderer.js skips the analyze IPC
        // entirely on subsequent navigations — critical because during
        // cold-open the IPC queue is saturated by thumbnail invokes and
        // a single analyze invoke can wait 1+ second despite the Rust
        // cache being warm.
        try {
          const ptcMod = await import('./page-type-cache.js');
          ptcMod.cacheBatchResults(filePath, results);
        } catch (e) {
          console.warn('[PERF] page-type-cache populate failed:', e?.message ?? e);
        }
        console.log(`[PERF] analyze_page_type_batch ${doc.pdfDoc.numPages} pages: ${(performance.now() - _abT0).toFixed(0)}ms ` +
          `(vector=${results.filter(r => r === 'vector').length}, tile=${results.filter(r => r === 'tile').length})`);
      }).catch((e) => {
        console.warn('[PERF] analyze_page_type_batch failed:', e?.message ?? e);
      });
    }

    doc.filePath = filePath;
    {
      // Een beveiligde PDF heet naar het origineel, niet naar zijn werkkopie.
      const zichtbaarPad = bronPad(doc);
      doc.fileName = (zichtbaarPad && bestandsnaamUitPad(zichtbaarPad)) || 'Untitled';
    }
    // Alleen-lezen geopend (#1005): dat zegt de infobalk boven het document
    // (AlleenLezenBar, #1346), geen venster dat weggeklikt moet worden. Met
    // "niet meer tonen" (#1317) blijft ook de balk weg.

    // Reset annotation state (per-document)
    doc.annotations = [];
    // Annotatielagen (#468): opnieuw uit dit bestand te lezen.
    doc.annotationLayers = [];
    doc.currentLayerId = null;
    doc._annotatieLagenGelezen = false;
    doc._annotatieLaagOcgIds = null;
    doc._loadedAnnotationPages.clear();
    if (doc._annotationPagesReady) doc._annotationPagesReady.clear();
    doc._pagesNeedingColorUpdate.clear();
    doc._sharedPdfLibDoc = null;
    doc._sharedPdfLibDocPromise = null;
    doc.undoStack = [];
    doc.redoStack = [];
    doc.selectedAnnotation = null;
    doc.selectedAnnotations = [];
    doc.currentPage = 1;

    // Eagerly start pdf-lib loading in background (don't await - runs in parallel with first paint)
    getSharedPdfLibDoc(doc);

    // 3D models (/Subtype /3D annotations). PDF.js only draws their poster
    // image, so remember where they are; the 3D bar offers the WebGL view.
    {
      doc.threeD = [];
      doc.threeDSnapshots = [];
      getSharedPdfLibDoc(doc).then(async (pdfLibDoc) => {
        if (isClosed() || !pdfLibDoc) return;
        const { find3DAnnotations, findThreeDSnapshots } = await import('./three-d/pdf-3d.js');
        if (isClosed()) return;
        doc.threeD = find3DAnnotations(pdfLibDoc);
        doc.threeDSnapshots = findThreeDSnapshots(pdfLibDoc);
      }).catch((e) => console.warn('[3d] scan failed:', e));
    }

    // UI operations — only if this is the active document
    if (isActive()) {
      // Reset form field annotation storage for the new document
      resetAnnotationStorage();

      // Hide PDF/A bar from previous document
      hidePdfABar();

      // Show PDF container, hide placeholder
      const placeholder = document.getElementById('placeholder');
      const pdfContainer = document.getElementById('pdf-container');
      if (placeholder) placeholder.style.display = 'none';
      if (pdfContainer) pdfContainer.classList.add('visible');

      // Render first page immediately (before annotation loading)
      console.log(`[PERF] setViewMode START: ${(performance.now() - _t0).toFixed(0)}ms`);
      // The layout the tab was given (#1289), two-page layouts included.
      await setViewMode(indelingVan(doc));
      if (isClosed()) return;
      console.log(`[PERF] setViewMode DONE: ${(performance.now() - _t0).toFixed(0)}ms`);
      hideLoading();

      // Reader Mode: jump to the saved page/zoom/scroll for this file,
      // overriding the just-rendered page-1 default. Bookmarks, highlights
      // and annotations are unaffected — this only ever touches the reading
      // position. Best-effort: any failure here shouldn't block the rest of
      // loading, so it's swallowed rather than surfaced.
      //
      // Per-file, not global: every newly opened PDF starts with tracking
      // OFF (createDocument), regardless of whether Reader Mode is on for
      // whatever document you had open before — otherwise every PDF you
      // ever open leaves a permanent .readerpos.json next to it, cluttering
      // folders with files the user never asked to track individually. A
      // file that already has a sidecar (from a previous session with
      // tracking on) resumes being tracked automatically; the ribbon toggle
      // turns it on/off per file. The flag is never reset here: loading the
      // same file again into its open tab must not undo the toggle.
      try {
        await resumeReaderTracking(doc);
        if (isClosed()) return;
      } catch (e) {
        console.warn('[reader-mode] restore failed:', e);
      }

      // Check for PDF/A compliance and show info bar if applicable
      checkPdfACompliance(doc);

      // Handtekeningen op de achtergrond verifiëren; de balk volgt vanzelf.
      verifieerHandtekeningen(doc);

      // Generate thumbnails for left panel
      console.log(`[PERF] generateThumbnails START: ${(performance.now() - _t0).toFixed(0)}ms`);
      generateThumbnails();
    } else {
      // Not active — still check PDF/A but don't show bar
      checkPdfACompliance(doc);
      verifieerHandtekeningen(doc);

      // Reader Mode: a document that finishes loading in a background tab
      // (multi-file open, session restore) resumes being tracked just the
      // same; its stored position is shown the first time the tab comes to
      // the front (switchToTab), and until then closing it leaves the
      // stored position alone.
      try {
        await resumeReaderTracking(doc);
        if (isClosed()) return;
      } catch (e) {
        console.warn('[reader-mode] restore failed:', e);
      }
    }

    // Last view (#1245): a file without Reader Mode reopens with the page,
    // zoom and view mode it was closed with, unless it was opened for a
    // specific target or the preference is off (pdf/last-view-app.js, loaded
    // on first use). Shown now when the document is in front, otherwise on
    // its first activation (switchToTab). Best effort, like Reader Mode: a
    // failure must not block the rest of the load.
    try {
      await (await import('./last-view-app.js')).resumeLastView(doc);
      if (isClosed()) return;
    } catch (e) {
      console.warn('[last-view] restore failed:', e);
    }

    // Load bookmarks from PDF outline (data-only, always run)
    console.log(`[PERF] bookmarks START: ${(performance.now() - _t0).toFixed(0)}ms`);
    {
      const { loadBookmarksFromPdf } = await import('../ui/panels/bookmarks.js');
      if (isClosed()) return;
      doc.bookmarks = await loadBookmarksFromPdf(doc.pdfDoc);
      if (isClosed()) return;
      // Paginalabels (bladnamen, #580) uit /PageLabels.
      const { laadPaginaLabels } = await import('./pagina-labels-app.js');
      if (isClosed()) return;
      await laadPaginaLabels(doc);
      if (isClosed()) return;
    }
    console.log(`[PERF] bookmarks DONE: ${(performance.now() - _t0).toFixed(0)}ms`);

    // Restore display-only PDF-content settings without overwriting a user's
    // edits made while the optional catalog read was pending.
    {
      const loadedPdf = doc.pdfDoc;
      doc._contentViewCompletion = getSharedPdfLibDoc(doc).then(async pdf => {
        if (isClosed() || doc.pdfDoc !== loadedPdf || !pdf) return;
        const { readContentView } = await import('./saver/content-view.js');
        if (isClosed() || doc.pdfDoc !== loadedPdf || doc.pdfContentView !== undefined) return;
        doc.pdfContentView = readContentView(pdf);
      }).catch(() => {});
    }

    // Load named line-style presets from the PDF catalog (data-only,
    // non-blocking — waits on the shared pdf-lib doc that is already
    // loading eagerly in the background).
    {
      if (!Array.isArray(doc.stylePresets)) doc.stylePresets = [];
      getSharedPdfLibDoc(doc).then(async (pdfLibDoc) => {
        if (isClosed() || !pdfLibDoc) return;
        const { readStylePresetsFromCatalog } = await import('./saver/style-presets.js');
        if (isClosed()) return;
        const presets = readStylePresetsFromCatalog(pdfLibDoc);
        if (isClosed()) return;
        if (presets.length > 0) doc.stylePresets = presets;
      }).catch(() => { /* presets zijn optioneel — negeer leesfouten */ });
    }

    // Item list (issues 1401/1589): its support loads only for a file that has one.
    getSharedPdfLibDoc(doc).then(async (pdfLibDoc) => {
      if (isClosed() || !pdfLibDoc?.catalog.has(PDFName.of('OPS_Items'))) return;
      const app = await (await import('../posten/haken.js')).laadPostenApp();
      if (!isClosed()) app.neemLijstUitBestand(doc, pdfLibDoc);
    }).catch((e) => console.warn('[items] not read:', e?.message || e));

    // Goedkeuringsaanvragen (#651) uit de catalogus, op dezelfde manier.
    {
      getSharedPdfLibDoc(doc).then(async (pdfLibDoc) => {
        if (isClosed() || !pdfLibDoc) return;
        const { readApprovalRequests } = await import('../approval-routing/document-store.js');
        if (isClosed()) return;
        if (!Array.isArray(doc.goedkeuringen)) doc.goedkeuringen = readApprovalRequests(pdfLibDoc);
      }).catch(() => { /* aanvragen zijn optioneel — negeer leesfouten */ });
    }

    // Titel en kop-/voetteksten uit het bestand (#375): de definities komen
    // terug in de lijst, zodat een nieuwe save ze vervangt in plaats van er
    // nog een exemplaar overheen te zetten. Niet-blokkerend, zoals hierboven.
    {
      const bron = doc.filePath;
      getSharedPdfLibDoc(doc).then(async (pdfLibDoc) => {
        if (isClosed() || !pdfLibDoc) return;
        const { leesKopVoetUitBestand } = await import('../watermark/kopvoet-weergave.js');
        if (isClosed()) return;
        if (leesKopVoetUitBestand(doc, pdfLibDoc, bron) && isActive()) {
          const { redrawAnnotations, redrawContinuous } = await import('../annotations/rendering.js');
          if (doc.viewMode === 'continuous') redrawContinuous(); else redrawAnnotations();
        }
      }).catch((e) => { console.warn('[loader] kop-/voetteksten niet gelezen:', e); });
    }

    // Meetschalen uit de PDF zelf (/VP + /Measure): CAD-plots en de DWG/DXF-
    // import brengen ze mee, zodat de maatvoering meteen klopt (#400). Alleen
    // lezen, niet-blokkerend, net als de stijl-presets hierboven.
    // De lezing draagt een kenmerk: wijzigt de gebruiker de pagina's terwijl
    // ze nog loopt, dan komt deze uitkomst (van de oude bytes) niet meer
    // binnen en leest de paginabeheerder de nieuwe bytes zelf.
    import('./pdf-viewports.js').then(async ({ leesPdfViewports, leesUserUnits, beginViewportLezing, rondViewportLezingAf }) => {
      if (isClosed()) return;
      const kenmerk = beginViewportLezing(doc);
      try {
        const pdfLibDoc = await getSharedPdfLibDoc(doc);
        const geldig = !isClosed() && pdfLibDoc;
        // Met de /UserUnit per pagina: een schaal 1:N rekent daarmee (#884).
        rondViewportLezingAf(doc, kenmerk, geldig ? leesPdfViewports(pdfLibDoc) : null, geldig ? leesUserUnits(pdfLibDoc) : null);
        // De eigen schalen van de app: de documentschaal en de schaal-
        // controles per blad reizen mee in het bestand (#629).
        if (geldig) {
          const { pasSchalenUitBestandToe } = await import('./schaal-in-pdf.js');
          if (!isClosed() && pasSchalenUitBestandToe(doc, pdfLibDoc).schaal) {
            const { saveDocumentScale } = await import('../annotations/measurement.js');
            saveDocumentScale(doc);
          }
        }
      } catch {
        rondViewportLezingAf(doc, kenmerk, null); // viewports zijn optioneel
      }
    }).catch(() => { /* viewports zijn optioneel — negeer leesfouten */ });

    // Load persisted measure scale for this document (data-only)
    {
      const { loadDocumentScale } = await import('../annotations/measurement.js');
      if (isClosed()) return;
      loadDocumentScale(doc);
    }

    // Auto-detect scale from title block text if no scale is already set (fire-and-forget).
    // Always on THIS document: it may be loading in a background tab, and the
    // active document is then a different drawing with its own scale.
    if (!doc.measureScale) {
      import('../annotations/scale-bar.js').then(async ({ detectScaleFromPdf }) => {
        if (isClosed() || doc.measureScale) return;
        try {
          const result = await detectScaleFromPdf(1, doc);
          if (isClosed() || doc.measureScale) return;
          if (result && result.ratio > 0) {
            // In page units of page 1, /UserUnit included (#884).
            const { measureScaleFromTitleBlock } = await import('../annotations/document-scale.js');
            if (isClosed() || doc.measureScale) return;
            // Een kale 1:N in de eenheid van de voorkeur Eenheden (#1158).
            const { standaardLengteEenheid } = await import('../annotations/eenhedenstelsel.js');
            doc.measureScale = measureScaleFromTitleBlock(result, standaardLengteEenheid());
            const { saveDocumentScale } = await import('../annotations/measurement.js');
            saveDocumentScale(doc);
            console.log(`Auto-detected scale: 1:${result.ratio} from "${result.scaleText}"`);
          }
        } catch (e) {
          // Non-critical — ignore auto-detect failures
        }
      });
    }

    // UI updates — only if active
    if (isActive()) {
      // Notify that a PDF has been loaded (listeners can reset tool, update UI, etc.)
      document.dispatchEvent(new CustomEvent('pdf-loaded'));

      // Refresh active left panel tab (e.g. attachments, layers, etc.)
      refreshActiveTab();

      // Update status bar
      updateAllStatus();

      // Update window title
      updateWindowTitle();
    }

    // Track in recent files (skip in-memory keys and untitled temp-backed
    // docs — their temp path is deleted on close and would clutter the list)
    // A protected PDF is remembered by its original path, never by its
    // decrypted working copy.
    {
      const recentPad = bronPad(doc);
      if (recentPad && !recentPad.startsWith('__memory__') && !doc.isUntitled) {
        addRecentFile(recentPad, extractFileName(recentPad));
      }
    }

    // Persist the session NOW (debounced) so a dev-reload or crash right
    // after opening doesn't lose the open-documents list.
    window.__OPDS_SESSION_SAVE__?.();

    // Load existing annotations in background (non-blocking).
    // Page 1 annotations are already loaded by ensureAnnotationsForPage() during
    // the first render. The rest load lazily page-by-page as the user navigates,
    // plus this background task pre-loads remaining pages without blocking the UI.
    const annotationCompletion = loadExistingAnnotations(doc);
    doc._annotationCompletion = annotationCompletion;
    annotationCompletion.then(async () => {
      console.log(`[PERF-BG] loadExistingAnnotations .then() callback START`);
      if (isClosed()) return;
      // Sync doc.measureScale from any loaded scaleBar annotations
      const loadedScaleBar = doc.annotations.find(a => a.type === 'scaleBar');
      if (loadedScaleBar) {
        const { syncDocScale } = await import('../annotations/scale-bar.js');
        syncDocScale(loadedScaleBar, doc);
      }
      // Redraw annotations on the current page now that background loading is done
      if (isActive() && doc.pdfDoc) {
        console.log(`[PERF-BG] redrawAnnotations after bg load START`);
        // The continuous view has a canvas per page: the single page redraw
        // left markups that finished loading after the first paint invisible
        // until the next zoom or scroll (#1653).
        const { redrawAnnotations, redrawContinuous } = await import('../annotations/rendering.js');
        if (doc.viewMode === 'continuous') redrawContinuous(); else redrawAnnotations();
        const { werkAnnotatieTellingBij } = await import('../solid/stores/propertiesStore.js');
        werkAnnotatieTellingBij(doc);
        console.log(`[PERF-BG] redrawAnnotations after bg load DONE`);
      }
    }).catch((e) => { console.error('[PERF-BG] loadExistingAnnotations error:', e); });


  } catch (error) {
    // Suppress errors from document being closed during background loading
    if (isClosed()) return;
    console.error('Error loading PDF:', error);
    if (isActive()) {
      // Een openfout zegt zelf welk pad, welke stap en wat te doen (#1005).
      if (error instanceof OpenBestandFout) showMessage(error.message, i18next.t('openFile.title'));
      else showMessage(i18next.t('failedToLoadPdf', { error: foutBericht(error) }));
    }
  } finally {
    doc._isLoading = false;
    if (isActive()) hideLoading();
  }
}

// Load a file into the tab an open route just got from createTab() - unless
// that tab already has its document. For a path that is already open
// createTab() returns the EXISTING tab, and loadPDF() would empty it: back to
// page 1, unsaved annotations and undo history gone, while doc.modified stays
// set so the next save writes the emptied model over the file. Such a tab is
// only shown (createTab switched to it). Returns true when a load ran.
//
// The reload after an export wrote a new file to a path that may be open is
// deliberate and keeps calling loadPDF() directly.
export function loadPDFIfNeeded(filePath, docIndex, preloadedData = null) {
  return loadIfNeeded(state.documents, docIndex, () => loadPDF(filePath, docIndex, preloadedData));
}

// Open file dialog and load PDF
export async function openPDFFile() {
  try {
    // Suggest the directory of the most-recently opened file as the
    // dialog's starting folder. The Windows Shell caches recently-visited
    // folders, so this is materially faster than letting the OS fall back
    // to its built-in default (Documents or the install dir on cold start).
    // A Save As that came after it wins: the dialog starts where the user
    // last opened or saved (#1245, core/dialog-folder.js).
    let defaultPath;
    try {
      const { openStartFolder, readLastSaveFolder } = await import('../core/dialog-folder.js');
      defaultPath = openStartFolder(getRecentFiles(), readLastSaveFolder());
    } catch { /* the start folder is best-effort */ }

    // Allow selecting multiple PDFs at once; each opens in its own tab.
    // CAD-tekeningen mogen ook: die gaan via het importvenster (#400).
    // DWF/DWFx-tekeningen worden bij het openen een PDF (#1367).
    // EPUB-boeken openen in de leesweergave (epub/).
    const result = await openFileDialog([...DOCUMENT_EXTENSIES], { defaultPath, multiple: true });
    if (result) {
      // Tauri returns an array with { multiple: true }; the invoke-fallback
      // still returns a single string — normalize to an array of paths.
      const paths = Array.isArray(result) ? result : [result];
      // Open sequentially (await per file) so tabs appear in selection order.
      // The last selected file ends up as the active tab — same behaviour as
      // opening files one after another by hand.
      for (const path of paths) {
        // DWF/DWFx en DWG/DXF zijn geen PDF: die worden eerst omgezet.
        if (await openOmzetten(path)) continue;
        // Create a new tab for the file (will switch to existing tab if already open)
        const { index } = createTab(path);
        await loadPDFIfNeeded(path, index);
      }
    }
  } catch (error) {
    console.error('Error opening file dialog:', error);
  }
}

// Create a new UNTITLED document from a template PDF (drawing frame/kader):
// the template bytes are COPIED to a temp file and opened through the exact
// same loadPDF flow as createBlankPDF — the original frame file is never
// touched and Save routes to Save-As.
export async function createDocFromTemplate(templatePath, titleBlockPath = null) {
  try {
    showLoading('Creating document...');
    if (!(isTauri() && window.__TAURI__?.path && window.__TAURI__?.fs)) {
      throw new Error('templates require the desktop app');
    }
    try { await invoke('allow_fs_scope', { path: templatePath }); } catch {}
    const bytes = await window.__TAURI__.fs.readFile(templatePath);
    let typedArray = new Uint8Array(bytes);

    // Kaders zijn kaal; de onderhoek (titelblok) is een los PDF dat hier
    // rechtsonder op het vel wordt gezet. Mislukt dat, dan krijg je het kale
    // kader — beter een vel zonder onderhoek dan geen document.
    if (titleBlockPath) {
      try {
        try { await invoke('allow_fs_scope', { path: titleBlockPath }); } catch {}
        const tbBytes = await window.__TAURI__.fs.readFile(titleBlockPath);
        const { composeFrameWithTitleBlock } = await import('./titleblocks.js');
        typedArray = await composeFrameWithTitleBlock(typedArray, new Uint8Array(tbBytes));
      } catch (e) {
        console.warn('[onderhoek] samenstellen mislukt, kaal kader gebruikt:', e);
      }
    }

    const displayName = getNextUntitledName();
    const tempDir = await window.__TAURI__.path.tempDir();
    const sep = (tempDir.endsWith('\\') || tempDir.endsWith('/')) ? '' : '/';
    const tempPath = `${tempDir}${sep}opds-untitled-${Date.now()}.pdf`;
    try { await invoke('allow_fs_scope', { path: tempPath }); } catch {}
    await window.__TAURI__.fs.writeFile(tempPath, typedArray);

    const { index } = createTab(tempPath);
    const doc = state.documents[index];
    if (doc) doc.isUntitled = true;
    await loadPDF(tempPath, index, typedArray);
    if (doc) doc.fileName = displayName;
    markDocumentModified();
    updateWindowTitle();
  } catch (e) {
    console.error('[template-pdf] failed:', e);
    alert(i18next.t('newDoc.frameFailed', { ns: 'dialogs', error: e?.message ?? e }));
  } finally {
    hideLoading();
  }
}

// Create a new blank PDF document.
//
// Desktop: the blank document is written to a temp .pdf file and opened via
// the EXACT same loadPDF() flow as any user-opened file — so render, zoom,
// pan and drawing behave identically to a normal PDF (Rust vector/raster
// pipeline, viewport fit, the lot). Only two things mark it as "new":
//   * the tab shows an Untitled display name instead of the temp filename;
//   * `isUntitled` routes Save → Save-As and deletes the temp file once the
//     user picks a real location (or closes the tab).
//
// `fileName` names the new tab instead of "Untitled N": a drawing converted
// on open (DWFx, #1367) keeps its own name. Returns true when the document
// opened, false when it failed (the user already saw the message).
export async function createBlankPDF(widthPt, heightPt, numPages, bytes = null, { fileName = null } = {}) {
  try {
    showLoading('Creating document...');

    // Build the blank PDF bytes, unless the caller already made the document
    // (a frame from the company house style, pdf/huisstijl-kaders.js): that
    // takes the same route as a blank sheet, in the browser too.
    let typedArray;
    if (bytes) {
      typedArray = new Uint8Array(bytes);
    } else {
      const pdfDocLib = await PDFDocument.create();
      for (let i = 0; i < numPages; i++) {
        pdfDocLib.addPage([widthPt, heightPt]);
      }
      typedArray = new Uint8Array(await pdfDocLib.save());
    }

    const displayName = fileName || getNextUntitledName();

    // ─── Desktop: temp file + the normal open flow ───────────────────────
    if (isTauri() && window.__TAURI__?.path && window.__TAURI__?.fs) {
      const tempDir = await window.__TAURI__.path.tempDir();
      const sep = (tempDir.endsWith('/') || tempDir.endsWith('\\')) ? '' : '/';
      const tempPath = `${tempDir}${sep}opds-untitled-${Date.now()}.pdf`;
      // The fs plugin's scope doesn't cover arbitrary paths — grant access to
      // the temp file first (same mechanism loadPDF uses for opened files).
      try { await invoke('allow_fs_scope', { path: tempPath }); } catch {}
      await window.__TAURI__.fs.writeFile(tempPath, typedArray);

      const { index } = createTab(tempPath);
      // Flag BEFORE loadPDF so its recent-files tracking skips the temp path.
      const doc = state.documents[index];
      if (doc) doc.isUntitled = true;
      // Pass the bytes as preloadedData: skips the redundant disk read and
      // the file lock (we own the temp file), otherwise identical to a
      // normal open.
      await loadPDF(tempPath, index, typedArray);
      if (doc) doc.fileName = displayName;
      // Mark as modified so Ctrl+S triggers Save As right away
      markDocumentModified();
      updateWindowTitle();
      return true;
    }

    // ─── Browser fallback: in-memory document (no filesystem available) ──
    const { index } = createTab(null);
    const doc = state.documents[index];
    doc.fileName = displayName;

    // Pre-populate pageDims so plugins reading dimensions at click time
    // don't depend on the first renderPage having completed.
    doc.pageDims = {};
    for (let i = 1; i <= numPages; i++) {
      doc.pageDims[i] = { widthPt, heightPt };
    }

    // Cache bytes under a memory key for saving later
    const memoryKey = `__memory__${doc.id}`;
    originalBytesCache.set(memoryKey, typedArray.slice());

    // Load into pdf.js for viewing
    doc.pdfDoc = await pdfjsLib.getDocument({
      data: typedArray,
      ...pdfjsBronnen(),
      isEvalSupported: false,
      verbosity: 0,
    }).promise;

    // Reset annotation storage and state
    resetAnnotationStorage();
    doc.annotations = [];
    doc.undoStack = [];
    doc.redoStack = [];
    doc.selectedAnnotation = null;
    doc.selectedAnnotations = [];
    doc.currentPage = 1;

    // Een zelf gemaakt leeg document heeft geen annotaties om te laden: alle
    // pagina's zijn meteen gereed. Zonder dit bleef de markering uit in de
    // doorlopende weergave (alleen renderPage zette haar), en weigerde de
    // saver het document zodra er iets op getekend was. Een meegegeven
    // sjabloon (`bytes`) kan wel annotaties hebben: dat krijgt de markering
    // pas als ze echt geladen zijn (hieronder), anders zou de saver ze bij
    // het opslaan weglaten.
    if (!bytes) markAllAnnotationPagesLoaded(numPages, doc);

    // Show PDF container, hide placeholder
    const placeholder = document.getElementById('placeholder');
    const pdfContainer = document.getElementById('pdf-container');
    if (placeholder) placeholder.style.display = 'none';
    if (pdfContainer) pdfContainer.classList.add('visible');

    // Mark as modified so Ctrl+S will trigger Save As
    markDocumentModified();

    await setViewMode(indelingVan(doc));
    if (bytes) {
      // Zoals bij een geopend bestand: de annotaties van elke pagina laden;
      // dat zet ook de markering per pagina. Mislukt het, dan blijft de
      // markering uit en weigert de saver, in plaats van iets weg te laten.
      try {
        doc._annotationCompletion = loadExistingAnnotations(doc);
        await doc._annotationCompletion;
        const { redrawAnnotations, redrawContinuous } = await import('../annotations/rendering.js');
        if (doc.viewMode === 'continuous') redrawContinuous();
        else redrawAnnotations();
      } catch (e) {
        console.error('[createBlankPDF] annotaties van het sjabloon niet geladen:', e);
      }
    }
    generateThumbnails();
    refreshActiveTab();
    updateAllStatus();
    updateWindowTitle();
    return true;

  } catch (error) {
    console.error('Error creating blank PDF:', error);
    showMessage(i18next.t('failedToCreateDocument', { error: foutBericht(error) }));
    return false;
  } finally {
    hideLoading();
  }
}

// Cancel any in-progress annotation loading for a document
// If no doc provided, cancels for the active document (backward compat)
export function cancelAnnotationLoading(doc) {
  if (!doc) {
    doc = getActiveDocument();
  }
  if (!doc) return;
  doc._annotationLoadId++;
  doc._loadedAnnotationPages.clear();
  if (doc._annotationPagesReady) doc._annotationPagesReady.clear();
  doc._pagesNeedingColorUpdate.clear();
  doc._sharedPdfLibDoc = null;
  doc._sharedPdfLibDocPromise = null;
}

// Mark all annotation pages as loaded (prevents background loader from overwriting after page ops)
export function markAllAnnotationPagesLoaded(numPages, doc) {
  if (!doc) {
    doc = getActiveDocument();
  }
  if (!doc) return;
  for (let i = 1; i <= numPages; i++) {
    doc._loadedAnnotationPages.add(i);
    if (doc._annotationPagesReady) doc._annotationPagesReady.add(i);
  }
}

// Get or lazily load the shared pdf-lib document for color extraction
// Ook gelezen door de live Type3-weergave van tekstbewerkingen (#723),
// alleen lezend.
export async function getSharedPdfLibDoc(doc) {
  if (!doc) {
    doc = getActiveDocument();
  }
  if (!doc) return null;
  if (doc._sharedPdfLibDoc) return doc._sharedPdfLibDoc;
  if (doc._sharedPdfLibDocPromise) return doc._sharedPdfLibDocPromise;
  const pdfBytes = originalBytesCache.get(doc.filePath || `__memory__${doc.id}`);
  if (!pdfBytes) return null;
  const _pll0 = performance.now();
  console.log(`[PERF] PDFDocument.load START (${(pdfBytes.length / 1024 / 1024).toFixed(1)} MB)`);
  doc._sharedPdfLibDocPromise = PDFDocument.load(pdfBytes, { ignoreEncryption: true }).then(pdfLibDoc => {
    console.log(`[PERF] PDFDocument.load DONE: ${(performance.now() - _pll0).toFixed(0)}ms`);
    doc._sharedPdfLibDoc = pdfLibDoc;
    doc._sharedPdfLibDocPromise = null;
    // Annotatielagen (#468): de lijst lezen zodra het document er is — vóór
    // de annotaties die dit document nodig hebben hun laag opzoeken. Eén keer
    // per geopend bestand; daarna is het model de waarheid.
    if (pasGelezenLagenToe(doc, leesAnnotatieLagen(pdfLibDoc))) {
      refreshAnnotationLayers();
      if (state.documents[state.activeDocumentIndex] === doc) {
        import('../annotations/rendering.js').then((m) => {
          if (doc.viewMode === 'continuous') m.redrawContinuous(); else m.redrawAnnotations();
        }).catch(() => {});
      }
    }
    return pdfLibDoc;
  });
  return doc._sharedPdfLibDocPromise;
}

// The worker route for stamp images of this document (stempel-beeld-rust.js),
// made once per document; null where there is no PDFium worker or no file on
// disk, and then PDF.js renders.
function stempelWorkerRender(doc) {
  if (doc._stempelWorkerRender !== undefined) return doc._stempelWorkerRender;
  let render = null;
  try {
    if (isTauri() && !isMobile() && heeftRustRenderer() && originalBytesCache.has(doc.filePath)) {
      render = createStempelRender({ invoke, pad: doc.filePath });
    }
  } catch { render = null; }
  return (doc._stempelWorkerRender = render);
}

async function extractAnnotationColors(pageNum, pdfLibDoc) {
  const colors = await import('./loader/color-extraction.js');
  return colors.extractAnnotationColors(pageNum, pdfLibDoc);
}

// Load annotations for a single page on-demand (called when user navigates to a page)
// If waitForColors=false, skips color extraction when pdf-lib isn't ready yet
async function loadAnnotationsForSinglePage(doc, pageNum, waitForColors = false) {
  if (!doc || !doc.pdfDoc) return;
  const _sp0 = performance.now();

  const page = await doc.pdfDoc.getPage(pageNum);
  const viewport = paginaViewport(page);
  console.log(`[PERF] page ${pageNum}: getPage: ${(performance.now() - _sp0).toFixed(0)}ms`);

  const annotations = await page.getAnnotations();
  console.log(`[PERF] page ${pageNum}: getAnnotations (${annotations.length} annots): ${(performance.now() - _sp0).toFixed(0)}ms`);

  if (annotations.length === 0) return;

  const stampAnnots = annotations.filter(a => a.subtype === 'Stamp');
  const hasSquareAnnotations = annotations.some(a => a.subtype === 'Square');
  const needsExtraData = annotations.some(a => ['FreeText', 'Square', 'Circle', 'Line', 'PolyLine', 'Polygon', 'Ink', 'Text', 'Highlight', 'Underline', 'StrikeOut', 'Squiggly', 'Stamp', 'Caret', 'FileAttachment', 'Link'].includes(a.subtype));

  let stampImageMap = null;
  let annotColorMap = null;

  // Resolve pdf-lib doc early so both stamp images and colors can use it
  let pdfLibDoc = doc._sharedPdfLibDoc || null;
  if (!pdfLibDoc && (waitForColors || hasSquareAnnotations)) {
    const _pl0 = performance.now();
    pdfLibDoc = await getSharedPdfLibDoc(doc);
    console.log(`[PERF] page ${pageNum}: getSharedPdfLibDoc: ${(performance.now() - _pl0).toFixed(0)}ms`);
  }

  if (stampAnnots.length > 0 || hasSquareAnnotations) {
    const _st0 = performance.now();
    try {
      const pdfPage = await doc.pdfDoc.getPage(pageNum);
      const extractViewport = paginaViewport(pdfPage);
      stampImageMap = await extractStampImagesHybrid(
        pdfPage, extractViewport, stampAnnots, pageNum, pdfLibDoc, stempelWorkerRender(doc),
      );
    } catch (e) {
      console.warn('[loader] hybrid stamp extraction failed:', e);
    }
    console.log(`[PERF] page ${pageNum}: stampExtraction (${stampAnnots.length} stamps): ${(performance.now() - _st0).toFixed(0)}ms`);
  }

  if (needsExtraData) {
    if (pdfLibDoc) {
      const _ce0 = performance.now();
      annotColorMap = await extractAnnotationColors(pageNum, pdfLibDoc);
      console.log(`[PERF] page ${pageNum}: colorExtraction: ${(performance.now() - _ce0).toFixed(0)}ms`);
    } else {
      // On-demand path: pdf-lib not ready, skip colors for now
      doc._pagesNeedingColorUpdate.add(pageNum);
    }
  }

  const _cv0 = performance.now();
  await _convertAndPushAnnotations(annotations, pageNum, viewport, stampImageMap, annotColorMap, doc, page);
  console.log(`[PERF] page ${pageNum}: convertAnnotations (${annotations.length}): ${(performance.now() - _cv0).toFixed(0)}ms`);
  console.log(`[PERF] page ${pageNum}: TOTAL: ${(performance.now() - _sp0).toFixed(0)}ms`);
}

// Ensure annotations are loaded for a given page (on-demand, called from renderer)
export async function ensureAnnotationsForPage(pageNum, doc) {
  if (!doc) {
    doc = getActiveDocument();
  }
  if (!doc) return;
  if (doc._loadedAnnotationPages.has(pageNum)) {
    return;
  }
  doc._loadedAnnotationPages.add(pageNum);
  const _ea0 = performance.now();
  console.log(`[PERF] ensureAnnotationsForPage(${pageNum}) START`);
  await loadAnnotationsForSinglePage(doc, pageNum, false);
  // Pas nu staan de annotaties echt in het model; eerder mag de saver
  // deze pagina niet als 'geladen' behandelen (dataverlies-wachter).
  if (doc._annotationPagesReady) doc._annotationPagesReady.add(pageNum);
  console.log(`[PERF] ensureAnnotationsForPage(${pageNum}) DONE: ${(performance.now() - _ea0).toFixed(0)}ms`);
}

/**
 * Annotaties van deze pagina's nu laden, met kleuren en stempelbeelden, en
 * wachten tot ze in het model staan. Voor pagina's die een paginabewerking
 * nieuw in het document bracht (samenvoegen, invoegen): hun annotaties
 * staan alleen in de bytes, en het model moet ze hebben vóór er getekend,
 * ongedaan gemaakt of opgeslagen wordt.
 * @returns {Promise<import('pdf-lib').PDFDocument|null>} het pdf-lib-document
 *   als het geladen moest worden (voor de lagen van die annotaties)
 */
export async function laadAnnotatiesVoorPaginas(doc, paginas) {
  if (!doc?.pdfDoc) return null;
  for (const pageNum of paginas) {
    if (doc._annotationPagesReady?.has(pageNum)) continue;
    doc._loadedAnnotationPages.add(pageNum);
    await loadAnnotationsForSinglePage(doc, pageNum, true);
    if (doc._annotationPagesReady) doc._annotationPagesReady.add(pageNum);
  }
  return doc._sharedPdfLibDoc || null;
}

// Load existing annotations from PDF
export async function loadExistingAnnotations(doc) {
  if (!doc) {
    doc = getActiveDocument();
  }
  if (!doc || !doc.pdfDoc) return;

  const loadId = ++doc._annotationLoadId;
  const pdfDoc = doc.pdfDoc;
  const numPages = pdfDoc.numPages;
  const BATCH_SIZE = 10;
  const _bg0 = performance.now();
  console.log(`[PERF-BG] loadExistingAnnotations START (${numPages} pages)`);

  for (let batchStart = 1; batchStart <= numPages; batchStart += BATCH_SIZE) {
    if (loadId !== doc._annotationLoadId) return;
    if (!state.documents.includes(doc)) return;

    // Yield to the browser between batches so the UI stays responsive
    if (batchStart > 1) {
      await new Promise(r => setTimeout(r, 0));
      if (loadId !== doc._annotationLoadId || !state.documents.includes(doc)) return;
    }

    const batchEnd = Math.min(batchStart + BATCH_SIZE - 1, numPages);

    // Collect page numbers not yet loaded on-demand
    const pagesToLoad = [];
    for (let p = batchStart; p <= batchEnd; p++) {
      if (doc._loadedAnnotationPages.has(p)) {
        // already loaded
      } else {
        pagesToLoad.push(p);
        doc._loadedAnnotationPages.add(p);
      }
    }

    if (pagesToLoad.length === 0) continue;
    console.log(`[PERF-BG] batch ${batchStart}-${batchEnd} (${pagesToLoad.length} pages to load): ${(performance.now() - _bg0).toFixed(0)}ms`);

    // Fetch all pages in this batch in parallel
    const pages = await Promise.all(pagesToLoad.map(p => pdfDoc.getPage(p)));
    if (loadId !== doc._annotationLoadId || !state.documents.includes(doc)) return;

    // Fetch all annotations in this batch in parallel
    const annotResults = await Promise.all(pages.map(page => page.getAnnotations()));
    if (loadId !== doc._annotationLoadId || !state.documents.includes(doc)) return;

    // Resolve pdf-lib doc once per batch (cached after first call)
    const pdfLibDoc = await getSharedPdfLibDoc(doc);
    if (loadId !== doc._annotationLoadId || !state.documents.includes(doc)) return;

    // Process each page's annotations — yield after every page to keep UI responsive
    for (let i = 0; i < pages.length; i++) {
      if (loadId !== doc._annotationLoadId || !state.documents.includes(doc)) return;

      // Yield to the browser so UI stays responsive during background loading
      await new Promise(r => setTimeout(r, 0));
      if (loadId !== doc._annotationLoadId || !state.documents.includes(doc)) return;

      const pageNum = pagesToLoad[i];
      const page = pages[i];
      const viewport = paginaViewport(page);
      const annotations = annotResults[i];

      if (annotations.length === 0) {
        if (doc._annotationPagesReady) doc._annotationPagesReady.add(pageNum);
        continue;
      }

      const stampAnnots = annotations.filter(a => a.subtype === 'Stamp');
      const hasSquareAnnotations = annotations.some(a => a.subtype === 'Square');
      const needsExtraData = annotations.some(a => ['FreeText', 'Square', 'Circle', 'Line', 'PolyLine', 'Polygon', 'Ink', 'Text', 'Highlight', 'Underline', 'StrikeOut', 'Squiggly', 'Stamp', 'Caret', 'FileAttachment', 'Link'].includes(a.subtype));

      let stampImageMap = null;
      let annotColorMap = null;

      if (stampAnnots.length > 0 || hasSquareAnnotations) {
        try {
          stampImageMap = await extractStampImagesHybrid(
            pages[i], viewport, stampAnnots, pageNum, pdfLibDoc, stempelWorkerRender(doc),
          );
        } catch (e) {
          console.warn('[loader] hybrid stamp extraction failed:', e);
        }
        if (loadId !== doc._annotationLoadId || !state.documents.includes(doc)) return;
      }

      if (needsExtraData && pdfLibDoc) {
        annotColorMap = await extractAnnotationColors(pageNum, pdfLibDoc);
        if (loadId !== doc._annotationLoadId || !state.documents.includes(doc)) return;
      }

      await _convertAndPushAnnotations(annotations, pageNum, viewport, stampImageMap, annotColorMap, doc, page);
      if (doc._annotationPagesReady) doc._annotationPagesReady.add(pageNum);
    }
  }

  // Fix up pages that were loaded on-demand without color data
  if (doc._pagesNeedingColorUpdate.size > 0 && loadId === doc._annotationLoadId && state.documents.includes(doc)) {
    const pdfLibDoc = await getSharedPdfLibDoc(doc);
    if (pdfLibDoc && loadId === doc._annotationLoadId && state.documents.includes(doc)) {
      for (const pageNum of doc._pagesNeedingColorUpdate) {
        if (loadId !== doc._annotationLoadId || !state.documents.includes(doc)) break;

        // Yield to keep UI responsive
        await new Promise(r => setTimeout(r, 0));
        if (loadId !== doc._annotationLoadId || !state.documents.includes(doc)) break;

        // Remove old annotations for this page
        doc.annotations = doc.annotations.filter(a => a.page !== pageNum);

        // Reload with full color data
        const page = await pdfDoc.getPage(pageNum);
        if (loadId !== doc._annotationLoadId || !state.documents.includes(doc)) break;
        const viewport = paginaViewport(page);
        const annotations = await page.getAnnotations();
        if (loadId !== doc._annotationLoadId || !state.documents.includes(doc)) break;

        if (annotations.length === 0) continue;

        const stampAnnots = annotations.filter(a => a.subtype === 'Stamp');
        const hasSquareAnnotations = annotations.some(a => a.subtype === 'Square');
        const needsExtraData = annotations.some(a => ['FreeText', 'Square', 'Circle', 'Line', 'PolyLine', 'Polygon', 'Ink', 'Text', 'Highlight', 'Underline', 'StrikeOut', 'Squiggly', 'Stamp', 'Caret', 'FileAttachment', 'Link'].includes(a.subtype));

        let stampImageMap = null;
        let annotColorMap = null;

        if (stampAnnots.length > 0 || hasSquareAnnotations) {
          try {
            stampImageMap = await extractStampImagesHybrid(
              page, viewport, stampAnnots, pageNum, pdfLibDoc, stempelWorkerRender(doc),
            );
          } catch (e) {
            console.warn('[loader] hybrid stamp extraction failed:', e);
          }
        }
        if (needsExtraData) {
          annotColorMap = await extractAnnotationColors(pageNum, pdfLibDoc);
        }

        await _convertAndPushAnnotations(annotations, pageNum, viewport, stampImageMap, annotColorMap, doc, page);
      }
      doc._pagesNeedingColorUpdate.clear();
    }
  }
  console.log(`[PERF-BG] loadExistingAnnotations DONE (${doc.annotations.length} total annotations): ${(performance.now() - _bg0).toFixed(0)}ms`);
}
