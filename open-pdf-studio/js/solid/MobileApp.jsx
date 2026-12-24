import { createEffect, createSignal, onMount, onCleanup, Show, For } from 'solid-js';
import { useTranslation, localizeNumber } from '../i18n/useTranslation.js';
import { state, getActiveDocument } from '../core/state.js';
import { isTauri, extractFileName } from '../core/platform.js';
import { knopUit, meldingTekst } from '../core/webfuncties.js';
import { loadPDF, loadPDFIfNeeded, isPdfAReadOnly } from '../pdf/loader.js';
import { goToPage, setViewMode, setZoom } from '../pdf/renderer.js';
import { draaiVanafKnop } from '../pdf/pagina-draaien.js';
import { createTab } from '../ui/chrome/tabs.js';
import { initDomElements } from '../ui/dom-elements.js';
import { applyTheme, savePreferences } from '../core/preferences.js';
import { getSelectedText } from '../text/text-selection.js';
import { initAanraakgebaren } from '../mobile/touch-gestures.js';
import { getRecentFiles, addRecentFile, clearRecentFiles } from '../mobile/recent-files.js';
import { LANGUAGES } from '../i18n/config.js';
import { changeLanguage } from '../i18n/useTranslation.js';
import LoadingOverlay from './components/LoadingOverlay.jsx';
import DialogHost from './components/DialogHost.jsx';
import { openDialog } from './stores/dialogStore.js';
import { setTool } from '../tools/manager.js';
import { savePDF, savePDFAs } from '../pdf/save-commands.js';
import { undo, redo, canUndo, canRedo } from '../core/undo-manager.js';
import { isGemerkt, wisselPaginaMerk } from '../mobile/pagina-merken.js';
import { kiesPen } from '../mobile/markeerstijl.js';
import { MOBIELE_GROEPEN, actieUit, geselecteerdeMarkeringen } from '../mobile/mobiele-acties.js';
import { showMessage } from './stores/dialogStore.js';
import { showLoading, hideLoading } from '../ui/chrome/dialogs.js';
import { foutBericht } from '../core/fout-bericht.js';
import { startIpcWekker } from '../mobile/ipc-wekker.js';
import { clientNaarPagina } from '../pdf/weergave-ruimte.js';
import MobielIcoon from './components/mobile/MobielIcoon.jsx';
import MobielZoeken from './components/mobile/MobielZoeken.jsx';
import MobieleSchuifbalk from './components/mobile/MobieleSchuifbalk.jsx';
import MobieleInhoud from './components/mobile/MobieleInhoud.jsx';
import PaginaOverzicht from './components/mobile/PaginaOverzicht.jsx';
import MarkeerBalk from './components/mobile/MarkeerBalk.jsx';
import { BalkKnop, MobieleWerkbalk } from './components/mobile/MobieleWerkbalk.jsx';

export default function MobileApp() {
  const { t } = useTranslation('common');
  const { t: tRibbon } = useTranslation('ribbon');
  const { t: tContext } = useTranslation('context');
  // Feedback gaat naar een andere host: als gast uit, net als in de
  // titelbalk van het bureaublad (#548). Op Android gewoon aan (#593).
  const feedbackUit = knopUit('send-feedback', { inTauri: isTauri() });
  const [drawerOpen, setDrawerOpen] = createSignal(false);
  const [searchOpen, setSearchOpen] = createSignal(false);
  const [overviewOpen, setOverviewOpen] = createSignal(false);
  const [outlineOpen, setOutlineOpen] = createSignal(false);
  const [markupMode, setMarkupMode] = createSignal(false);
  const [darkMode, setDarkMode] = createSignal(false);
  const [fullscreen, setFullscreen] = createSignal(false);
  const [barsVisible, setBarsVisible] = createSignal(false);
  const [toolbarCollapsed, setToolbarCollapsed] = createSignal(false);
  const [gotoOpen, setGotoOpen] = createSignal(false);
  const [gotoValue, setGotoValue] = createSignal('');
  const [recentFiles, setRecentFiles] = createSignal([]);
  const [copyFabVisible, setCopyFabVisible] = createSignal(false);
  const [prefsOpen, setPrefsOpen] = createSignal(false);
  let fileInputRef;
  // Afbeelding uit de galerij, foto met de camera, en een scan met de camera
  // (#953). `capture` laat de bestandskiezer van Android meteen de camera
  // openen (RustWebChromeClient van wry); zonder camera-app valt hij terug
  // op de gewone bestandskiezer.
  let imageInputRef;
  let photoInputRef;
  let scanInputRef;
  let mainRef;
  let barsTimer = null;

  const hasDocument = () => state.documents && state.documents.length > 0;
  const currentDoc = () => hasDocument() ? state.documents[state.activeDocumentIndex] : null;
  const totalPages = () => state.documents[state.activeDocumentIndex]?.pdfDoc?.numPages || 0;
  const fileName = () => {
    const doc = currentDoc();
    if (!doc || !doc.filePath) return 'Open PDF Studio';
    // Ook voor een content://-URI van Android een leesbare naam.
    return extractFileName(doc.filePath);
  };

  onMount(() => {
    // Read initial theme
    const currentTheme = document.documentElement.getAttribute('data-theme');
    setDarkMode(currentTheme === 'dark');

    // Load recent files
    setRecentFiles(getRecentFiles());

    // Init touch gestures on main container
    if (mainRef) {
      onCleanup(initAanraakgebaren(mainRef));
    }

    // Listen for text selection changes to show/hide copy FAB
    const selectionHandler = () => {
      const text = getSelectedText();
      setCopyFabVisible(!!text);
    };
    document.addEventListener('selectionchange', selectionHandler);

    // Terug uit de bestandskiezer: een wachtend antwoord van de plug-in
    // doorhalen (#596, zie ipc-wekker.js).
    const stopWekker = isTauri()
      ? startIpcWekker({ ping: () => window.__TAURI__?.core?.invoke('plugin:app|version').catch(() => {}) })
      : () => {};

    onCleanup(() => {
      stopWekker();
      document.removeEventListener('selectionchange', selectionHandler);
      if (barsTimer) clearTimeout(barsTimer);
    });
  });

  // --- File operations ---

  // Strategy: Try Tauri dialog first (gives us a content:// URI we can save back to).
  // If dialog plugin is unavailable or fails, fall back to HTML <input type="file">
  // which works on every Android WebView (WRY implements onShowFileChooser).

  async function handleOpen() {
    setDrawerOpen(false);

    // Attempt 1: Tauri dialog plugin (preferred — returns a path we can save to)
    if (isTauri() && window.__TAURI__?.dialog) {
      try {
        const path = await window.__TAURI__.dialog.open({
          multiple: false,
          filters: [{ name: 'PDF Files', extensions: ['pdf'] }]
        });
        if (path) {
          const { index } = createTab(path);
          await new Promise(r => setTimeout(r, 0));
          initDomElements();
          // Picking a file that is already open only shows it: a reload
          // would drop its unsaved annotations and undo history.
          await loadPDFIfNeeded(path, index);
          addRecentFile(path, extractFileName(path));
          setRecentFiles(getRecentFiles());
          return; // Success — done
        }
        // path is null = user cancelled, don't fall through
        return;
      } catch (e) {
        console.warn('Tauri dialog failed, falling back to HTML file input:', e);
      }
    }

    // Attempt 2: HTML <input type="file"> (guaranteed fallback)
    fileInputRef?.click();
  }

  async function handleFileInput(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const arrayBuffer = await file.arrayBuffer();
      const data = new Uint8Array(arrayBuffer);
      const { index } = createTab(file.name);
      await new Promise(r => setTimeout(r, 0));
      initDomElements();
      await loadPDF(file.name, index, data);
      addRecentFile(file.name, file.name);
      setRecentFiles(getRecentFiles());
    } catch (err) {
      alert('Failed to load PDF: ' + foutBericht(err));
      console.warn('Failed to load PDF:', err);
    }
    e.target.value = '';
  }

  async function handleOpenRecent(recent) {
    setDrawerOpen(false);
    // On mobile, content:// URI permissions expire after app restart, and
    // HTML file input paths are just display names — neither can be reopened.
    // Prompt the user to re-pick the file.
    alert('Please use the Open button to reopen this file. Android does not allow apps to reopen files by path.');
  }

  function handleClearRecents() {
    clearRecentFiles();
    setRecentFiles([]);
  }

  // --- Navigation ---

  const isRTL = () => document.documentElement.getAttribute('dir') === 'rtl';

  function handlePrevPage() {
    if (!hasDocument()) return;
    const doc = getActiveDocument();
    if (doc && doc.currentPage > 1) {
      goToPage(doc.currentPage - 1);
    }
  }

  function handleNextPage() {
    if (!hasDocument()) return;
    const doc = getActiveDocument();
    if (doc && doc.currentPage < totalPages()) {
      goToPage(doc.currentPage + 1);
    }
  }

  function handleZoomIn() {
    if (!hasDocument()) return;
    const doc = getActiveDocument();
    const currentScale = doc?.scale || 1.5;
    const newScale = Math.min(5.0, currentScale * 1.25);
    setZoom(newScale);
  }

  function handleZoomOut() {
    if (!hasDocument()) return;
    const doc = getActiveDocument();
    const currentScale = doc?.scale || 1.5;
    const newScale = Math.max(0.25, currentScale / 1.25);
    setZoom(newScale);
  }

  // Rechtstreeks aanroepen: de events die hier eerder verstuurd werden
  // ('save-document', 'show-about', 'set-tool') had niemand opgevangen (#593).
  function handleSave() {
    setDrawerOpen(false);
    savePDF().catch((e) => console.warn('Save failed:', e));
  }

  function handleSaveAs() {
    setDrawerOpen(false);
    savePDFAs().catch((e) => console.warn('Save as failed:', e));
  }

  function handleFeedback() {
    setDrawerOpen(false);
    openDialog('feedback');
  }

  function handleAbout() {
    setDrawerOpen(false);
    openDialog('about');
  }

  // --- Acties uit het menu en de onderbalk ---

  async function handleShare() {
    const { deelHuidigDocument } = await import('../pdf/delen.js');
    await deelHuidigDocument();
  }

  // Afdrukken (#1505): het afdrukvenster van Android. Het voorbereiden duurt op
  // een grote tekeningenset even, dus staat er een voortgangsvenster bij.
  async function handlePrint() {
    const doc = getActiveDocument();
    if (!doc?.pdfDoc) return;
    const { drukAfOpAndroid, kanAfdrukken } = await import('../pdf/android-afdrukken.js');
    if (!kanAfdrukken()) {
      showMessage(t('mobileMore.printUnavailable'));
      return;
    }
    showLoading(t('mobileMore.printPreparing'));
    try {
      await drukAfOpAndroid(doc);
      hideLoading();
    } catch (err) {
      console.warn('Print failed:', err);
      hideLoading();
      showMessage(t('mobileMore.printFailed', { error: foutBericht(err) }));
    }
  }

  const pageLabel = (page) => t('symbolSearch.page', { ns: 'dialogs', page });

  // Een pagina als bladwijzer merken of het merk weghalen (#1500).
  function handleToggleBookmark(page) {
    const doc = getActiveDocument();
    if (!doc?.pdfDoc || isPdfAReadOnly()) return;
    wisselPaginaMerk(doc, page ?? doc.currentPage, pageLabel(page ?? doc.currentPage))
      .catch((e) => console.warn('Bookmark failed:', e));
  }

  function handleGoToBookmark(id) {
    import('../ui/panels/bookmarks.js').then((m) => m.selectBookmark(id));
  }

  // Per pagina of doorlopend (#1499); de keuze geldt ook voor het volgende document.
  const isContinuous = () => currentDoc()?.viewMode === 'continuous';
  async function handleToggleViewMode() {
    const mode = isContinuous() ? 'single' : 'continuous';
    state.preferences.defaultViewMode = mode;
    savePreferences();
    await setViewMode(mode);
  }

  // Ondertekenen (#1502): de handtekening komt midden in beeld en is daarna
  // geselecteerd, klaar om te verslepen en te vergroten.
  async function handleSign() {
    const doc = getActiveDocument();
    if (!doc?.pdfDoc || isPdfAReadOnly()) return;
    leaveMarkup();
    const r = document.getElementById('pdf-container').getBoundingClientRect();
    const p = clientNaarPagina(doc.currentPage, r.left + r.width / 2, r.top + r.height / 2);
    openDialog('signature', { x: p?.x ?? 150, y: p?.y ?? 150, page: doc.currentPage });
  }

  function leaveMarkup() {
    setMarkupMode(false);
    setTool('select');
  }

  function handleMarkup() {
    setMarkupMode(true);
    kiesPen(state.preferences, 'pen');
    setTool('draw');
  }

  // Eén tik op de pagina plaatst de tekst of notitie; daarna is selecteren
  // weer actief (maybeRevertToSelect in tools/manager.js).
  const toggleTool = (tool) => setTool(state.currentTool === tool ? 'select' : tool);

  // De knoppen bij een geselecteerde markering.
  const selection = () => geselecteerdeMarkeringen(currentDoc());
  const editable = () => {
    const sel = selection();
    return sel.length === 1 && !sel[0].locked && ['textbox', 'callout', 'comment', 'link'].includes(sel[0].type);
  };
  async function handleEditSelection() {
    const ann = selection()[0];
    if (!ann) return;
    if (ann.type === 'comment') {
      (await import('../bridge.js')).openStickyPopup(ann);
    } else if (ann.type === 'link') {
      (await import('../annotations/link/link-maken.js')).bewerkLink(ann);
    } else {
      (await import('../tools/text-editing.js')).startTextEditing(ann);
    }
  }
  function clearSelection() {
    const doc = getActiveDocument();
    if (!doc) return;
    doc.selectedAnnotation = null;
    doc.selectedAnnotations = [];
    redrawAnn();
  }

  // Een ander document of geen document meer: het zoeken en de vensters sluiten.
  createEffect(() => {
    currentDoc()?.id;
    setSearchOpen(false);
    setOverviewOpen(false);
    setOutlineOpen(false);
  });

  function redrawAnn() {
    import('../annotations/rendering.js').then((m) => {
      if (getActiveDocument()?.viewMode === 'continuous') m.redrawContinuous();
      else m.redrawAnnotations();
    });
  }

  async function handleImageInput(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const [foto, { addImageFromBytes }] = await Promise.all([
        import('../mobile/foto.js'), import('../annotations/image-drop.js'),
      ]);
      if (foto.moetHercoderen(file.type)) {
        const { bytes } = await foto.fotoNaarJpeg(file);
        await addImageFromBytes(bytes, foto.jpegNaam(file.name));
      } else {
        await addImageFromBytes(new Uint8Array(await file.arrayBuffer()), file.name);
      }
    } catch (err) {
      console.warn('Insert image failed:', err);
      showMessage(t('mobileMore.imageFailed', { error: foutBericht(err) }));
    }
  }

  async function handleScanInput(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      let doel = 'new';
      if (getActiveDocument()?.pdfDoc) {
        const { kiesUitKnoppen } = await import('../pdf/host-opslaan-als-ui.js');
        doel = await kiesUitKnoppen({
          title: t('mobileMore.scanDocument'),
          message: t('mobileMore.scanWhere'),
          knoppen: [
            { id: 'insert', label: t('mobileMore.scanInsertAfter'), primair: true },
            { id: 'new', label: t('mobileMore.scanNewDocument') },
            { id: null, label: t('cancel') },
          ],
        });
        if (!doel) return;
      }
      showLoading(t('mobileMore.scanBusy'));
      const { fotoNaarJpeg, scanDpi, SCAN_MAX_PX } = await import('../mobile/foto.js');
      const { bytes, breedte, hoogte } = await fotoNaarJpeg(file, { max: SCAN_MAX_PX });
      const paginas = [{ bytes, dpi: scanDpi(breedte, hoogte) }];
      if (doel === 'insert') {
        const { finishScan } = await import('../pdf/scanner.js');
        await finishScan(paginas, { ocr: false, destination: 'insert' });
      } else {
        // Een nieuw, naamloos document uit de bytes, zoals een PDF uit de
        // bestandskiezer (handleFileInput); Opslaan vraagt waar.
        const [{ imagesToPdf, scanDocumentName }, { markDocumentModified, updateWindowTitle }] = await Promise.all([
          import('../pdf/scan-to-pdf.js'), import('../ui/chrome/tabs.js'),
        ]);
        // createTab hergebruikt een tabblad met dezelfde naam: een tweede
        // scan in dezelfde minuut krijgt een eigen naam.
        const basis = scanDocumentName();
        let naam = basis;
        for (let n = 2; state.documents.some((d) => d.filePath === naam); n++) {
          naam = basis.replace(/\.pdf$/i, ` (${n}).pdf`);
        }
        const data = await imagesToPdf(paginas, { title: naam.replace(/\.pdf$/i, '') });
        const { index } = createTab(naam);
        await new Promise(r => setTimeout(r, 0));
        initDomElements();
        await loadPDF(naam, index, data);
        const doc = state.documents[index];
        if (doc) { doc.isUntitled = true; doc.fileName = naam; }
        markDocumentModified();
        updateWindowTitle();
      }
    } catch (err) {
      console.warn('Scan failed:', err);
      hideLoading();
      showMessage(t('mobileMore.scanFailed', { error: foutBericht(err) }));
      return;
    }
    hideLoading();
  }

  async function handleCopyMarkup() {
    const sel = geselecteerdeMarkeringen(getActiveDocument());
    if (sel.length === 0) return;
    const { copyAnnotation, copyAnnotations } = await import('../annotations/clipboard.js');
    if (sel.length > 1) copyAnnotations(sel);
    else copyAnnotation(sel[0]);
  }

  async function handlePasteMarkup() {
    const { pasteAnnotation, pasteAnnotations } = await import('../annotations/clipboard.js');
    if ((state.clipboardAnnotations?.length || 0) > 1) pasteAnnotations();
    else pasteAnnotation({ bijMuis: false });
  }

  async function handleDeleteMarkup() {
    const doc = getActiveDocument();
    const sel = geselecteerdeMarkeringen(doc);
    if (!doc || sel.length === 0) return;
    const { showConfirm } = await import('../ui/chrome/confirm-dialog.js');
    const ok = await showConfirm({
      title: tContext('deleteAnnotation.title'),
      message: sel.length > 1
        ? `${tContext('multiSelect.deleteAnnotations', { count: sel.length })}?`
        : tContext('deleteAnnotation.confirmSingle'),
      preferenceKey: 'confirmBeforeDelete',
    });
    if (!ok) return;
    const [{ deleteAnnotationsWithUndo }, { hideProperties }] = await Promise.all([
      import('../annotations/mutations.js'), import('../ui/panels/properties-panel.js'),
    ]);
    if (!deleteAnnotationsWithUndo(doc, sel).length) return;
    doc.selectedAnnotation = null;
    doc.selectedAnnotations = [];
    hideProperties();
    redrawAnn();
  }

  // Eén handler per item van MOBIELE_ACTIES (mobiele-acties.test.mjs).
  const ACTIE_HANDLERS = {
    open: handleOpen,
    save: handleSave,
    saveAs: handleSaveAs,
    share: handleShare,
    print: handlePrint,
    text: () => { leaveMarkup(); setTool('text'); },
    comment: () => { leaveMarkup(); setTool('comment'); },
    signature: handleSign,
    markup: handleMarkup,
    find: () => setSearchOpen(true),
    pageOverview: () => setOverviewOpen(true),
    outline: () => setOutlineOpen(true),
    viewMode: handleToggleViewMode,
    rotateLeft: () => draaiVanafKnop(-90),
    rotateRight: () => draaiVanafKnop(90),
    fullscreen: handleToggleFullscreen,
    darkMode: handleToggleDarkMode,
    insertImage: () => imageInputRef?.click(),
    // Hyperlink (#953): uit de tekstselectie, anders een vak slepen.
    insertLink: () => import('../annotations/link/link-maken.js').then((m) => m.startLink()),
    takePhoto: () => photoInputRef?.click(),
    scanDocument: () => scanInputRef?.click(),
    copyMarkup: handleCopyMarkup,
    pasteMarkup: handlePasteMarkup,
    deleteMarkup: handleDeleteMarkup,
  };

  function handlePickAction(id) {
    setDrawerOpen(false);
    ACTIE_HANDLERS[id]?.();
  }

  const label = (sleutel) => { const [ns, k] = sleutel.split(':'); return t(k, { ns }); };
  const aanStand = { viewMode: isContinuous, darkMode, fullscreen };
  const uit = (id) => actieUit(id, { doc: currentDoc(), state, alleenLezen: isPdfAReadOnly() });

  // --- Onderbalk (#1504) ---

  const curPage = () => currentDoc()?.currentPage || 1;
  // `i18n` is een "naamruimte:sleutel"; de id van een menu-actie doet hetzelfde als in het menu.
  const knop = (id, i18n, o = {}) => ({
    id, icoon: id, label: () => label(i18n), uit: () => uit(id), doe: () => ACTIE_HANDLERS[id](), ...o,
  });
  const stappen = [
    knop('undo', 'common:undo', { uit: () => !canUndo(), doe: () => undo() }),
    knop('redo', 'common:redo', { uit: () => !canRedo(), doe: () => redo() }),
  ];
  const balk = [
    [knop('markup', 'common:mobileMore.drawMarkup')],
    [
      knop('previous', 'common:pageNav.previousPage', { icoon: () => (isRTL() ? 'verder' : 'terug'), uit: () => curPage() <= 1, doe: handlePrevPage }),
      { maak: () => (
        <button class="mobile-page-info" onClick={handleOpenGoto} aria-label={t('leftPanel.goToPageLink')}>
          {localizeNumber(`${curPage()} / ${totalPages()}`)}
        </button>
      ) },
      knop('next', 'common:pageNav.nextPage', { icoon: () => (isRTL() ? 'terug' : 'verder'), uit: () => curPage() >= totalPages(), doe: handleNextPage }),
    ],
    [
      knop('pageOverview', 'properties:leftPanel.thumbnails'),
      knop('viewMode', 'ribbon:view.continuous', { icoon: 'doorlopend', aan: isContinuous }),
      knop('zoomOut', 'ribbon:home.zoomOut', { uit: () => false, doe: handleZoomOut }),
      knop('zoomIn', 'ribbon:home.zoomIn', { uit: () => false, doe: handleZoomIn }),
    ],
    stappen,
    [
      knop('text', 'ribbon:home.addText', { aan: () => state.currentTool === 'text', doe: () => toggleTool('text') }),
      knop('comment', 'ribbon:comment.note', { aan: () => state.currentTool === 'comment', doe: () => toggleTool('comment') }),
      knop('signature', 'ribbon:comment.signature'),
    ],
    [
      knop('rotateLeft', 'ribbon:home.rotateLeft'),
      knop('rotateRight', 'ribbon:home.rotateRight'),
      knop('fullscreen', 'ribbon:view.fullscreen', { icoon: () => (fullscreen() ? 'fullscreenUit' : 'fullscreen'), aan: fullscreen }),
    ],
  ];
  const selectieKnoppen = [
    { id: 'edit', icoon: 'markup', label: () => t('edit'), uit: () => !editable(), doe: handleEditSelection },
    { id: 'copy', icoon: 'copyMarkup', label: () => t('mobileMore.copyMarkup'), doe: handleCopyMarkup },
    { id: 'delete', icoon: 'deleteMarkup', label: () => t('mobileMore.deleteMarkup'), uit: () => uit('deleteMarkup'), doe: handleDeleteMarkup },
    ...stappen,
  ];
  const toonSelectie = () => selection().length > 0 && state.currentTool === 'select' && !state.isEditingText;

  // --- Dark mode toggle ---

  function handleToggleDarkMode() {
    const newMode = !darkMode();
    setDarkMode(newMode);
    applyTheme(newMode ? 'dark' : 'light');
  }

  // --- Go-to-page ---

  function handleOpenGoto() {
    const doc = getActiveDocument();
    setGotoValue(String(doc ? doc.currentPage : 1));
    setGotoOpen(true);
  }

  function handleGotoSubmit() {
    const num = parseInt(gotoValue(), 10);
    if (!isNaN(num)) {
      const clamped = Math.max(1, Math.min(num, totalPages()));
      goToPage(clamped);
    }
    setGotoOpen(false);
  }

  function handleGotoKeyDown(e) {
    if (e.key === 'Enter') {
      handleGotoSubmit();
    } else if (e.key === 'Escape') {
      setGotoOpen(false);
    }
  }

  // --- Fullscreen ---

  function handleToggleFullscreen() {
    const newState = !fullscreen();
    setFullscreen(newState);
    setBarsVisible(false);

    if (newState) {
      try {
        document.documentElement.requestFullscreen?.();
      } catch (e) { /* ignore */ }
    } else {
      try {
        if (document.fullscreenElement) {
          document.exitFullscreen?.();
        }
      } catch (e) { /* ignore */ }
    }
  }

  // Met een gereedschap, een selectie of de zoekbalk blijven de balken staan:
  // een tik op de pagina is dan voor het gereedschap, en Gereed staat in de balk.
  const barsNeeded = () => markupMode() || searchOpen() || state.currentTool !== 'select' || toonSelectie();

  function handleFullscreenTap() {
    if (!fullscreen() || state.currentTool !== 'select') return;

    if (barsVisible()) {
      setBarsVisible(false);
      if (barsTimer) clearTimeout(barsTimer);
    } else {
      setBarsVisible(true);
      if (barsTimer) clearTimeout(barsTimer);
      barsTimer = setTimeout(() => {
        setBarsVisible(false);
      }, 3000);
    }
  }

  // --- Text copy ---

  async function handleCopyText() {
    const text = getSelectedText();
    if (text) {
      try {
        await navigator.clipboard.writeText(text);
        setCopyFabVisible(false);
        window.getSelection()?.removeAllRanges();
      } catch (e) {
        console.warn('Failed to copy text:', e);
      }
    }
  }

  // --- Collapsible toolbar ---

  function handleToggleCollapse() {
    setToolbarCollapsed(!toolbarCollapsed());
  }

  return (
    <div class="mobile-app" classList={{ fullscreen: fullscreen(), 'bars-visible': barsVisible() || barsNeeded() }}>
      {/* Hidden file input for browser fallback */}
      <input
        type="file"
        accept=".pdf,application/pdf"
        style="display:none"
        ref={fileInputRef}
        onChange={handleFileInput}
      />
      <input type="file" accept="image/*" style="display:none" ref={imageInputRef} onChange={handleImageInput} />
      <input type="file" accept="image/*" capture="environment" style="display:none" ref={photoInputRef} onChange={handleImageInput} />
      <input type="file" accept="image/*" capture="environment" style="display:none" ref={scanInputRef} onChange={handleScanInput} />

      {/* Bovenbalk: één menu (#1504), de bladwijzer van deze pagina en zoeken. */}
      <Show when={searchOpen() && hasDocument()} fallback={
        <div class="mobile-topbar">
          <button class="mobile-topbar-btn" id="mobile-menu" onClick={() => setDrawerOpen(true)} aria-label={t('leftPanel.annotationsMenu', { ns: 'properties' })}>
            <MobielIcoon naam="menu" maat={24} />
          </button>
          <span class="mobile-topbar-title">{fileName()}</span>
          <Show when={hasDocument()} fallback={
            <button class="mobile-topbar-btn" onClick={handleOpen} aria-label={t('open')}>
              <MobielIcoon naam="open" maat={24} />
            </button>
          }>
            <button
              class="mobile-topbar-btn"
              id="mobile-bookmark"
              classList={{ active: isGemerkt(currentDoc(), curPage()) }}
              disabled={isPdfAReadOnly()}
              aria-pressed={isGemerkt(currentDoc(), curPage())}
              aria-label={tContext('page.addBookmark')}
              onClick={() => handleToggleBookmark()}
            >
              <MobielIcoon naam={isGemerkt(currentDoc(), curPage()) ? 'bladwijzerVol' : 'bladwijzer'} />
            </button>
            <button class="mobile-topbar-btn" id="mobile-find" onClick={() => setSearchOpen(true)} aria-label={t('find')}>
              <MobielIcoon naam="zoeken" />
            </button>
          </Show>
        </div>
      }>
        <MobielZoeken onClose={() => setSearchOpen(false)} />
      </Show>

      {/* Main PDF view */}
      <div class="mobile-main" ref={mainRef} onClick={handleFullscreenTap}>
        <Show when={isContinuous() && totalPages() > 1}>
          <MobieleSchuifbalk onBladwijzer={handleGoToBookmark} />
        </Show>
        <Show when={!hasDocument()}>
          <div class="mobile-placeholder">
            <MobielIcoon naam="document" maat={64} />
            <p>{t('noDocuments')}</p>
            <button class="mobile-open-btn" onClick={handleOpen}>
              {t('open')} PDF
            </button>
          </div>
        </Show>

        <div id="placeholder" style="display:none"></div>
        <div id="pdf-container" class="mobile-pdf-container" classList={{ visible: hasDocument() }}>
          <div id="canvas-wrapper">
            <div id="canvas-container" class="single-page-container">
              <canvas id="pdf-canvas"></canvas>
              <canvas id="text-highlight-canvas"></canvas>
              <canvas id="annotation-canvas"></canvas>
            </div>
            <div id="continuous-container" class="continuous-container"></div>
          </div>
        </div>
      </div>

      {/* Onderbalk: de markeerstand, de selectie of de gewone knoppen. */}
      <Show when={hasDocument()}>
        <div class="mobile-bottombar" classList={{ collapsed: toolbarCollapsed() }}>
          <button class="mobile-toolbar-collapse-handle" onClick={handleToggleCollapse} aria-expanded={!toolbarCollapsed()} aria-label={t('home.tools', { ns: 'ribbon' })}>
            <MobielIcoon naam={toolbarCollapsed() ? 'omhoog' : 'omlaag'} maat={16} />
          </button>
          <Show when={!toolbarCollapsed()}>
            <Show when={toonSelectie()}>
              <div class="mobile-markup-row">
                <div class="mobile-toolbar-content" role="toolbar">
                  <For each={selectieKnoppen}>{(k) => <BalkKnop k={k} />}</For>
                </div>
                <button class="mobile-done" data-knop="selection-done" onClick={clearSelection}>
                  <MobielIcoon naam="klaar" maat={20} />
                  <span>{t('wizard.done', { ns: 'properties' })}</span>
                </button>
              </div>
            </Show>
            <Show when={!toonSelectie()}>
              <Show when={markupMode()} fallback={<MobieleWerkbalk groepen={balk} />}>
                <MarkeerBalk stappen={stappen} onKlaar={leaveMarkup} />
              </Show>
            </Show>
          </Show>
        </div>
      </Show>

      <Show when={overviewOpen() && hasDocument()}>
        <PaginaOverzicht onClose={() => setOverviewOpen(false)} onMerk={handleToggleBookmark} />
      </Show>
      <Show when={outlineOpen() && hasDocument()}>
        <MobieleInhoud onClose={() => setOutlineOpen(false)} onBladwijzer={handleGoToBookmark} />
      </Show>

      {/* Go-to-page dialog */}
      <Show when={gotoOpen()}>
        <div class="mobile-goto-overlay" onClick={() => setGotoOpen(false)}>
          <div class="mobile-goto-dialog" onClick={(e) => e.stopPropagation()}>
            <h3>{t('leftPanel.goToPageLink')}</h3>
            <input
              type="text" inputmode="decimal" data-getal
              min="1"
              max={totalPages()}
              value={gotoValue()}
              onInput={(e) => setGotoValue(e.target.value)}
              onKeyDown={handleGotoKeyDown}
              autofocus
            />
            <div class="mobile-goto-buttons">
              <button onClick={() => setGotoOpen(false)}>{t('cancel')}</button>
              <button class="primary" onClick={handleGotoSubmit}>{t('ok')}</button>
            </div>
          </div>
        </div>
      </Show>

      {/* Copy text FAB */}
      <Show when={copyFabVisible() && hasDocument()}>
        <button class="mobile-copy-fab" onClick={handleCopyText}>
          <MobielIcoon naam="copyMarkup" maat={18} />
          {t('copy')}
        </button>
      </Show>

      {/* Slide-out drawer */}
      <div class="mobile-drawer-overlay" classList={{ open: drawerOpen() }} onClick={() => setDrawerOpen(false)}>
        <div class="mobile-drawer" classList={{ open: drawerOpen() }} onClick={(e) => e.stopPropagation()}>
          <div class="mobile-drawer-header">
            <span>Open PDF Studio</span>
            <button class="mobile-drawer-close" onClick={() => setDrawerOpen(false)} aria-label={t('close')}>
              <MobielIcoon naam="sluiten" maat={24} />
            </button>
          </div>
          <div class="mobile-drawer-items">
            <For each={MOBIELE_GROEPEN}>
              {(groep) => (
                <Show when={hasDocument() || groep.acties.some((a) => !uit(a.id))}>
                  <div class="mobile-drawer-section-label">{label(groep.label)}</div>
                  <For each={groep.acties}>
                    {(item) => (
                      <Show when={hasDocument() || !uit(item.id)}>
                        <button
                          class="mobile-drawer-item"
                          id={`mobile-action-${item.id}`}
                          disabled={uit(item.id)}
                          aria-pressed={aanStand[item.id] ? aanStand[item.id]() : undefined}
                          onClick={() => handlePickAction(item.id)}
                        >
                          <MobielIcoon naam={ACTIE_ICONEN[item.id] || item.id} maat={20} />
                          <span class="mobile-drawer-item-label">{label(item.label)}</span>
                          <Show when={aanStand[item.id]?.()}><MobielIcoon naam="klaar" maat={18} /></Show>
                        </button>
                      </Show>
                    )}
                  </For>
                  <div class="mobile-drawer-divider"></div>
                </Show>
              )}
            </For>

            {/* Recent files */}
            <Show when={recentFiles().length > 0}>
              <div class="mobile-drawer-section-label">{t('openPanel.recentFiles', { ns: 'appMenu' })}</div>
              <For each={recentFiles()}>
                {(recent) => (
                  <button class="mobile-recent-item" onClick={() => handleOpenRecent(recent)}>
                    <MobielIcoon naam="document" maat={18} />
                    <span class="mobile-recent-item-name">{recent.name}</span>
                  </button>
                )}
              </For>
              <button class="mobile-recent-clear" onClick={handleClearRecents}>
                {t('clear')}
              </button>
              <div class="mobile-drawer-divider"></div>
            </Show>

            <button class="mobile-drawer-item" onClick={() => { setDrawerOpen(false); setPrefsOpen(true); }}>
              <MobielIcoon naam="preferences" maat={20} />
              <span>{t('preferences')}</span>
            </button>
            <button
              class="mobile-drawer-item"
              id="mobile-send-feedback"
              disabled={feedbackUit}
              title={feedbackUit ? meldingTekst(t, t('sendFeedback')) : undefined}
              onClick={handleFeedback}
            >
              <MobielIcoon naam="feedback" maat={20} />
              <span>{t('sendFeedback')}</span>
            </button>
            <button class="mobile-drawer-item" onClick={handleAbout}>
              <MobielIcoon naam="about" maat={20} />
              <span>{tRibbon('help.about')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile preferences full-screen page */}
      <Show when={prefsOpen()}>
        <MobilePreferences onClose={() => setPrefsOpen(false)} onThemeChange={(theme) => setDarkMode(theme === 'dark')} />
      </Show>

      {/* Dialogen (feedback, over, meldingen, notities): zonder deze host
          opende openDialog() op mobiel niets (#593). */}
      <DialogHost />
      <LoadingOverlay />
    </div>
  );
}

// Acties zonder eigen icoon van dezelfde naam.
const ACTIE_ICONEN = { saveAs: 'save', find: 'zoeken', viewMode: 'doorlopend' };

function MobilePreferences(props) {
  const { t } = useTranslation('preferences');
  const { t: tRibbon } = useTranslation('ribbon');

  function update(key, value) {
    state.preferences[key] = value;
    savePreferences();
  }

  function handleThemeChange(value) {
    update('theme', value);
    applyTheme(value);
    const resolved = value === 'system' ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : value;
    props.onThemeChange?.(resolved);
  }

  function handleLanguageChange(value) {
    update('language', value);
    changeLanguage(value);
  }

  return (
    <div class="mobile-prefs-page">
      <div class="mobile-prefs-header">
        <button class="mobile-topbar-btn" onClick={props.onClose} aria-label={t('close', { ns: 'common' })}>
          <MobielIcoon naam="terug" maat={24} />
        </button>
        <span class="mobile-prefs-title">{t('title')}</span>
      </div>

      <div class="mobile-prefs-body">
        <div class="mobile-prefs-section">
          <div class="mobile-prefs-section-title">{t('general.theme')}</div>
          <select value={state.preferences.theme || 'system'} onChange={e => handleThemeChange(e.target.value)}>
            <option value="system">{tRibbon('theme.system')}</option>
            <option value="light">{tRibbon('theme.light')}</option>
            <option value="dark">{tRibbon('theme.dark')}</option>
            <option value="blue">{tRibbon('theme.blue')}</option>
            <option value="highContrast">{tRibbon('theme.highContrast')}</option>
          </select>
        </div>

        <div class="mobile-prefs-section">
          <div class="mobile-prefs-section-title">{t('general.language')}</div>
          <select value={state.preferences.language || 'auto'} onChange={e => handleLanguageChange(e.target.value)}>
            <For each={LANGUAGES}>
              {(lang) => <option value={lang.code}>{lang.code === 'auto' ? 'Auto-detect' : lang.name}</option>}
            </For>
          </select>
        </div>

        <div class="mobile-prefs-section">
          <div class="mobile-prefs-section-title">{t('general.author')}</div>
          <input type="text" value={state.preferences.authorName || ''} onInput={e => update('authorName', e.target.value)} placeholder="Author name" />
        </div>

        <div class="mobile-prefs-section">
          <div class="mobile-prefs-section-title">{t('annotations.generalDefaults')}</div>
          <div class="mobile-prefs-row">
            <label>{t('annotations.defaultAnnotationColor')}</label>
            <input type="color" value={state.preferences.defaultAnnotationColor || '#ff0000'} onInput={e => update('defaultAnnotationColor', e.target.value)} />
          </div>
          <div class="mobile-prefs-row">
            <label>{t('annotations.defaultLineWidth')}</label>
            <input type="text" inputmode="decimal" data-getal min="1" max="20" value={state.preferences.defaultLineWidth || 3} onInput={e => update('defaultLineWidth', parseInt(e.target.value) || 3)} />
          </div>
          <div class="mobile-prefs-row">
            <label>{t('annotations.highlightOpacity')}</label>
            <input type="range" min="10" max="100" value={state.preferences.highlightOpacity || 30} onInput={e => update('highlightOpacity', parseInt(e.target.value))} />
            <span class="mobile-prefs-range-value">{state.preferences.highlightOpacity || 30}%</span>
          </div>
        </div>

        <div class="mobile-prefs-section">
          <div class="mobile-prefs-section-title">{t('behavior.startup')}</div>
          <label class="mobile-prefs-toggle">
            <span>{t('behavior.restoreLastSession')}</span>
            <input type="checkbox" checked={state.preferences.restoreLastSession ?? true} onChange={e => update('restoreLastSession', e.target.checked)} />
          </label>
        </div>

        <div class="mobile-prefs-section">
          <div class="mobile-prefs-section-title">{t('behavior.deletion')}</div>
          <label class="mobile-prefs-toggle">
            <span>{t('behavior.confirmBeforeDeleting')}</span>
            <input type="checkbox" checked={state.preferences.confirmBeforeDelete ?? true} onChange={e => update('confirmBeforeDelete', e.target.checked)} />
          </label>
        </div>
      </div>
    </div>
  );
}
