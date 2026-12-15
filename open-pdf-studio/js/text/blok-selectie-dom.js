// ── Blokselectie en "Kopieer als tabel" (#1448): de DOM-kant ──
//
// Met het selectiegereedschap en Ctrl+Alt (Cmd+Alt op macOS) ingedrukt trekt
// een sleep een rechthoek; bij het loslaten is de tekst waarvan het midden
// erin ligt geselecteerd. Dezelfde sleep zonder toets kan met de schakelaar
// state.blokSelectieAan. Een gewone sleep blijft de tekstselectie van de
// browser; die volgt de volgorde van de tekstlaag, niet de kolommen.
//
// De selectie staat als DOM-ranges in een CSS-highlight (::highlight(opds-blok),
// styles/text-layer.css): ze schuift mee met scrollen en zoomen en blijft
// bruikbaar bij elke weergaverotatie, want alles gaat via schermrechthoeken
// van de spans zelf (dus wat de gebruiker ziet). Ctrl+C zet de tekst per regel
// op het klembord; "Kopieer als tabel" in het rechtsklikmenu zet tab-gescheiden
// tekst én een HTML-tabel in één schrijfactie op het klembord.
//
// De rekenregels staan in blok-selectie.js.

import { state, getActiveDocument } from '../core/state.js';
import { paginaOorsprong, clientNaarPagina } from '../pdf/weergave-ruimte.js';
import { findAnnotationAt } from '../annotations/geometry.js';
import { klikDoelSoort } from '../tools/select-doorval.js';
import {
  normaliseerRechthoek, rechthoekenRaken, rechthoekBinnen, tekenReeksenBinnen,
  blokTekst, tabelRijen, tabelNaarTsv, tabelNaarHtml,
} from './blok-selectie.js';

const HIGHLIGHT = 'opds-blok';
const MIN_SLEEP = 4; // schermpixels; korter is een klik

/** @type {null | {ranges: Range[], rect: {left:number,top:number,right:number,bottom:number}, pagina: number}} */
let _blok = null;
let _sleep = null; // { x, y, kader, pagina }
let _eigenSchrijf = false;

const wit = (c) => /\s/.test(c);

/** Het eerste tekstknooppunt van een span. */
function tekstKnoop(span) {
  return [...span.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.length) || null;
}

/** Midden van letter i op het scherm, of null als die niet te meten is. */
function letterMidden(tn, i) {
  const r = document.createRange();
  r.setStart(tn, i);
  r.setEnd(tn, i + 1);
  const b = r.getBoundingClientRect();
  if (!b.width && !b.height) return null;
  return { x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 };
}

/** De spans met echte tekst, zonder kind-spans. */
function tekstSpans(laag) {
  return [...laag.querySelectorAll('span')].filter((s) => !s.querySelector('span') && s.textContent.trim());
}

function paginaVan(laag) {
  return parseInt(laag?.dataset?.page, 10) || getActiveDocument()?.currentPage || 1;
}

/** Schermpixels per paginapunt op deze pagina, zoals de gebruiker hem ziet. */
function zoomVoor(pagina) {
  try {
    const o = paginaOorsprong(pagina);
    if (o && o.schaal > 0) return o.schaal;
  } catch { /* terugval */ }
  return Number(getActiveDocument()?.scale) || 1;
}

/** Het vak van een range als gewone rechthoek. */
function vakVan(range) {
  const r = range.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}

// ── De tekst binnen een rechthoek ───────────────────────────────────────────

/** Ranges van alle tekst waarvan het midden in `rect` ligt, over de tekstlagen die hij raakt. */
export function bereikenInRechthoek(rect) {
  const ranges = [];
  for (const laag of document.querySelectorAll('.textLayer')) {
    const lr = laag.getBoundingClientRect();
    if (!rechthoekenRaken(rect, { left: lr.left, top: lr.top, right: lr.right, bottom: lr.bottom })) continue;
    for (const span of tekstSpans(laag)) {
      const sr = span.getBoundingClientRect();
      const vak = { left: sr.left, top: sr.top, right: sr.right, bottom: sr.bottom };
      if (!rechthoekenRaken(rect, vak)) continue;
      const tn = tekstKnoop(span);
      if (!tn) continue;
      const tekst = tn.data;
      const heel = rechthoekBinnen(vak, rect);
      const middens = heel ? null : Array.from({ length: tekst.length }, (_, i) => (wit(tekst[i]) ? null : letterMidden(tn, i)));
      const reeksen = heel
        ? tekenReeksenBinnen(tekst, Array.from({ length: tekst.length }, () => ({ x: rect.left, y: rect.top })), rect)
        : tekenReeksenBinnen(tekst, middens, rect);
      for (const [a, b] of reeksen) {
        const r = document.createRange();
        r.setStart(tn, a);
        r.setEnd(tn, b);
        ranges.push(r);
      }
    }
  }
  return ranges;
}

/** De fragmenten (tekst + schermvak) van ranges, vers gemeten. */
function fragmentenUitRanges(ranges) {
  return ranges.filter((r) => r.startContainer.isConnected && !r.collapsed).map((r) => ({ text: r.toString(), ...vakVan(r) }));
}

/** Fragmenten van de huidige gewone selectie van de browser (alleen tekstlaag-spans). */
function fragmentenUitSelectie() {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return [];
  const bereik = sel.getRangeAt(0);
  const ranges = [];
  for (const laag of document.querySelectorAll('.textLayer')) {
    if (!bereik.intersectsNode(laag)) continue;
    for (const span of tekstSpans(laag)) {
      if (!bereik.intersectsNode(span)) continue;
      const tn = tekstKnoop(span);
      if (!tn) continue;
      const a = bereik.startContainer === tn ? bereik.startOffset : 0;
      const b = bereik.endContainer === tn ? bereik.endOffset : tn.length;
      if (b <= a) continue;
      const r = document.createRange();
      r.setStart(tn, a);
      r.setEnd(tn, b);
      ranges.push(r);
    }
  }
  return fragmentenUitRanges(ranges);
}

// ── Staat en weergave ───────────────────────────────────────────────────────

export function heeftBlokSelectie() {
  return !!_blok;
}

/** Ligt het schermpunt op of vlak bij de blokselectie? (voor het rechtsklikmenu) */
export function blokRaaktPunt(x, y) {
  if (!_blok) return false;
  const r = _blok.rect;
  return x >= r.left - 2 && x <= r.right + 2 && y >= r.top - 2 && y <= r.bottom + 2;
}

function toonHighlight(ranges) {
  try {
    if (typeof CSS === 'undefined' || !CSS.highlights || typeof Highlight !== 'function') return;
    if (ranges && ranges.length) CSS.highlights.set(HIGHLIGHT, new Highlight(...ranges));
    else CSS.highlights.delete(HIGHLIGHT);
  } catch { /* oudere WebView: de selectie werkt, zonder kleur */ }
}

/** Heft de blokselectie op. */
export function wisBlokSelectie() {
  if (!_blok) return;
  _blok = null;
  toonHighlight(null);
  state.textSelection.hasSelection = false;
  state.textSelection.selectedText = '';
  state.textSelection.pageNum = null;
  state.textSelection.blok = false;
}

/** De ranges zijn weg (tekstlaag opnieuw opgebouwd)? Dan is de selectie niet meer te tonen of te kopiëren. */
function blokGeldig() {
  if (!_blok) return false;
  if (!_blok.ranges.some((r) => r.startContainer.isConnected && !r.collapsed)) { wisBlokSelectie(); return false; }
  return true;
}

function zetBlokSelectie(ranges, rect, pagina) {
  const sel = window.getSelection();
  if (sel) sel.removeAllRanges();
  _blok = { ranges, rect, pagina };
  toonHighlight(ranges);
  const tekst = blokTekst(fragmentenUitRanges(ranges), zoomVoor(pagina));
  state.textSelection.hasSelection = true;
  state.textSelection.selectedText = tekst;
  state.textSelection.pageNum = pagina;
  state.textSelection.blok = true;
}

/** De tekst van de huidige blokselectie, per regel. */
export function blokSelectieTekst() {
  if (!blokGeldig()) return '';
  return blokTekst(fragmentenUitRanges(_blok.ranges), zoomVoor(_blok.pagina));
}

// ── Kopieer als tabel ───────────────────────────────────────────────────────

/**
 * De tabel van de huidige selectie (blok of gewoon): rijen, tab-gescheiden
 * tekst en HTML. Null zonder selectie of tekst.
 */
export function tabelVanSelectie() {
  let fragmenten, pagina;
  if (blokGeldig()) {
    fragmenten = fragmentenUitRanges(_blok.ranges);
    pagina = _blok.pagina;
  } else {
    fragmenten = fragmentenUitSelectie();
    const sel = window.getSelection();
    const laag = sel?.anchorNode && (sel.anchorNode.nodeType === Node.TEXT_NODE ? sel.anchorNode.parentElement : sel.anchorNode)?.closest?.('.textLayer');
    pagina = paginaVan(laag);
  }
  if (!fragmenten.length) return null;
  const rijen = tabelRijen(fragmenten, zoomVoor(pagina));
  if (!rijen.length) return null;
  return { rijen, tekst: tabelNaarTsv(rijen), html: tabelNaarHtml(rijen) };
}

/**
 * Zet tekst én HTML in één keer op het klembord. Terugval: een copy-event dat
 * beide zet; daarna alleen de tekst. Geeft de route terug of null.
 * @param {string} tekst
 * @param {string} html
 * @param {{clipboard?: any, Item?: any}} [omgeving]
 */
export async function schrijfTekstEnHtml(tekst, html, omgeving = {}) {
  const clipboard = omgeving.clipboard ?? (typeof navigator !== 'undefined' ? navigator.clipboard : undefined);
  const Item = omgeving.Item ?? (typeof ClipboardItem === 'function' ? ClipboardItem : undefined);
  if (clipboard?.write && Item) {
    try {
      await clipboard.write([new Item({
        'text/plain': new Blob([tekst], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      })]);
      return 'html';
    } catch { /* geweigerd door de WebView: volgende route */ }
  }
  if (typeof document !== 'undefined' && document.execCommand) {
    _eigenSchrijf = true;
    const handler = (e) => {
      e.clipboardData.setData('text/plain', tekst);
      e.clipboardData.setData('text/html', html);
      e.preventDefault();
    };
    document.addEventListener('copy', handler, true);
    try {
      if (document.execCommand('copy')) return 'event';
    } catch { /* volgende route */ } finally {
      document.removeEventListener('copy', handler, true);
      _eigenSchrijf = false;
    }
  }
  try {
    await clipboard?.writeText?.(tekst);
    if (clipboard?.writeText) return 'tekst';
  } catch { /* niets meer te proberen */ }
  return null;
}

/** "Kopieer als tabel": tab-gescheiden tekst en een HTML-tabel op het klembord. */
export async function kopieerAlsTabel(omgeving) {
  const tabel = tabelVanSelectie();
  if (!tabel) return null;
  const route = await schrijfTekstEnHtml(tabel.tekst, tabel.html, omgeving);
  return route ? { ...tabel, route } : null;
}

// ── De sleep ────────────────────────────────────────────────────────────────

function sleepKader() {
  const d = document.createElement('div');
  d.className = 'blok-selectie-kader';
  Object.assign(d.style, {
    position: 'fixed', pointerEvents: 'none', zIndex: '2147483000', boxSizing: 'border-box',
    border: '1px solid #0078d4', background: 'rgba(0, 120, 212, 0.12)', left: '0', top: '0', width: '0', height: '0',
  });
  document.body.append(d);
  return d;
}

function zetKader(kader, r) {
  kader.style.left = `${r.left}px`;
  kader.style.top = `${r.top}px`;
  kader.style.width = `${r.right - r.left}px`;
  kader.style.height = `${r.bottom - r.top}px`;
}

function stopSleep() {
  if (!_sleep) return;
  _sleep.kader.remove();
  _sleep = null;
}

/** De tekstlaag waarin het schermpunt ligt (de pagina onder de aanwijzer). */
function laagOpPunt(x, y) {
  for (const laag of document.querySelectorAll('.textLayer')) {
    const r = laag.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return laag;
  }
  return null;
}

function metToets(e) {
  return (e.ctrlKey || e.metaKey) && e.altKey && !e.shiftKey;
}

/** Moet deze pointerdown een blokselectie starten? */
export function startBlokSleep(e) {
  if (e.button !== 0 || state.currentTool !== 'select') return false;
  if (e.pointerType === 'touch') return false;
  const toets = metToets(e);
  if (!toets && !state.blokSelectieAan) return false;
  // Alleen op de pagina en niet op de schil van de app.
  if (klikDoelSoort(e.target) === 'anders') return false;
  const laag = laagOpPunt(e.clientX, e.clientY);
  if (!laag) return false;
  const pagina = paginaVan(laag);
  // Zonder toets blijft een sleep op een annotatie een sleep van die annotatie.
  if (!toets) {
    try {
      const p = clientNaarPagina(pagina, e.clientX, e.clientY);
      if (p && findAnnotationAt(p.x, p.y, pagina)) return false;
    } catch { /* geen annotatie te bepalen: blok */ }
  }
  return true;
}

function bijPointerDown(e) {
  if (!startBlokSleep(e)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  wisBlokSelectie();
  const sel = window.getSelection();
  if (sel) sel.removeAllRanges();
  _sleep = { x: e.clientX, y: e.clientY, kader: sleepKader(), pagina: paginaVan(laagOpPunt(e.clientX, e.clientY)) };
  // Een geselecteerde annotatie hoort bij een ander gebaar; Ctrl+C kopieert nu de tekst.
  import('../core/stores/selection-helpers.js').then((m) => m.clearSelection()).catch(() => {});
}

function bijMouseDown(e) {
  // De mousedown die op onze pointerdown volgt: geen tekstselectie van de browser.
  if (_sleep) { e.preventDefault(); e.stopImmediatePropagation(); }
}

function bijPointerMove(e) {
  if (!_sleep) return;
  e.preventDefault();
  zetKader(_sleep.kader, normaliseerRechthoek(_sleep.x, _sleep.y, e.clientX, e.clientY));
}

function bijPointerUp(e) {
  if (!_sleep) return;
  const rect = normaliseerRechthoek(_sleep.x, _sleep.y, e.clientX, e.clientY);
  const pagina = _sleep.pagina;
  const sleep = Math.hypot(rect.right - rect.left, rect.bottom - rect.top);
  stopSleep();
  e.preventDefault();
  e.stopImmediatePropagation();
  if (sleep < MIN_SLEEP) return;
  const ranges = bereikenInRechthoek(rect);
  // Een pagina zonder tekst (een scan): niets te selecteren, zoals bij de gewone selectie.
  if (!ranges.length) return;
  zetBlokSelectie(ranges, rect, pagina);
}

function bijAnnuleer() {
  stopSleep();
}

function bijToets(e) {
  if (e.key === 'Escape') {
    if (_sleep) stopSleep();
    wisBlokSelectie();
  }
}

/** Ctrl+C met een blokselectie: de tekst, per regel. */
function bijKopieer(e) {
  if (_eigenSchrijf || !_blok) return;
  const el = document.activeElement;
  if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
  const tekst = blokSelectieTekst();
  if (!tekst) return;
  e.clipboardData.setData('text/plain', tekst);
  e.preventDefault();
}

/** Een gewone klik (links) buiten het menu heft de blokselectie op. */
function bijMuisOmlaag(e) {
  if (e.button !== 0 || _sleep || !_blok) return;
  if (e.target instanceof Element && e.target.closest('.context-menu')) return;
  wisBlokSelectie();
}

/** Een nieuwe gewone selectie van de browser neemt de plaats van het blok. */
function bijSelectieWijziging() {
  if (!_blok) return;
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed && sel.toString().trim()) wisBlokSelectie();
}

/** Rechtsklik op een blokselectie: het tekstmenu (alleen kopiëren), niet het paginamenu. */
function bijContextMenu(e) {
  if (!_blok || !blokGeldig() || !blokRaaktPunt(e.clientX, e.clientY)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  import('../ui/chrome/context-menus.js').then((m) => m.showTextSelectionContextMenu(e));
}

let _geinstalleerd = false;

export function initBlokSelectie() {
  if (_geinstalleerd || typeof window === 'undefined') return;
  _geinstalleerd = true;
  window.addEventListener('pointerdown', bijPointerDown, { capture: true });
  window.addEventListener('mousedown', bijMouseDown, { capture: true });
  window.addEventListener('mousedown', bijMuisOmlaag, { capture: true });
  window.addEventListener('pointermove', bijPointerMove, { capture: true });
  window.addEventListener('pointerup', bijPointerUp, { capture: true });
  window.addEventListener('pointercancel', bijAnnuleer, { capture: true });
  window.addEventListener('keydown', bijToets, { capture: true });
  window.addEventListener('contextmenu', bijContextMenu, { capture: true });
  document.addEventListener('copy', bijKopieer, true);
  document.addEventListener('selectionchange', bijSelectieWijziging);
  document.addEventListener('selectstart', (e) => { if (_sleep) e.preventDefault(); }, true);
}

