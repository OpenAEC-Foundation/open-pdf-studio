// Maat van de overlay-canvassen (#annotation-canvas en #text-highlight-canvas)
// in de enkelpagina-weergave.
//
// redrawAnnotations() tekent in één van twee ruimtes, en de overlay moet exact
// de maat van díe ruimte hebben:
//
//  - viewport: de RAF-lus van pdf-viewport.js bezit #pdf-canvas op
//    containermaat en tekent de pagina met (zoom, offsetX, offsetY).
//    Annotaties gaan met dezelfde transform over het HELE venster.
//    Overlay = viewport in CSS-pixels, zonder inline CSS-maat.
//  - pagina: PDF.js tekent de pagina rechtstreeks op #pdf-canvas (leeg
//    document, webversie). Overlay = paginamaat × dpr, CSS = paginamaat.
//
// Waarom dit een eigen beslisregel is: renderPage() zette de overlay aan het
// eind altijd op de PAGINAmaat, ook als de viewport de pagina tekende. Alleen
// de eerstvolgende _render()-frame zette hem terug op de viewportmaat. Kwam
// die frame niet — bv. p2 → p3 met gelijke paginamaat, waar zoom en offsets
// al kloppen (fitToViewport() doet niets) en de bitmap al vóór het einde van
// renderPage() binnen was — dan bleef de overlay op paginamaat staan en werden
// annotaties verkleind en verschoven getekend. Gemeten op
// NKE2D2_opm_aw.pdf p3 (5156×2384 pt, venster 855×697, dpr 1,5): overlay
// 1283×593 backing met CSS 855×395 onder een #pdf-canvas van 1283×1046.
//
// In de paginamodus is de backing store begrensd (#1247): paginamaat × dpr
// liep bij ver inzoomen op tot honderden megapixels per canvas. WebKit gaf de
// pagina daarna geen canvasgeheugen meer (witte pagina's). Boven de grens
// tekent de overlay op een lagere resolutie; `backingScale` (backing-px per
// CSS-px) staat dan op het canvas, en redrawAnnotations() en
// applyToolTransform() tekenen op die schaal in plaats van op de dpr.
//
// De regel volgt exact de keuze die redrawAnnotations() maakt
// (`vp.active && doc.filePath` → viewport-transform), zodat het pixelraster
// van de overlay altijd bij de gebruikte transform hoort.

/**
 * Tekent redrawAnnotations() in de viewport-ruimte?
 *
 * @param {object} o
 * @param {boolean} o.viewportActief    Is de pdf-viewport-singleton actief?
 * @param {boolean} o.heeftBestandspad  Heeft het actieve document een pad?
 * @returns {boolean}
 */
export function overlayVolgtViewport({ viewportActief, heeftBestandspad }) {
  return !!viewportActief && !!heeftBestandspad;
}

import { begrensdeBacking } from './canvas-budget.js';

/** Hoogstens zoveel pixels per overlay-canvas in de paginamodus. */
export const OVERLAY_MAX_PIXELS = 16 * 1024 * 1024;

function isPositief(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

/**
 * Bepaal de maat van de overlay-canvassen.
 *
 * width/height zijn gehele getallen, afgerond zoals een <canvas> ze opslaat
 * (unsigned long → naar beneden). Zo is een tweede toepassing met dezelfde,
 * fractionele viewportmaat (dpr 1,25 / 1,5) een no-op in plaats van een
 * canvas-wis per frame.
 *
 * @param {object} o
 * @param {boolean} o.viewportActief
 * @param {boolean} o.heeftBestandspad
 * @param {number} [o.viewportCssW]  #pdf-canvas backing-breedte / dpr
 * @param {number} [o.viewportCssH]  #pdf-canvas backing-hoogte / dpr
 * @param {number} [o.paginaCssW]    Paginabreedte in CSS-px op doc.scale
 * @param {number} [o.paginaCssH]    Paginahoogte in CSS-px op doc.scale
 * @param {number} [o.dpr]           devicePixelRatio (alleen paginamodus)
 * @param {number} [o.maxPixels]     grens van de backing store (paginamodus)
 * @returns {{bron: 'viewport'|'pagina', width: number, height: number,
 *            cssWidth: string, cssHeight: string, backingScale?: number} | null}
 *   backingScale alleen als de grens de resolutie verlaagde.
 *   null = geen geldige maat; laat de canvassen dan ongemoeid. In
 *   viewport-modus wordt NOOIT op de paginamaat teruggevallen.
 */
export function bepaalOverlayMaat({
  viewportActief,
  heeftBestandspad,
  viewportCssW,
  viewportCssH,
  paginaCssW,
  paginaCssH,
  dpr,
  maxPixels = OVERLAY_MAX_PIXELS,
}) {
  if (overlayVolgtViewport({ viewportActief, heeftBestandspad })) {
    if (!isPositief(viewportCssW) || !isPositief(viewportCssH)) return null;
    return {
      bron: 'viewport',
      width: Math.floor(viewportCssW),
      height: Math.floor(viewportCssH),
      cssWidth: '',
      cssHeight: '',
    };
  }
  if (!isPositief(paginaCssW) || !isPositief(paginaCssH)) return null;
  const r = isPositief(dpr) ? dpr : 1;
  const grens = begrensdeBacking(paginaCssW, paginaCssH, r, { maxPixels });
  const maat = {
    bron: 'pagina',
    width: Math.floor(paginaCssW * r),
    height: Math.floor(paginaCssH * r),
    cssWidth: `${Math.floor(paginaCssW)}px`,
    cssHeight: `${Math.floor(paginaCssH)}px`,
  };
  if (grens.scale < r) {
    maat.width = grens.width;
    maat.height = grens.height;
    maat.backingScale = grens.scale;
  }
  return maat;
}

/**
 * Pas een maat uit bepaalOverlayMaat() toe op een canvas. Raakt de backing
 * store alleen aan als die echt verandert (elke toewijzing aan width/height
 * wist het canvas).
 *
 * @param {{width: number, height: number, style?: {width: string, height: string}} | null} canvas
 * @param {ReturnType<typeof bepaalOverlayMaat>} maat
 * @returns {boolean} true als er iets gewijzigd is
 */
export function pasOverlayMaatToe(canvas, maat) {
  if (!canvas || !maat) return false;
  let gewijzigd = false;
  if (canvas.width !== maat.width || canvas.height !== maat.height) {
    canvas.width = maat.width;
    canvas.height = maat.height;
    gewijzigd = true;
  }
  // Begrensde resolutie (#1247) op het canvas zetten, anders weghalen.
  const ds = canvas.dataset;
  if (ds) {
    const nieuw = maat.backingScale ? String(maat.backingScale) : undefined;
    if (ds.backingScale !== nieuw) {
      if (nieuw === undefined) delete ds.backingScale;
      else ds.backingScale = nieuw;
      gewijzigd = true;
    }
  }
  const st = canvas.style;
  if (st) {
    if (st.width !== maat.cssWidth) { st.width = maat.cssWidth; gewijzigd = true; }
    if (st.height !== maat.cssHeight) { st.height = maat.cssHeight; gewijzigd = true; }
  }
  return gewijzigd;
}
