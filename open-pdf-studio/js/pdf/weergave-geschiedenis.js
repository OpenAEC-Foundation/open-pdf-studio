// Previous and next view (#1326): jump back to where you were, for instance
// from a detail back to the plan, and forward again.
//
// Every document keeps its own list of views. A view is noted once it has
// settled (a short pause after zooming, scrolling, panning or turning a page)
// and only when it differs clearly from the last one: another page, another
// zoom, or a move of more than a third of the screen. Small corrections do not
// fill the list. Going back and forward moves through the list; noting a new
// view after going back drops the views ahead, as in a web browser.
//
// The core is pure; the wiring to the viewer is at the bottom.

import { createSignal, createRoot, createEffect } from 'solid-js';

/** At most this many views per document. */
export const MAX_WEERGAVEN = 50;

/** A new, empty list. */
export function maakGeschiedenis() {
  return { weergaven: [], index: -1 };
}

/**
 * Does `b` differ clearly from `a`?
 * A view: { pagina, zoom, x, y, schermB, schermH } with x/y the position in
 * screen pixels (scroll position or pan offset) and the screen size.
 */
export function wijktAf(a, b) {
  if (!a || !b) return true;
  if (a.pagina !== b.pagina) return true;
  if (!(a.zoom > 0 && b.zoom > 0)) return true;
  if (Math.abs(Math.log(b.zoom / a.zoom)) > Math.log(1.05)) return true;
  const drempelX = (b.schermB || 800) / 3;
  const drempelY = (b.schermH || 600) / 3;
  return Math.abs(b.x - a.x) > drempelX || Math.abs(b.y - a.y) > drempelY;
}

/** Note a settled view. Returns true when it was added. */
export function neemOp(g, weergave) {
  const huidig = g.weergaven[g.index];
  if (huidig && !wijktAf(huidig, weergave)) {
    // The same view, settled a little further: keep the latest position.
    g.weergaven[g.index] = weergave;
    return false;
  }
  g.weergaven = g.weergaven.slice(0, g.index + 1);
  g.weergaven.push(weergave);
  if (g.weergaven.length > MAX_WEERGAVEN) g.weergaven.shift();
  g.index = g.weergaven.length - 1;
  return true;
}

export const kanTerug = (g) => !!g && g.index > 0;
export const kanVooruit = (g) => !!g && g.index >= 0 && g.index < g.weergaven.length - 1;

/** One step back; the view to show, or null. */
export function terug(g) {
  if (!kanTerug(g)) return null;
  g.index -= 1;
  return g.weergaven[g.index];
}

/** One step forward; the view to show, or null. */
export function vooruit(g) {
  if (!kanVooruit(g)) return null;
  g.index += 1;
  return g.weergaven[g.index];
}

// ── Wiring to the viewer ─────────────────────────────────────────────────


const RUST_MS = 700;
const [_stand, _zetStand] = createSignal({ terug: false, vooruit: false });
/** Reactive: can the active document go back or forward? */
export const weergaveKnoppen = _stand;

let _timer = null;
let _herstellen = false;
let _afhankelijkheden = null;

// De lijsten staan hier, per document, en niet op het document zelf: dat is
// een reactief object in de app-state, waarop een wijziging buiten de setter
// om stil verloren kan gaan.
const _lijsten = new Map();

function _geschiedenisVan(doc) {
  if (!doc) return null;
  const sleutel = doc.id || doc.filePath;
  if (!sleutel) return null;
  if (!_lijsten.has(sleutel)) _lijsten.set(sleutel, maakGeschiedenis());
  return _lijsten.get(sleutel);
}

/** De lijst van een document, voor tests en diagnose. */
export function weergaveLijstVan(doc) {
  return _geschiedenisVan(doc);
}

function _werkKnoppenBij() {
  const g = _afhankelijkheden ? _geschiedenisVan(_afhankelijkheden.actiefDocument()) : null;
  _zetStand({ terug: kanTerug(g), vooruit: kanVooruit(g) });
}

/** The view now on screen, or null when there is nothing to note. */
function _huidigeWeergave() {
  const d = _afhankelijkheden;
  const doc = d?.actiefDocument();
  if (!doc?.pdfDoc) return null;
  const container = d.container();
  const vp = d.viewport();
  if (doc.viewMode !== 'continuous' && vp?.active && vp.filePath === doc.filePath) {
    return { modus: 'enkel', pagina: vp.pageNum, zoom: vp.zoom, x: -vp.offsetX, y: -vp.offsetY,
      offsetX: vp.offsetX, offsetY: vp.offsetY, schermB: container?.clientWidth, schermH: container?.clientHeight };
  }
  if (!container) return null;
  return { modus: 'doorlopend', pagina: doc.currentPage, zoom: doc.scale, x: container.scrollLeft, y: container.scrollTop,
    schermB: container.clientWidth, schermH: container.clientHeight };
}

function _noteerNaRust() {
  if (_timer) clearTimeout(_timer);
  _timer = setTimeout(() => {
    _timer = null;
    if (_herstellen) return;
    const doc = _afhankelijkheden?.actiefDocument();
    const w = _huidigeWeergave();
    if (doc && w) neemOp(_geschiedenisVan(doc), w);
    _werkKnoppenBij();
  }, RUST_MS);
}

async function _toon(w) {
  const d = _afhankelijkheden;
  const doc = d?.actiefDocument();
  // De knoppen volgen de stap meteen, niet pas na het herstellen.
  _werkKnoppenBij();
  if (!w || !doc) return;
  _herstellen = true;
  try {
    if (w.modus === 'enkel') {
      if (doc.currentPage !== w.pagina) await d.naarPagina(w.pagina);
      d.zetViewport({ zoom: w.zoom, offsetX: w.offsetX, offsetY: w.offsetY });
    } else {
      // Enkele pagina zonder viewport: eerst de pagina; doorlopend zit de
      // pagina al in de scrollpositie.
      if (doc.viewMode !== 'continuous' && doc.currentPage !== w.pagina) await d.naarPagina(w.pagina);
      if (Math.abs((doc.scale || 0) - w.zoom) > 1e-6) await d.zetZoom(w.zoom);
      const c = d.container();
      if (c) { c.scrollLeft = w.x; c.scrollTop = w.y; }
    }
  } finally {
    // The changes this causes are not a new view.
    setTimeout(() => { _herstellen = false; _werkKnoppenBij(); }, RUST_MS + 100);
  }
}

/** Previous view of the active document (button, Alt+Left). */
export function vorigeWeergave() {
  const g = _geschiedenisVan(_afhankelijkheden?.actiefDocument());
  if (_timer) { clearTimeout(_timer); _timer = null; }
  // A view that has not settled yet counts first, so back returns to where you were before it.
  const nu = _huidigeWeergave();
  if (g && nu && !_herstellen) neemOp(g, nu);
  return _toon(terug(g));
}

/** Next view of the active document (button, Alt+Right). */
export function volgendeWeergave() {
  return _toon(vooruit(_geschiedenisVan(_afhankelijkheden?.actiefDocument())));
}

/**
 * Start following the views. `d` supplies the viewer: actiefDocument(),
 * container(), viewport(), volgViewport(fn), naarPagina(n), zetViewport(stand),
 * zetZoom(scale).
 */
export function volgWeergaven(d) {
  if (_afhankelijkheden) return;
  _afhankelijkheden = d;
  d.volgViewport(_noteerNaRust);
  const c = d.container();
  // Doorlopend: scrollen; een tabwissel tekent de viewport opnieuw (volgViewport).
  c?.addEventListener('scroll', _noteerNaRust, { passive: true });
  // Pagina, zoom en weergave van het actieve document zijn reactief (de
  // app-state): ook een wissel die de viewport niet tekent telt mee.
  if (typeof d.reactief === 'function') {
    createRoot(() => createEffect(() => { d.reactief(); _noteerNaRust(); }));
  }
}
