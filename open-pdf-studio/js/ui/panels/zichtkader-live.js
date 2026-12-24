// Draws the view frame (zichtkader.js) on the page thumbnails and keeps it
// in step with the main window. Nothing runs while the view stands still:
// scrolling, panning, zooming, a key or a click starts a burst of animation
// frames that follows the view every frame (so at the refresh rate of the
// screen, 120 frames a second on a 120 Hz screen) and stops once the view
// has been still for a moment. The frames are plain DOM nodes in each
// thumbnail (.thumbnail-zichtkader); their position is written directly,
// without a Solid update, so a frame costs a few rectangle reads.

import { getActiveDocument } from '../../core/state.js';
import { clientRectNaarPagina, paginaNaarClient, paginaMaat } from '../../pdf/weergave-ruimte.js';
import {
  snijRect, kaderFracties, paginasInBeeld, kadersVerschillen, isDeelInBeeld, middenNaSlepen, middenBijKlik,
} from './zichtkader.js';
import { viewport, markAnchored } from '../../pdf/pdf-viewport.js';
import { stopAlleWielScrollers } from '../../pdf/wiel-scroll.js';

/** Frames without a change before the burst stops (about half a second at 60 Hz). */
const STIL_FRAMES = 30;

function viewportActief(doc) {
  const vp = window.__pdfViewport;
  return !!(vp && vp.active && doc?.filePath);
}

/** The window the page is seen through, on the screen. */
function vensterVan(doc) {
  const el = viewportActief(doc) && doc.viewMode !== 'continuous'
    ? document.getElementById('annotation-canvas')
    : document.getElementById('pdf-container');
  if (!el || !el.isConnected) return null;
  const r = el.getBoundingClientRect();
  const width = el.clientWidth || r.width;
  const height = el.clientHeight || r.height;
  if (!(width > 0) || !(height > 0)) return null;
  return { left: r.left + (el.clientLeft || 0), top: r.top + (el.clientTop || 0), width, height };
}

function vakVanPagina(page) {
  const cc = document.querySelector(`#continuous-container .page-wrapper[data-page="${page}"] .canvas-container-cont`);
  if (!cc) return null;
  const r = cc.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
}

/** The frames for what is in view now: page → fractions of that page. */
export function berekenKaders(doc = getActiveDocument()) {
  const uit = new Map();
  if (!doc?.pdfDoc) return uit;
  const venster = vensterVan(doc);
  if (!venster) return uit;
  const huidig = Number(doc.currentPage) || 1;
  let paginas;
  let vakken = null;
  if (doc.viewMode === 'continuous') {
    vakken = new Map();
    const vak = (p) => {
      if (!vakken.has(p)) vakken.set(p, vakVanPagina(p));
      return vakken.get(p);
    };
    paginas = paginasInBeeld(Number(doc.pdfDoc.numPages) || 0, huidig, vak, venster);
  } else {
    paginas = [huidig];
  }
  for (const p of paginas) {
    const zichtbaar = vakken ? snijRect(vakken.get(p), venster) : venster;
    if (!zichtbaar) continue;
    const k = kaderFracties(clientRectNaarPagina(p, zichtbaar, doc), paginaMaat(p, doc));
    if (k) uit.set(p, k);
  }
  return uit;
}

function kaderEl(page) {
  return document.querySelector(`#thumbnails-container .thumbnail-item[data-page="${page}"] .thumbnail-zichtkader`);
}

/**
 * Start following the view; returns the function that stops it. Meant for
 * the thumbnails panel: started when it mounts, stopped when it unmounts.
 */
export function startZichtkader() {
  let getoond = new Map();
  let frame = 0;
  let stil = 0;

  const teken = (kaders) => {
    for (const p of getoond.keys()) {
      if (!kaders.has(p)) {
        const el = kaderEl(p);
        if (el) el.style.display = 'none';
      }
    }
    for (const [p, k] of kaders) {
      const el = kaderEl(p);
      if (!el) continue;
      el.style.left = `${k.x * 100}%`;
      el.style.top = `${k.y * 100}%`;
      el.style.width = `${k.w * 100}%`;
      el.style.height = `${k.h * 100}%`;
      el.style.display = 'block';
      el.classList.toggle('versleepbaar', isDeelInBeeld(k));
    }
    getoond = kaders;
  };

  const stap = () => {
    frame = 0;
    let kaders;
    try {
      kaders = berekenKaders();
    } catch {
      kaders = new Map();
    }
    if (kadersVerschillen(kaders, getoond)) {
      teken(kaders);
      stil = 0;
    } else {
      stil++;
    }
    if (stil < STIL_FRAMES) frame = requestAnimationFrame(stap);
  };

  const wek = () => {
    stil = 0;
    if (!frame) frame = requestAnimationFrame(stap);
  };
  // A thumbnail that is laid out again (rendered, scrolled into the list)
  // gets a fresh frame node: draw everything again on the next frame.
  const herteken = () => { getoond = new Map(); wek(); };

  // Moving the mouse only matters while a button is down (panning by dragging).
  const bijBeweging = (e) => { if (e.buttons) wek(); };
  const opties = { capture: true, passive: true };
  const gebeurtenissen = ['scroll', 'wheel', 'pointerdown', 'pointerup', 'keydown', 'keyup', 'click', 'resize'];
  for (const g of gebeurtenissen) window.addEventListener(g, wek, opties);
  window.addEventListener('pointermove', bijBeweging, opties);
  const lijst = document.getElementById('thumbnails-container');
  const waarnemer = lijst && typeof MutationObserver !== 'undefined' ? new MutationObserver(herteken) : null;
  waarnemer?.observe(lijst, { childList: true, subtree: true });
  wek();

  return () => {
    for (const g of gebeurtenissen) window.removeEventListener(g, wek, opties);
    window.removeEventListener('pointermove', bijBeweging, opties);
    waarnemer?.disconnect();
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    teken(new Map());
  };
}

// ── Moving the view from a thumbnail (#1591) ─────────────────────────────

/** Bring a point of page `page` (page space) to the middle of the window; the zoom stays. */
function zetMidden(page, punt, doc) {
  const venster = vensterVan(doc);
  const nu = venster && paginaNaarClient(page, punt.x, punt.y, doc);
  if (!nu) return;
  const dx = nu.x - (venster.left + venster.width / 2);
  const dy = nu.y - (venster.top + venster.height / 2);
  stopAlleWielScrollers();
  if (viewportActief(doc) && doc.viewMode !== 'continuous') {
    viewport.offsetX -= dx;
    viewport.offsetY -= dy;
    markAnchored();
    viewport.dirty = true;
    return;
  }
  document.getElementById('pdf-container')?.scrollBy({ left: dx, top: dy, behavior: 'instant' });
}

/** The view of page `page` in page space, not cut to the page. */
function zichtOp(page, doc) {
  const venster = vensterVan(doc);
  const rect = venster && clientRectNaarPagina(page, venster, doc);
  const maat = paginaMaat(page, doc);
  return rect && maat ? { rect, maat } : null;
}

/**
 * A click in the thumbnail of the current page: that point in the middle of
 * the view. False when the whole page is in view (there is nothing to move)
 * or the click is not on the page image; the click then does what it did.
 */
export function middenBijMiniatuurKlik(e, page) {
  const doc = getActiveDocument();
  const beeld = e.target.closest?.('.thumbnail-beeld');
  if (!beeld || !doc?.pdfDoc || !isDeelInBeeld(berekenKaders(doc).get(page))) return false;
  // On the frame itself: the view is there already.
  if (e.target.closest('.thumbnail-zichtkader')) return true;
  const zicht = zichtOp(page, doc);
  const r = beeld.getBoundingClientRect();
  if (!zicht || !(r.width > 0) || !(r.height > 0)) return false;
  zetMidden(page, middenBijKlik(zicht.rect, zicht.maat, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height), doc);
  return true;
}

/** Drag the frame in a thumbnail of `lijst` to move the view; returns the function that stops it. */
export function startKaderSlepen(lijst) {
  let sleep = null;
  let slikKlik = false;
  const beweeg = (e) => {
    if (!sleep || e.pointerId !== sleep.id) return;
    if (!(e.buttons & 1) || getActiveDocument() !== sleep.doc) { klaar(e); return; }
    if (!sleep.actief && Math.hypot(e.clientX - sleep.x, e.clientY - sleep.y) < 3) return;
    sleep.actief = true;
    e.preventDefault();
    zetMidden(sleep.page, middenNaSlepen(sleep.zicht.rect, sleep.zicht.maat,
      (e.clientX - sleep.x) / sleep.breedte, (e.clientY - sleep.y) / sleep.hoogte), sleep.doc);
  };
  const klaar = (e) => {
    if (!sleep || e.pointerId !== sleep.id) return;
    slikKlik = sleep.actief;
    sleep = null;
  };
  const neer = (e) => {
    slikKlik = false;
    const kader = e.target.closest?.('.thumbnail-zichtkader');
    if (!kader || e.button !== 0 || e.isPrimary === false) return;
    const page = Number(kader.closest('.thumbnail-item')?.dataset.page);
    const doc = getActiveDocument();
    const r = kader.parentElement.getBoundingClientRect();
    const zicht = doc?.pdfDoc && page ? zichtOp(page, doc) : null;
    if (!zicht || !(r.width > 0) || !(r.height > 0)) return;
    sleep = { id: e.pointerId, x: e.clientX, y: e.clientY, breedte: r.width, hoogte: r.height, page, doc, zicht, actief: false };
    try { kader.setPointerCapture(e.pointerId); } catch { /* pointer already released */ }
  };
  // The click after a drag is not a click on the thumbnail.
  const klik = (e) => {
    if (!slikKlik) return;
    slikKlik = false;
    e.preventDefault();
    e.stopPropagation();
  };
  const paren = [['pointerdown', neer], ['pointermove', beweeg], ['pointerup', klaar], ['pointercancel', klaar]];
  for (const [soort, fn] of paren) lijst.addEventListener(soort, fn);
  lijst.addEventListener('click', klik, true);
  return () => {
    for (const [soort, fn] of paren) lijst.removeEventListener(soort, fn);
    lijst.removeEventListener('click', klik, true);
  };
}
