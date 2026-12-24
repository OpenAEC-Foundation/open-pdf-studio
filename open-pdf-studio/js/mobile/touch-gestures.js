// Aanraakgebaren op de pagina in de mobiele weergave: knijpen en schuiven met
// twee vingers, vegen om te bladeren, dubbeltikken en een geselecteerde
// markering met de vinger verslepen. De regels zelf staan in gebaar-regels.js.

import { fitWidth, fitPage, goToPage, continuousZoomBy, zoomEnkelePaginaNaar } from '../pdf/renderer.js';
import { state, getActiveDocument } from '../core/state.js';
import { findHandleAt } from '../annotations/handles.js';
import { findAnnotationAt } from '../annotations/geometry.js';
import { resolvePointerCoords } from '../tools/tool-context.js';
import { breekGebaarAf, hervatGebaren, handleDblClick } from '../tools/tool-dispatcher.js';
import { bladerRichting, gereedschapNeemtVeeg, knijpSchaal, tweeVingers } from './gebaar-regels.js';

const opPagina = (doel) => !!doel?.closest?.('#canvas-wrapper');

function schuifvak() {
  return document.getElementById('pdf-container');
}

/** De markering onder een punt op het scherm: { ann, geselecteerd } of null. */
function markeringOnder(e) {
  const doc = getActiveDocument();
  if (!doc?.pdfDoc || !opPagina(e.target)) return null;
  const c = resolvePointerCoords(e);
  if (!c.canvas) return null;
  const sel = doc.selectedAnnotations || [];
  if (sel.length === 1 && sel[0].page === c.pageNum
      && findHandleAt(c.x, c.y, sel[0], doc.scale || 1, { vinger: true })) {
    return { ann: sel[0], geselecteerd: true };
  }
  const ann = findAnnotationAt(c.x, c.y, c.pageNum);
  return ann ? { ann, geselecteerd: sel.includes(ann) } : null;
}

/**
 * Zet de gebaren op het hoofdvak van de mobiele weergave. Geeft een functie
 * die ze er weer af haalt.
 */
export function initAanraakgebaren(vak) {
  let onder = null; // wat er onder de eerste vinger lag, vóór het gereedschap
  let veeg = null; // { x, y, tijd, scrollLeft, maxScroll }
  let knijp = null; // { begin, schaal, x, y, factor }
  let vorigeTik = null;
  let breedPassend = false;

  // In de capture-fase: het gereedschap selecteert op pointerdown, en alleen
  // een markering die al geselecteerd was, is met de vinger te verslepen.
  const opPointerDown = (e) => {
    if (e.pointerType === 'mouse' || !e.isPrimary) return;
    onder = state.currentTool === 'select' ? markeringOnder(e) : null;
  };

  const beginKnijp = (e) => {
    const doc = getActiveDocument();
    if (!doc?.pdfDoc) return;
    if (gereedschapNeemtVeeg(state.currentTool) || state.isDragging || state.isResizing) breekGebaarAf();
    const m = tweeVingers(e.touches[0], e.touches[1]);
    knijp = { doc, begin: m, laatste: m, schaal: doc.scale || 1, factor: 1 };
  };

  const opTouchStart = (e) => {
    if (!opPagina(e.target)) return;
    if (e.touches.length === 2) {
      veeg = null;
      vorigeTik = null;
      beginKnijp(e);
      if (knijp && e.cancelable) e.preventDefault();
      return;
    }
    if (e.touches.length !== 1) { veeg = null; return; }
    const t = e.touches[0];
    const sv = schuifvak();
    veeg = {
      x: t.clientX, y: t.clientY, tijd: Date.now(),
      scrollLeft: sv?.scrollLeft || 0,
      maxScroll: sv ? sv.scrollWidth - sv.clientWidth : 0,
    };
    // Verslepen of vergroten in plaats van scrollen.
    if (onder?.geselecteerd && !onder.ann.locked && e.cancelable) {
      veeg = null;
      e.preventDefault();
    }
  };

  const opTouchMove = (e) => {
    if (!knijp || e.touches.length !== 2) return;
    if (e.cancelable) e.preventDefault();
    if (getActiveDocument() !== knijp.doc) return;
    const m = tweeVingers(e.touches[0], e.touches[1]);
    const schaal = knijpSchaal(knijp.schaal, knijp.begin.afstand, m.afstand);
    if (knijp.doc.viewMode === 'continuous') {
      const sv = schuifvak();
      const r = sv.getBoundingClientRect();
      sv.scrollLeft -= m.x - knijp.laatste.x;
      sv.scrollTop -= m.y - knijp.laatste.y;
      const factor = schaal / knijp.doc.scale;
      if (Math.abs(factor - 1) > 0.01) continuousZoomBy(factor, m.y - r.top, m.x - r.left);
    } else {
      // Tijdens het gebaar alleen een CSS-vervorming om het punt tussen de
      // vingers; bij het loslaten tekent de pagina één keer scherp.
      const w = document.getElementById('canvas-wrapper');
      const r = knijp.rect || (knijp.rect = w.getBoundingClientRect());
      w.style.transformOrigin = `${knijp.begin.x - r.left}px ${knijp.begin.y - r.top}px`;
      w.style.transform = `translate(${m.x - knijp.begin.x}px, ${m.y - knijp.begin.y}px) scale(${schaal / knijp.schaal})`;
    }
    knijp.factor = schaal / knijp.schaal;
    knijp.laatste = m;
  };

  const eindKnijp = async () => {
    const k = knijp;
    knijp = null;
    const w = document.getElementById('canvas-wrapper');
    if (w) { w.style.transform = ''; w.style.transformOrigin = ''; }
    if (!k || k.doc.viewMode === 'continuous' || getActiveDocument() !== k.doc) return;
    if (Math.abs(k.factor - 1) > 0.01) {
      await zoomEnkelePaginaNaar(k.schaal * k.factor, { x: k.begin.x, y: k.begin.y });
    }
    const sv = schuifvak();
    if (!sv) return;
    sv.scrollLeft -= k.laatste.x - k.begin.x;
    sv.scrollTop -= k.laatste.y - k.begin.y;
  };

  const opTouchEnd = (e) => {
    if (knijp && e.touches.length < 2) eindKnijp();
    if (e.touches.length > 0) return;
    hervatGebaren();
    const start = veeg;
    veeg = null;
    if (!opPagina(e.target)) return;
    // Zonder dit volgen er nog nagebootste muisgebeurtenissen op dezelfde
    // plek: die raken dan het venster of de notitie die net openging.
    const gereedschap = gereedschapNeemtVeeg(state.currentTool);
    if ((gereedschap || onder) && e.cancelable) e.preventDefault();
    if (!start && !onder) return;

    const t = e.changedTouches[0];
    if (start) {
      const doc = getActiveDocument();
      const richting = window.getSelection?.()?.toString() ? 0 : bladerRichting({
        dx: t.clientX - start.x, dy: t.clientY - start.y, duur: Date.now() - start.tijd,
        tool: state.currentTool, viewMode: doc?.viewMode,
        rtl: document.documentElement.getAttribute('dir') === 'rtl',
        scrollLeft: start.scrollLeft, maxScroll: start.maxScroll,
      });
      const doel = (doc?.currentPage || 1) + richting;
      if (richting && doel >= 1 && doel <= (doc?.pdfDoc?.numPages || 0)) {
        vorigeTik = null;
        goToPage(doel);
        return;
      }
      if (Math.hypot(t.clientX - start.x, t.clientY - start.y) > 12) { vorigeTik = null; return; }
    }
    if (gereedschap) return;

    // Dubbeltik: een tekstvak, link of notitie bewerken, anders passend maken.
    const nu = Date.now();
    if (vorigeTik && nu - vorigeTik.tijd < 300
        && Math.abs(t.clientX - vorigeTik.x) < 40 && Math.abs(t.clientY - vorigeTik.y) < 40) {
      vorigeTik = null;
      if (e.cancelable) e.preventDefault();
      if (onder) {
        handleDblClick({ clientX: t.clientX, clientY: t.clientY, target: e.target });
        return;
      }
      breedPassend = !breedPassend;
      if (breedPassend) fitWidth();
      else fitPage();
      return;
    }
    vorigeTik = { tijd: nu, x: t.clientX, y: t.clientY };
  };

  const opTouchCancel = () => {
    if (knijp) eindKnijp();
    veeg = null;
    hervatGebaren();
  };

  const actief = { passive: false };
  vak.addEventListener('pointerdown', opPointerDown, true);
  vak.addEventListener('touchstart', opTouchStart, actief);
  vak.addEventListener('touchmove', opTouchMove, actief);
  vak.addEventListener('touchend', opTouchEnd, actief);
  vak.addEventListener('touchcancel', opTouchCancel);
  return () => {
    vak.removeEventListener('pointerdown', opPointerDown, true);
    vak.removeEventListener('touchstart', opTouchStart, actief);
    vak.removeEventListener('touchmove', opTouchMove, actief);
    vak.removeEventListener('touchend', opTouchEnd, actief);
    vak.removeEventListener('touchcancel', opTouchCancel);
  };
}
