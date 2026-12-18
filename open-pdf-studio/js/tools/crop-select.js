import { getActiveDocument } from '../core/state.js';
import { isPdfAReadOnly } from '../pdf/loader.js';
import { render } from 'solid-js/web';
import CropSelectOverlay from '../solid/components/CropSelectOverlay.jsx';
import { endScreenshot, openDialog } from '../bridge.js';
import { getCurrentCanvases } from './screenshot.js';
import { paginaViewport } from '../pdf/pagina-viewport.js';
import { viewportGeometrie, rectNaarPagina } from '../pdf/weergave-rotatie.js';

let cancel = null;
let generation = 0;
export async function startCropSelection() {
  const ticket = ++generation;
  cancel?.();
  const doc = getActiveDocument();
  if (!doc?.pdfDoc || isPdfAReadOnly()) return;
  const source = doc.pdfDoc, pageNum = doc.currentPage, rotation = doc.pageRotations[pageNum] || 0;
  const isCurrent = () => getActiveDocument() === doc && doc.pdfDoc === source
    && doc.currentPage === pageNum && (doc.pageRotations[pageNum] || 0) === rotation;
  const pdfPage = await source.getPage(pageNum);
  if (!isCurrent() || ticket !== generation) return;
  const appViewport = paginaViewport(pdfPage, { scale: 1, rotation: (pdfPage.rotate + rotation) % 360 });
  const viewRotation = doc.viewRotation || 0;
  const visual = paginaViewport(pdfPage, { scale: 1, rotation: (pdfPage.rotate + rotation + viewRotation) % 360 });
  const canvases = getCurrentCanvases();
  if (!canvases?.container) return;
  const container = canvases.container, c = container.getBoundingClientRect();
  const vp = doc.viewMode !== 'continuous' && window.__pdfViewport?.active ? window.__pdfViewport : null;
  if (vp && vp.pageNum !== pageNum) return;
  // Beide renderers tonen app-eenheden (UserUnit is genormaliseerd).
  // Gebruik de werkelijke CSS-maten, ook bij afronding of weergaverotatie.
  const g = vp ? viewportGeometrie(vp) : null;
  const page = vp ? { left: vp.offsetX, top: vp.offsetY, width: g.schermBreedte * vp.zoom, height: g.schermHoogte * vp.zoom }
    : { left: 0, top: 0, width: c.width, height: c.height };
  const x = Math.max(0, page.left), y = Math.max(0, page.top);
  const width = Math.min(c.width, page.left + page.width) - x;
  const height = Math.min(c.height, page.top + page.height) - y;
  if (width <= 5 || height <= 5) return;
  const frame = () => {
    const vp = doc.viewMode !== 'continuous' && window.__pdfViewport?.active ? window.__pdfViewport : {};
    return JSON.stringify([doc.viewMode, doc.scale, doc.viewRotation, vp.pageNum, vp.zoom, vp.offsetX, vp.offsetY,
      vp.rotation, vp.viewRotation, vp.pageW, vp.pageH, container.clientWidth, container.clientHeight]);
  };
  const initialFrame = frame();
  endScreenshot();
  const mount = document.createElement('div');
  mount.id = 'crop-select-overlay-root';
  mount.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${width}px;height:${height}px;z-index:500;pointer-events:none;`;
  container.appendChild(mount);
  let dispose;
  const cleanup = () => { clearInterval(timer); dispose?.(); mount.remove(); if (cancel === cleanup) cancel = null; };
  const timer = setInterval(() => { if (!isCurrent() || frame() !== initialFrame || !mount.isConnected) cleanup(); }, 100);
  cancel = cleanup;
  dispose = render(() => CropSelectOverlay({
    onCancel: cleanup,
    onConfirm: r => {
      if (!isCurrent() || frame() !== initialFrame) { cleanup(); return; }
      const p = rectNaarPagina({ x: (r.left + x - page.left) * visual.width / page.width,
        y: (r.top + y - page.top) * visual.height / page.height,
        width: r.width * visual.width / page.width, height: r.height * visual.height / page.height },
        appViewport.width, appViewport.height, viewRotation);
      const rect = { x: p.x, y: p.y, w: p.width, h: p.height };
      cleanup();
      if (rect) openDialog('crop-margins', { totalPages: source.numPages, currentPage: pageNum,
        selection: { pageNum, rect, isCurrent } });
    },
  }), mount);
}
