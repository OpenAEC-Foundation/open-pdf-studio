import { documentSoort } from '../pdf/document-extensies.js';
import { openOmzetten } from '../pdf/open-omzetten.js';
import { openDialog, getDialogs } from '../solid/stores/dialogStore.js';
import { dropDoelBijPunt } from './panels/miniatuur-slepen.js';
import { installSpacePan } from '../tools/space-pan.js';
import { state, getActiveDocument } from '../core/state.js';
import { annotationCanvas } from './dom-elements.js';
import { handlePointerDown, handlePointerMove, handlePointerUp, handlePointerCancel, handleDblClick, herhaalLaatsteBeweging } from '../tools/tool-dispatcher.js';
import { installeerSleepVolgen } from '../tools/sleep-volgen.js';
import { viewport as pdfViewport, volgViewport } from '../pdf/pdf-viewport.js';
import { registerAllTools } from '../tools/tools/index.js';
import { initKeyboardHandlers } from '../tools/keyboard-handlers.js';
import { installeerMiddelmuisPan } from '../tools/middelmuis-pan.js';
import { installeerHandZoom } from '../tools/hand-zoom.js';
import { installeerScrollPanVangnet } from '../tools/pan-handler.js';
import { loadPDFIfNeeded, isPdfAReadOnly } from '../pdf/loader.js';
import { cacheWebFile, isTauri } from '../core/platform.js';
import { openGesleepteBestanden } from './setup/gesleept-bestand.js';
import { createTab } from './chrome/tabs.js';
import { addImageFromFile } from '../annotations/image-drop.js';
import { maxPaneelBreedte } from './panels/miniatuur-maat.js';
import { bewaarLayoutVoorkeur } from '../core/layout-voorkeur.js';
import { pageDropTarget } from './page-drop-target.js';

// Sub-module imports
import { setupWheelZoom } from './setup/navigation-events.js';

// Image file extensions
const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp', '.svg'];

function getFileExtension(name) {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.substring(dot).toLowerCase() : '';
}

// Setup drag and drop for PDF and image files
function setupDragDrop() {
  // Prevent default browser drag behavior globally
  document.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); });
  document.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); });

  if (isTauri()) {
    setupTauriDragDrop();
  } else {
    setupHtmlDragDrop();
  }
}

// Stage the insertion in Edit Pages so dropping a file can still be cancelled.
function stageThumbnailDrop(items, x, y) {
  const panel = document.elementFromPoint(x, y)?.closest('#thumbnails-container');
  if (!panel || !items.length || !getActiveDocument()?.pdfDoc || getDialogs().length || isPdfAReadOnly()) return false;
  if (!items.every(item => getFileExtension(typeof item === 'string' ? item : item.name) === '.pdf')) return false;
  const tiles = Array.from(panel.querySelectorAll('.thumbnail-item[data-page]'), tile => {
    const { left, top, right, bottom } = tile.getBoundingClientRect();
    return { page: Number(tile.dataset.page), left, top, right, bottom };
  });
  const columns = getComputedStyle(panel).gridTemplateColumns.trim().split(/\s+/).length;
  const target = dropDoelBijPunt(tiles, x, y, columns > 1);
  if (!target) return false;
  const gap = target.page - (target.position === 'before' ? 1 : 0);
  openDialog('page-organizer', { items, gap, documentId: getActiveDocument().id });
  return true;
}

// Tauri v2: use onDragDropEvent for reliable file paths.
// Also drives the cross-instance tab re-dock UX: when a PDF (e.g. a tab being
// dragged out of ANOTHER app instance) hovers over this window's tab bar we
// show a highlight, and dropping docks it as a new tab.
function setupTauriDragDrop() {
  try {
    const webview = window.__TAURI__?.webviewWindow;
    if (!webview) return;

    const currentWebview = webview.getCurrentWebviewWindow();
    currentWebview.onDragDropEvent(async (event) => {
      const t = event.payload.type;

      // The Edit Pages organizer is open (#764): a dropped PDF is inserted
      // into its page grid at the drop position, not opened in a new tab.
      const organizer = pageDropTarget();
      if (organizer) {
        const dpr = window.devicePixelRatio || 1;
        const x = (event.payload.position?.x ?? 0) / dpr;
        const y = (event.payload.position?.y ?? 0) / dpr;
        if (t === 'over' || t === 'enter') organizer.over(x, y);
        else if (t === 'leave') organizer.leave();
        else if (t === 'drop') organizer.drop(event.payload.paths || [], x, y);
        return;
      }

      // enter / over: while a drag hovers the window, light up the tab bar as
      // the dock target (the "where it will land" preview the user asked for).
      if (t === 'over' || t === 'enter') {
        updateDockHighlight(event.payload.position);
        return;
      }
      if (t === 'leave') {
        clearDockHighlight();
        return;
      }
      if (t !== 'drop') return;

      clearDockHighlight();

      // Self-drop guard: if THIS instance started the drag (dragging its own
      // tab out) and the drop landed back on itself, don't re-open a duplicate
      // — just flag it so the drag-out side keeps the tab in place.
      if (window.__OPDS_DRAGGING_OUT__) {
        window.__OPDS_SELF_DROP__ = true;
        return;
      }

      const paths = event.payload.paths;
      if (!paths || paths.length === 0) return;

      const point = event.payload.position;
      const dpr = window.devicePixelRatio || 1;
      if (point && stageThumbnailDrop(paths, point.x / dpr, point.y / dpr)) return;

      for (const filePath of paths) {
        const ext = getFileExtension(filePath);
        const soort = documentSoort(filePath);
        if (soort === 'pdf') {
          const { index } = createTab(filePath);
          await loadPDFIfNeeded(filePath, index);
        } else if (soort === 'epub') {
          // Een EPUB opent in de leesweergave (epub/), in een eigen tabblad.
          const { index } = createTab(filePath);
          await loadPDFIfNeeded(filePath, index);
        } else if (soort) {
          // Een tekening (DWG/DXF, DWF/DWFx) wordt eerst omgezet (#400, #1367).
          await openOmzetten(filePath);
        } else if (IMAGE_EXTENSIONS.includes(ext)) {
          await addImageFromFile(filePath);
        }
      }
    });
  } catch (e) {
    console.warn('Failed to setup Tauri drag-drop:', e);
    setupHtmlDragDrop();
  }
}

// Show/hide the tab-bar dock highlight based on whether the drag cursor is
// near the top of the window (over the document tab bar). `position` is in
// physical pixels relative to the window's top-left.
function updateDockHighlight(position) {
  const tabs = document.getElementById('document-tabs');
  if (!tabs) return;
  // Convert the physical cursor Y to CSS px and test against the tab bar rect
  // plus a generous catch margin below it.
  const dpr = window.devicePixelRatio || 1;
  const cssY = (position?.y ?? 0) / dpr;
  const rect = tabs.getBoundingClientRect();
  const overBar = cssY >= rect.top - 8 && cssY <= rect.bottom + 40;
  tabs.classList.toggle('drag-dock-target', overBar);
}

function clearDockHighlight() {
  const tabs = document.getElementById('document-tabs');
  if (tabs) tabs.classList.remove('drag-dock-target');
}

// Terugval voor de browser: daar levert een drop een File-object zonder pad,
// dus gaan de BYTES naar de webbestandscache en opent het tabblad op de
// bestandsnaam — precies wat de bestandskiezer ook doet (#456).
function setupHtmlDragDrop() {
  const dropZone = document.body;
  dropZone.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;

    if (stageThumbnailDrop(Array.from(files), e.clientX, e.clientY)) return;

    await openGesleepteBestanden(files, {
      openPdf: async (naam, bytes) => {
        cacheWebFile(naam, bytes);
        const { index } = createTab(naam);
        await loadPDFIfNeeded(naam, index);
      },
      openAfbeelding: async (blob) => {
        const { pasteImageFromBlob } = await import('../annotations/clipboard.js');
        await pasteImageFromBlob(blob);
      },
      openEpub: async (naam, bytes) => {
        cacheWebFile(naam, bytes);
        const { index } = createTab(naam);
        await loadPDFIfNeeded(naam, index);
      },
      openDwf: async (naam, bytes) => {
        const { openDwfBestand } = await import('../pdf/dwfx/dwf-openen.js');
        await openDwfBestand(naam, { bytes });
      },
      geenWebvariant: async () => {
        const { meldAlleenBureaublad } = await import('../core/webfuncties.js');
        await meldAlleenBureaublad('CAD');
      },
    });
  });
}

// Setup resizable panel handles
function setupPanelResize() {
  const leftPanel = document.getElementById('left-panel');
  const leftHandle = document.getElementById('left-panel-resize');

  if (leftPanel && leftHandle) {
    let startX, startWidth;

    leftHandle.addEventListener('mousedown', (e) => {
      e.preventDefault();
      startX = e.clientX;
      startWidth = leftPanel.offsetWidth;
      leftHandle.classList.add('dragging');
      leftPanel.style.transition = 'none';
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'col-resize';

      const onMouseMove = (e) => {
        // Don't resize if collapsed
        if (leftPanel.classList.contains('collapsed')) return;
        const isRtl = document.documentElement.dir === 'rtl';
        const delta = e.clientX - startX;
        // Tot 60% van het venster, zodat de miniaturen in kolommen passen (#579).
        const maxWidth = maxPaneelBreedte(window.innerWidth);
        const newWidth = Math.max(120, Math.min(maxWidth, startWidth + (isRtl ? -delta : delta)));
        leftPanel.style.width = newWidth + 'px';
      };

      const onMouseUp = () => {
        leftHandle.classList.remove('dragging');
        leftPanel.style.transition = '';
        document.body.style.userSelect = '';
        document.body.style.cursor = '';
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
        // Versleepte breedte blijft over een herstart bewaard (#932).
        const breedte = parseFloat(leftPanel.style.width);
        if (!leftPanel.classList.contains('collapsed') && Number.isFinite(breedte)) {
          bewaarLayoutVoorkeur('leftPanelWidth', Math.round(breedte));
        }
      };

      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    });
  }
}

// Setup all event listeners
export function setupEventListeners() {
  // Register all tool handlers
  registerAllTools();

  // Canvas pointer events (single page mode) — pointer events enable setPointerCapture
  if (annotationCanvas) {
    annotationCanvas.addEventListener('pointerdown', handlePointerDown);
    annotationCanvas.addEventListener('pointermove', handlePointerMove);
    annotationCanvas.addEventListener('pointerup', handlePointerUp);
    // Vinger of pen afgebroken (#671): het gebaar netjes afronden.
    annotationCanvas.addEventListener('pointercancel', handlePointerCancel);
    annotationCanvas.addEventListener('dblclick', handleDblClick);
  }

  // Middelmuis-slepen pant bij elk gereedschap en overal in de weergave
  installSpacePan();
  installeerMiddelmuisPan();
  // De rechterknop (#1241) staat standaard uit en hoort niet in de
  // startbundel: als eigen stukje, direct na het starten.
  import('../tools/rechtermuis-pan.js')
    .then(({ installeerRechtermuisPan }) => installeerRechtermuisPan())
    .catch((e) => console.warn('[setup] right button pan not installed:', e));
  // Vorige en volgende weergave (#1326), als eigen stukje na het starten.
  Promise.all([import('../pdf/weergave-geschiedenis.js'), import('../pdf/pdf-viewport.js'), import('../pdf/renderer.js'), import('../core/state.js')])
    .then(([g, vp, r, st]) => g.volgWeergaven({
      actiefDocument: () => st.getActiveDocument(),
      container: () => document.getElementById('pdf-container'),
      viewport: () => vp.viewport,
      volgViewport: vp.volgViewport,
      naarPagina: (n) => r.goToPage(n),
      zetViewport: (stand) => vp.zetViewportStand(stand),
      zetZoom: (schaal) => r.setZoom(schaal),
      // Leest pagina, zoom en weergave van het actieve document (reactief).
      reactief: () => {
        const d = st.state.documents[st.state.activeDocumentIndex];
        return [st.state.activeDocumentIndex, d?.currentPage, d?.scale, d?.viewMode];
      },
    }))
    .catch((e) => console.warn('[setup] view history not installed:', e));
  // Klik en Ctrl + sleep met de hand zoomen (#1161)
  installeerHandZoom();
  // Een pan die zijn loslaten mist (venster kwijt) breekt af (#1013)
  installeerScrollPanVangnet();

  // Catch pointerup outside canvas to stop stuck drawing/shape state
  document.addEventListener('pointerup', handlePointerUp);

  initKeyboardHandlers();
  setupDragDrop();
  setupWheelZoom();
  // Scrollen en zoomen tijdens een sleep: het gesleepte object volgt (#1594).
  installeerSleepVolgen({
    volgViewport,
    stand: () => ({ zoom: pdfViewport.zoom, offsetX: pdfViewport.offsetX, offsetY: pdfViewport.offsetY }),
    container: document.getElementById('pdf-container'),
    herhaal: (direct) => herhaalLaatsteBeweging({ direct }),
  });
  setupPanelResize();

  // Track the cursor in app-space for the move engine — required for the
  // "hover an annotation and press G/mv" grab (it was exported but never
  // installed, so hover-grab silently did nothing).
  import('../tools/g-move-mode.js').then(m => m.installGMoveMouseTracker());
}
