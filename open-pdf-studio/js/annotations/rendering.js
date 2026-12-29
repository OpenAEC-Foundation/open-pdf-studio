import { syncCloudNote } from './cloud-note.js';
import { boogRechteWolk, boogVrijeWolk, isWolkVeelhoek, buitenom } from './wolk-boog.js';
import { veelhoekGrondvorm } from '../pdf/saver/veelhoek-grondvorm.js';
import { leaderAnchor } from './linked-leaders.js';
export { pickAnchorSide } from './linked-leaders.js';
import { drawInk } from './rendering/ink.js';
import { opgeslagenStand, tekenOpgeslagen } from './rendering/opgeslagen-uiterlijk.js';
import { isKleurCel } from '../quantities/kleur-cel.js';
import { drawGeometricLine } from './geometric-line-styles.js';
import { tekenDocument as getActiveDocument } from './rendering/document-context.js';
import { kaleLijst } from './kale-lijst.js';
import { state, imageCache, getAnnotationBounds } from '../core/state.js';
import { annotationCanvas, annotationCtx, textHighlightCanvas, textHighlightCtx } from '../ui/dom-elements.js';
import { updateStatusAnnotations } from '../ui/chrome/status-bar.js';
import { updateAnnotationsList } from '../ui/panels/annotations-list.js';
import { renderWatermarksBehind, renderWatermarksInFront } from '../watermark/watermark-renderer.js';
import { drawPartHighlight } from '../quantities/part-highlight.js';

// Import from sub-modules
import { drawPolygonShape, drawCloudShape, buildPolygonPath, buildPolygonPointsPath, buildCloudPath, buildCloudPolylinePath, drawTextboxContent, isRTLText } from './rendering/shapes.js';
import { tekstvakKnipvlak } from './rendering/textbox-layout.js';
import { drawArrowheadOnCanvas, applyBorderStyle, drawDimensionLineEnding } from './rendering/decorations.js';
import { catmullRomSpline } from '../tools/tools/spline-tool.js';
import { catmullRomToBezier, splineArrowEndTangent } from './spline-arrow-geometry.js';
import { calloutLeiderKoppen } from './callout-koppen.js';
import { koppenVan, leiderKoppen } from '../pdf/lijnkoppen.js';
import { tekenLeider } from './rendering/leider-tekenen.js';
import { drawDimension, drawMeasureAreaShape, drawCentroidLabel, drawMeasurePerimeterShape, drawVlakZijdematen } from './rendering/measurements.js';
import { vlakZijdeTeksten } from './measurement.js';
import { zijdeTekstGrootte, zijdeOffsets } from './vlak-zijden.js';
import { vlakLabelTekst } from './vlak-label.js';
import { vormVan, bouwVakPad } from './rendering/textbox-vorm.js';
import { maatlijnTekst } from './maat-label.js';
import { formatGetal, formatMaat } from '../core/maat-notatie.js';
import { maatlijnVelden } from './maatlijn-geometrie.js';
import { tagWeergaveParams } from '../plattegrond/ruimte-koppeling.js';
import { applyHatchFill, applyHatchFillPolygon } from './rendering/hatch-patterns.js';
import { hasCurves, tracePath } from './curve-path.js';
import { isVreemdeTelling, tellingStraal, telSchaal } from './telling.js';
import { drawWall } from './rendering/walls.js';
import { tekenBijlageIcoon } from './bijlage-iconen.js';
import { buildStavenreeks } from './stavenreeks.js';
import { stavenreeksPxPerMm } from './stavenreeks-scale.js';
import { buildBetonbalk } from './betonbalk.js';
import { betonbalkBuildOpts } from './betonbalk-scale.js';
import { drawBetonbalkGeom } from './rendering/betonbalk-draw.js';
import { drawDynamicStamp } from './rendering/dynamic-stamp-draw.js';
import { effectiveDraftingLineWidth } from './drafting-rules.js';
import { buildSysteemraster } from './systeemraster.js';
import { systeemrasterBuildOpts } from './systeemraster-scale.js';
import { drawSysteemrasterGeom } from './rendering/systeemraster-draw.js';
import { getSysteemSymbolImage, registerSysteemSymbolRedraw } from './rendering/systeem-symbol-cache.js';
import { getAnnotationType } from '../plugins/annotation-type-registry.js';
import { drawSelectionHandles } from './rendering/selection.js';
import { groepsvak } from './groepsvak.js';
import { tekenGroepsvak } from './rendering/groepsvak-tekenen.js';
import { weergaveLagen } from './rendering/uitvoer-lagen.js';
import { weergaveLijndikte, symboolOpdrachtLijndikte } from './rendering/lijndikte.js';
import { drawImageCropOverlay, activeCropAnnotation } from './image-crop-overlay.js';
import { fracties as cropFracties, volledigVak as cropVolledigVak } from './crop-geometrie.js';
import { drawEmbeddedImageOverlay } from '../tools/tools/remove-image-tool.js';
import { drawScanTextOverlay } from '../tools/tools/scan-text-tool.js';
import { drawProofreadingOverlay } from './corrections/proofreading-overlay.js';
import { updateQuickAccessButtons, updateContextualTabs, drawGrid, snapToGrid } from './rendering/ui-state.js';
import { drawCommentIcon } from './rendering/comment-icons.js';
import { drawCaret, drawMarkupLines, replaceStrikeColor } from './rendering/caret.js';
import { drawLink } from './rendering/link.js';
import { spatialIndex, annotationBounds } from './spatial-index.js';
import { blendCanvasWaarde, effectiveBlendMode, isGemengd } from './blend-modes.js';

import { tekenGemengdTegenPagina, maakMengDoorloop, mengDoorloopVerouderd } from './rendering/mengen-tegen-pagina.js';
import { bitmapVoor, tekenSchermPreview, bijNieuweTegel, KNIPSEL_UITVOER_FOUT, gekleurdeTegel } from './vector-snippet-preview.js';
import { invalidateScaleRegionCache, pixelsPerUnitFor, userUnitVanPagina, getRegionScaleFactor } from './scale-region.js';
import { metSchaalBronnen } from './schaal-bronnen.js';
import { drawSnapIndicator } from '../tools/snap-engine.js';
import { tekenRuimteGaten } from '../tools/tools/ruimte-gat-overlay.js';
import { omtrekLabel } from './measure-depth.js';
import { drawMoveInferenceOverlay } from '../tools/inference-overlay.js';
import { drawImageAlignGuides } from '../tools/image-align-snap.js';
import { getTemplate, bijTemplateDataGeladen } from '../symbols/registry.js';
import { hasFill, hasStroke } from './fill-utils.js';
import { eigenVulDekking, vlakVulDekking } from './vul-dekking.js';
import { EDITABLE_NUMBER_COLOR, shouldHighlightNumbers } from './editable-numbers.js';
// Side-effect: meldt de providers voor bewerkbare getallen aan
// (stavenreeks, betonbalk, parametricSymbol).
import { labelHasNumericField } from './editable-numbers-providers.js';
import { halftoneTypes as evHalftoneTypes } from '../solid/stores/elementVisibilityStore.js';
import { isAnnotationHiddenInView, isAnnotationHiddenInOutput } from './view-filters.js';
import { tekenStatusBadges } from '../review/status-badge.js';
import { statusLijst } from '../review/status-sets.js';
import { kruisEindpuntenEllips } from './kruis-geometrie.js';
import { klemMaat, symboolRasterPxPerPt } from './minimummaat.js';
import {
  getPageRotationMatrix,
  resolveTextEditLineStyle,
  textEditLineAnchor,
  textEditCoverRects,
  textEditLineCharSpacing,
  textEditLineScaleX,
  coverRectsFrameBounds,
  cssFamilyForFontName,
} from '../text/text-edit-appearance.js';
import { heeftRtl, basisRichting, visueleStukken, rtlRechterkant } from '../text/rtl-tekst.js';
import {
  afdekUitsnede, afdekSleutel, houdAfdekkingen, zetAfdekkingHerteken,
} from '../text/text-edit-afdekking.js';
import {
  type3Voorbeeld, type3Sleutel, houdType3Voorbeelden, zetType3Herteken,
} from '../text/type3-voorbeeld.js';
import { begrensdeBacking } from '../pdf/canvas-budget.js';
import { viewportGeometrie, viewportDeviceMatrix, rectNaarPagina } from '../pdf/weergave-rotatie.js';
import { paginaMaat, paginaNaarWeergave, weergaveTransform, weergaveRectNaarPagina, zetRechtopRond } from '../pdf/weergave-ruimte.js';
import { schaalgebiedStijl } from './scale-region-style.js';
import { scaleDisplayLabel } from './scale-presets.js';
import { meld as meldSplit } from '../pdf/split-view/split-haken.js';
import { schermSchaal, weergaveRotatieVan } from '../pdf/split-view/paneel-weergave.js';

// Re-export everything that external code needs
export { drawPolygonShape, drawCloudShape, buildPolygonPath, buildCloudPath } from './rendering/shapes.js';

// Thumbnail-cache voor scheduleTable-beeldcellen: data-URL → HTMLImageElement.
// Klein en gedeeld; bij eerste laden triggeren we één redraw zodat de reeds
// gedecodeerde thumbnail meteen verschijnt (performant: geen her-decode).
const _scheduleThumbCache = new Map();
function getScheduleThumb(url) {
  if (!url) return null;
  const hit = _scheduleThumbCache.get(url);
  if (hit) return hit.complete ? hit : null;
  const img = new Image();
  _scheduleThumbCache.set(url, img);
  img.onload = () => { try { redrawAnnotations(); } catch (_) {} };
  img.src = url;
  return null;
}

// Puff-maat (koorde in pt) voor wolkranden op basis van de /BE-intensiteit:
// I<=1 = "kleine wolk", anders "grote wolk" (kalibratie op externe editors).
function cloudPuffSize(annotation) {
  // Een eigen booggrootte (#1334) gaat voor; zie wolk-boog.js.
  return boogRechteWolk(annotation);
}
export { updateQuickAccessButtons, snapToGrid } from './rendering/ui-state.js';

// Blender-style 2D cursor marker — red/white dashed circle + crosshair,
// drawn at constant SCREEN size (sizes divided by the current scale).
// ctx is in app-coord space.
function _draw2DCursor(ctx, x, y, screenScale) {
  const s = 1 / Math.max(screenScale || 1, 0.0001);
  const r = 7 * s;
  const armIn = 4 * s;
  const armOut = 14 * s;
  ctx.save();
  // White base circle with red dashes on top (the classic look)
  ctx.lineWidth = 1.8 * s;
  ctx.strokeStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = '#d62b2b';
  ctx.setLineDash([3.2 * s, 3.2 * s]);
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  // Crosshair: dark lines on a white halo for contrast on any background
  const cross = (lw, color) => {
    ctx.lineWidth = lw;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(x - armOut, y); ctx.lineTo(x - armIn, y);
    ctx.moveTo(x + armIn, y); ctx.lineTo(x + armOut, y);
    ctx.moveTo(x, y - armOut); ctx.lineTo(x, y - armIn);
    ctx.moveTo(x, y + armIn); ctx.lineTo(x, y + armOut);
    ctx.stroke();
  };
  cross(2.6 * s, '#ffffff');
  cross(1.2 * s, '#1a1a1a');
  ctx.restore();
}

// Inline polar-ray + tooltip drawer (kept here to avoid an import cycle
// with snap-engine.js).  ctx is in app-coord space.
function _drawPolarOverlay(ctx, snapResult, scale) {
  if (!snapResult || snapResult.type !== 'polar' || !snapResult.anchor) return;
  const ax = snapResult.anchor.x;
  const ay = snapResult.anchor.y;
  const angle = snapResult.angle;
  const length = snapResult.length;
  const lw = 0.75 / scale;
  const dash = 6 / scale;
  const extent = 50000;

  ctx.save();
  ctx.strokeStyle = '#cc66cc';
  ctx.lineWidth = lw;
  ctx.setLineDash([dash, dash]);
  const cosA = Math.cos(angle), sinA = Math.sin(angle);
  ctx.beginPath();
  ctx.moveTo(ax - cosA * extent, ay - sinA * extent);
  ctx.lineTo(ax + cosA * extent, ay + sinA * extent);
  ctx.stroke();
  ctx.setLineDash([]);

  // Tooltip with angle + length
  let unit = 'px';
  let lenInUnits = length;
  try {
    // Lazy resolve to avoid hard cycle
    const ms = state._lastMeasureScale || null;
    if (ms && ms.pixelsPerUnit > 0) {
      lenInUnits = length / ms.pixelsPerUnit;
      unit = ms.unit || 'mm';
    }
  } catch (_) { /* ignore */ }
  const angleDeg = (angle * 180 / Math.PI + 360) % 360;
  const text = `Polar: ${formatGetal(angleDeg, 2)}° < ${formatMaat(lenInUnits, unit, 2)}`;
  // Rechtop op het scherm, ook in een gedraaide weergave (#200).
  zetRechtopRond(ctx, snapResult.x, snapResult.y);
  const fontSize = 11 / scale;
  ctx.font = `${fontSize}px Arial`;
  const padX = 4 / scale;
  const padY = 3 / scale;
  const tw = ctx.measureText(text).width;
  const tx = snapResult.x + 12 / scale;
  const ty = snapResult.y + 12 / scale;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.strokeStyle = '#cc66cc';
  ctx.lineWidth = 0.5 / scale;
  ctx.fillRect(tx - padX, ty - fontSize, tw + padX * 2, fontSize + padY * 2);
  ctx.strokeRect(tx - padX, ty - fontSize, tw + padX * 2, fontSize + padY * 2);
  ctx.fillStyle = '#552255';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, tx, ty);
  ctx.restore();
}

// Resolve line width:
// - width === 0 means "no border" (PDF spec) — return 0 untouched
// - Thin-lines view: clamp to max 1px
// - Normal view: respect the PDF-defined width with a tiny floor (0.5) so
//   a non-zero stroke stays visible.
// Additionally enforce a 1-screen-pixel minimum when zoomed below 100 %:
// a 1 pt app-space stroke at 35 % zoom resolves to ~0.35 screen-pixels,
// which the canvas anti-aliases into a near-invisible ghost. This is the
// user-visible cause of the "Line doesn't appear" report — the Line tool
// has no fill to fall back on, unlike Rectangle/Circle/Cloud whose fill
// keeps the shape visible even when the outline goes sub-pixel.
// On-screen (device-pixel) cap for stroke weight DURING an interactive
// drag/resize/G-transform. Chosen generously so ordinary line weights are
// untouched (they resolve below the cap) and only pathologically thick
// strokes — the ones that made dragging lag — are bounded while the gesture
// is in flight. Full weight is restored on the post-gesture repaint.
// (SLEEP_MAX_SCHERM_PX in rendering/lijndikte.js.)

// Lagen van de rendering die nu loopt: null = het scherm, anders de lagen van
// een afdruk, export of voorbeeld (zie rendering/uitvoer-lagen.js). Wordt
// alleen tijdens renderAnnotationsForPage gezet — die tekent synchroon — zodat
// drawAnnotation weet dat er geen bewerkingstoestand in de uitvoer hoort.
let _lagen = null;

// Alleen tijdens het tekenen van de dekking van een gemengde annotatie (zie
// _tekenGemengd): de annotatie dan zonder haar mengmodus.
let _zonderMengmodus = false;

/** Tekent deze rendering laag `naam`? Zonder uitvoermodus altijd. */
function laag(naam) {
  return !_lagen || _lagen[naam];
}

// Staat de inline editor open op dit tekstvak (#698)? Dan toont de editor de
// tekst, doorzichtig boven het canvas: het canvas tekent vulling en rand wel,
// de tekst niet, anders stond de oude tekst onder de getypte. Alleen op het
// scherm: een afdruk of export kent geen bewerkingstoestand. Op id vergeleken,
// want het document kan een kopie of proxy van de annotatie bewaren.
function tekstInEditor(annotation) {
  if (_lagen || !state.isEditingText) return false;
  const ed = state.editingAnnotation;
  if (!ed || !annotation) return false;
  return ed === annotation || (ed.id != null && ed.id === annotation.id);
}

// Blauwe klik-affordance voor bewerkbare getallen: alleen wanneer de
// annotatie de ENIGE selectie is (zie annotations/editable-numbers.js) —
// precies dan opent een klik op zo'n getal de inline invoer.
function inlineNumberHighlight(annotation) {
  // Een afdruk of export kent geen selectie: geen blauwe affordance.
  if (!laag('selectie')) return false;
  const doc = getActiveDocument();
  return shouldHighlightNumbers(annotation, doc ? doc.selectedAnnotations : null);
}

// The rule itself lives in rendering/lijndikte.js (pure, unit-tested); this
// wrapper only supplies the app state it depends on.
function thinLw(width) {
  // Uitvoer (afdruk, export, voorbeeld, opgeslagen appearance): de echte
  // lijndikte. De schermregels rekenen naar SCHERMpixels en maakten een lijn
  // van 0,5 pt bij 17 % zoom 6 pt dik op papier.
  const scherm = laag('schermlijndikte');
  if (width === 0 || !scherm) return weergaveLijndikte(width, { scherm: false });
  const vp = window.__pdfViewport;
  const _doc = getActiveDocument();
  // Blank docs (no filePath) bypass the viewport singleton and use doc.scale.
  const scale = (vp && vp.active && _doc?.filePath)
    ? vp.zoom
    : (schermSchaal(_doc) || 1);
  // PDF Thin Lines does not change annotation widths. Below 100 % zoom
  // a stroke still gets at least one screen pixel.
  // Interaction LOD (level-of-detail): while an annotation is being dragged,
  // resized or G-transformed, redrawAnnotations() re-strokes the whole overlay
  // on EVERY pointermove. The ONLY per-frame cost that grows with line weight
  // is the ctx.stroke() rasterisation itself — the filled area is
  // (length × width × scale²) device pixels, so a thick stroke at high zoom
  // makes each frame progressively more expensive (thin lines stay smooth,
  // thick ones visibly lag). During the interaction we therefore cap the
  // ON-SCREEN stroke to SLEEP_MAX_SCHERM_PX device pixels: the geometry and
  // hit-testing are unchanged, only the drawn width is bounded so the fill
  // stays cheap. The very last repaint of the gesture runs with the drag flags
  // already cleared (see _finishDragResize in tool-dispatcher.js), so the final
  // on-screen result is the full, un-capped weight — the end view never changes.
  return weergaveLijndikte(width, {
    scherm: true,
    zoom: scale,
    slepen: !!(state.isDragging || state.isResizing || state.gMoveMode || state.gRotateMode),
  });
}

// Draw a single leader on a textbox: anchor (auto-picked) -> knee -> tip,
// with the line endings of its box (#1349): End on the tip, Start where the
// line leaves the box, both at headSize (leiderKoppen; the saver draws the
// same). Without endings of its own that is a filled closed head of 7.
function drawTextboxLeader(ctx, annotation, leader, strokeColor, lineWidth) {
  tekenLeider(ctx, {
    anker: leaderAnchor(annotation, leader),
    knie: { x: leader.kneeX, y: leader.kneeY },
    tip: { x: leader.tipX, y: leader.tipY },
    koppen: leiderKoppen(annotation, leader),
    strokeColor, lineWidth,
  });
}

// Draw single annotation
// Render a single parametric symbol to a standalone PNG data URL, reusing the
// EXACT live drawAnnotation() path (same templates, command-walker, hatch, text
// and rotation) so the raster matches the on-screen rendering. Used by the PDF
// saver to embed an appearance stream (/AP) for the NL/IFC symbols, so they look
// the same in other PDF viewers instead of showing an empty box. The canvas
// covers the rotation-expanded bbox (the same box the saver writes as the
// annotation Rect), so a rotated symbol never clips.
export function renderParametricSymbolToPng(annotation, pxPerUnit = 4) {
  try {
    // Alleen de technische ondergrens: een symbool kleiner dan 1 pt (een
    // wapeningsstaaf van 12 mm op 1:100 is 0,34 pt) kreeg een appearance van
    // 1 pt, groter dan zijn geometrie.
    const w = klemMaat(annotation.width);
    const h = klemMaat(annotation.height);
    const rot = ((annotation.rotation || 0) * Math.PI) / 180;
    const cosA = Math.abs(Math.cos(rot)), sinA = Math.abs(Math.sin(rot));
    const aabbW = w * cosA + h * sinA;   // rotation-expanded bbox = saver Rect
    const aabbH = w * sinA + h * cosA;
    // Klein symbool: genoeg pixels op de langste zijde (was 1-4 pixels);
    // groot symbool: cap zodat het canvas niet enorm wordt.
    const px = symboolRasterPxPerPt(Math.max(aabbW, aabbH), pxPerUnit);
    const cw = Math.max(1, Math.round(aabbW * px));
    const ch = Math.max(1, Math.round(aabbH * px));
    const canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    const ctx = canvas.getContext('2d');
    // Map the expanded-bbox app-region onto the canvas (app-units → pixels).
    const cx = annotation.x + w / 2, cy = annotation.y + h / 2;
    ctx.scale(cw / aabbW, ch / aabbH);
    ctx.translate(-(cx - aabbW / 2), -(cy - aabbH / 2));
    // Full opacity here; the saver applies annotation opacity via the AP's
    // ExtGState (same as image stamps) so it isn't applied twice.
    // `_ignoreViewFilters`: dit is de SAVER-route (AP schrijven) — weergave-
    // filters zoals het statusfilter of "Zichtbaarheid Elementen" mogen hier
    // nooit een lege appearance opleveren.
    // Uitvoerlagen: een opgeslagen appearance is geen scherm. Echte
    // lijndiktes (niet de minimum-schermpixel van de huidige zoomstand) en
    // geen selectie- of bewerkingstoestand.
    const vorigeLagen = _lagen;
    _lagen = weergaveLagen({ uitvoer: true });
    try {
      drawAnnotation(ctx, { ...annotation, opacity: 1, hidden: false, _ignoreViewFilters: true });
    } finally {
      _lagen = vorigeLagen;
    }
    return { dataUrl: canvas.toDataURL('image/png') };
  } catch (e) {
    console.warn('[render] renderParametricSymbolToPng failed:', e);
    return null;
  }
}

// ─── Image tint cache ────────────────────────────────────────────────────
// Image annotations used as compare-overlays can carry a `tintColor`. The
// tint is a multiply of the tint colour over the bitmap (alpha preserved),
// baked once per Image element into an offscreen canvas so redraws stay a
// single drawImage. WeakMap keyed on the Image: refreshes of linked images
// swap the Image object, which automatically invalidates the cache entry.
const _tintedImageCache = new WeakMap(); // Image → { tint, canvas }

function getTintedImage(img, tint) {
  const hit = _tintedImageCache.get(img);
  if (hit && hit.tint === tint) return hit.canvas;
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || 1;
  c.height = img.naturalHeight || 1;
  const tctx = c.getContext('2d');
  tctx.drawImage(img, 0, 0);
  tctx.globalCompositeOperation = 'multiply';
  tctx.fillStyle = tint;
  tctx.fillRect(0, 0, c.width, c.height);
  // Multiply paints the full rect — clip it back to the source alpha so
  // transparent bitmap areas stay transparent.
  tctx.globalCompositeOperation = 'destination-in';
  tctx.drawImage(img, 0, 0);
  tctx.globalCompositeOperation = 'source-over';
  _tintedImageCache.set(img, { tint, canvas: c });
  return c;
}

// Build a CSS/canvas `filter` string for an image annotation's non-destructive
// Word-style adjustments, or '' when all are neutral. brightness/contrast are
// stored as multipliers (1 = neutral); grayscale is a boolean. Reused by the
// PDF saver so the flattened bitmap carries the same look.
export function imageFilterString(annotation) {
  const parts = [];
  if (annotation.grayscale) parts.push('grayscale(1)');
  const b = annotation.brightness;
  if (b !== undefined && b !== null && b !== 1) parts.push(`brightness(${b})`);
  const c = annotation.contrast;
  if (c !== undefined && c !== null && c !== 1) parts.push(`contrast(${c})`);
  return parts.join(' ');
}

/**
 * Geef een vulkleur terug waarin een afwijkende vul-doorzichtigheid verrekend
 * is ten opzichte van de globalAlpha die straks actief is.
 *
 * De canvas kent één globalAlpha voor lijn én vlak; PDF kent er twee (/CA voor
 * de lijn, /ca voor de vulling). Door de verhouding in de alfa van een
 * rgba()-kleur te zetten, komt globalAlpha × kleur-alfa precies uit op de
 * gevraagde vul-alfa, zonder dat elke vorm apart de globalAlpha moet omzetten.
 *
 * Zonder `fillOpacity` (verreweg de meeste annotaties) komt de kleur
 * ongewijzigd terug — dit pad is dan een enkele vergelijking.
 */
function withFillAlpha(color, fillOpacity, baseOpacity) {
  if (fillOpacity === undefined || fillOpacity === null) return color;
  if (!color || color === 'none' || color === 'transparent') return color;
  if (!(baseOpacity > 0)) return color;
  const ratio = Math.max(0, Math.min(1, fillOpacity / baseOpacity));
  if (ratio >= 1) return color;
  // Alleen hex-kleuren omzetten; andere notaties laten we met rust.
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color).trim());
  if (!m) return color;
  let hex = m[1];
  if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${ratio})`;
}

/**
 * Vulling en arcering van een gesloten vorm met een eigen vul-dekking (#685):
 * met die dekking als globalAlpha, daarna weer de lijn-dekking. Zo kan de
 * vulling ook dekkender zijn dan de rand, wat een rgba-kleur onder de
 * globalAlpha van de lijn niet kan. Zonder eigen vul-dekking (null) tekent
 * `teken` gewoon met de dekking die al actief is.
 */
function metVulDekking(ctx, vulAlfa, teken) {
  if (vulAlfa === null) { teken(); return; }
  const lijnAlfa = ctx.globalAlpha;
  ctx.globalAlpha = vulAlfa;
  try { teken(); } finally { ctx.globalAlpha = lijnAlfa; }
}

// The bitmap of an image annotation or image stamp from its own imageData
// when the image cache has none for it (e.g. a stamp whose cache entry was
// never made). Cached under the annotation's imageId; a redraw follows the
// load (see the callers).
function beeldUitImageData(annotation) {
  const bron = annotation.imageData;
  if (typeof bron !== 'string' || !bron.startsWith('data:image/')) return null;
  if (typeof Image === 'undefined') return null;
  const img = new Image();
  img.src = bron;
  if (!annotation.imageId) annotation.imageId = 'img_' + (annotation.id || Date.now().toString(36));
  imageCache.set(annotation.imageId, img);
  return img;
}

// Types whose drawing only reads the annotation's own fields: no comparison
// with another object (selection, crop, join preview), no cache keyed by the
// annotation that someone else fills, no registered type handler. The draw
// loops hand these to drawAnnotation as the plain object under the store
// (kale-lijst.js): with thousands of markups in view the store's proxy was a
// third of the time of every redraw. Every other type gets the store's own
// object, as before. Add a type here only after reading its case below.
const KAAL_TEKENBAAR = new Set(['line', 'arrow', 'box', 'circle', 'polyline', 'polygon', 'highlight', 'draw']);

/** What a draw loop passes to drawAnnotation for item `index` of the plain list. */
// Statusbadges (#1076): een gekleurd vierkant op de hoek van elke markering
// met een status, als de voorkeur aan staat. Alleen op het scherm en na de
// markeringen getekend: het opgeslagen uiterlijk, een afdruk en een export
// krijgen hem niet. Wat het weergavefilter verbergt, krijgt ook geen badge.
function tekenStatusBadgesOpScherm(ctx, annotations, pageNum) {
  if (!state.preferences?.showStatusBadges) return;
  tekenStatusBadges(ctx, annotations, pageNum, {
    lijst: statusLijst(state.preferences),
    grenzen: getAnnotationBounds,
    verborgen: isAnnotationHiddenInView,
    dpr: window.devicePixelRatio || 1,
  });
}

function tekenObject(annotations, kandidaat, index) {
  return KAAL_TEKENBAAR.has(kandidaat.type) ? kandidaat : annotations[index];
}

export function drawAnnotation(ctx, annotation, snippetBitmaps = null, targetCtx = ctx) {
  // ── Weergavefilters ────────────────────────────────────────────────────
  // Eén centraal predicaat (annotations/view-filters.js) bundelt de
  // per-annotatie `hidden`-vlag, het "Zichtbaarheid Elementen"-paneel
  // (hele soort verborgen) én het statusfilter van de annotatielijst
  // (Tonen > Status, #333). Dezelfde check slaat de hit-test over, zodat
  // wat niet getekend wordt ook niet aanklikbaar is.
  // `_ignoreViewFilters` is voor de saver/AP-raster-route: opslaan is geen
  // weergave, een verborgen annotatie moet zijn appearance gewoon krijgen.
  // In een afdruk, export of printvoorbeeld (`_lagen` gezet door
  // renderAnnotationsForPage) blijft ook een niet-afdrukbare laag weg (#468).
  if (!annotation._ignoreViewFilters
      && (!laag('schermlijndikte') ? isAnnotationHiddenInOutput(annotation) : isAnnotationHiddenInView(annotation))) return;
  const _evHalftone = evHalftoneTypes().get(annotation.type) || null;

  // Use annotation's opacity property
  let baseOpacity = annotation.opacity !== undefined ? annotation.opacity :
                     (annotation.type === 'highlight' ? 0.3 : 1);

  // Use strokeColor/fillColor if available, otherwise fallback to color
  let strokeColor = annotation.strokeColor || annotation.color;
  let fillColor = annotation.fillColor || annotation.color;
  // Explicit "No Border" (Stroke Color picker's None option) — checked
  // against the raw field, since strokeColor above already fell back to
  // .color when unset (see hasStroke()'s doc comment).
  const annHasStroke = hasStroke(annotation.strokeColor);
  // 'none'/'transparent' isn't a paintable canvas color — keep strokeColor a
  // real color so anything that still uses ctx.strokeStyle unconditionally
  // (e.g. a box/circle's cross-diagonals) doesn't silently inherit a stale
  // strokeStyle from whatever was drawn before it. The outline itself is
  // still skipped via annHasStroke at each draw site below.
  if (!annHasStroke) strokeColor = annotation.color || '#000000';
  // Sanitized stand-in for `annotation.strokeColor` wherever code falls back
  // to it directly (leader lines, arrowheads) instead of the local
  // `strokeColor` — never 'none'/'transparent', so those parts (which aren't
  // "the border" and stay visible when the border is switched off) don't
  // inherit the sentinel.
  const rawStrokeColor = annHasStroke ? annotation.strokeColor : null;

  // Halftone-override: dim de soort en tint optioneel de kleuren. De tint
  // vervangt stroke/fill zodat de hele soort visueel als één laag oplicht
  // (Revit-achtige "halftone"). De opacity-factor wordt op de basisopacity
  // toegepast (multiplicatief) zodat een reeds-transparante annotatie niet
  // plots donkerder wordt.
  if (_evHalftone) {
    baseOpacity = baseOpacity * (_evHalftone.opacity ?? 0.35);
    if (_evHalftone.color) {
      strokeColor = _evHalftone.color;
      fillColor = _evHalftone.color;
    }
  }

  // Vulling met een eigen doorzichtigheid (PDF /ca in de graphics-state van de
  // appearance-stream, los van de lijn-alfa /CA). Komt veel voor bij kaart- en
  // GIS-exports: een gebied op 20% met een volledig dekkende rand. De canvas
  // heeft maar één globalAlpha, dus verrekenen we het verschil in de vulkleur
  // zelf: globalAlpha (= baseOpacity) maal de alfa in de rgba-kleur levert
  // precies de gevraagde vul-alfa op. Zonder eigen fillOpacity verandert er
  // niets — dan blijft de kleur de kale hex.
  // Een rechthoek, ellips, veelhoek of wolk met een eigen vul-dekking (#685)
  // tekent vulling en arcering met die dekking als globalAlpha (zie
  // metVulDekking), ook als ze hoger is dan die van de lijn. De vulkleur
  // blijft dan de kale kleur; de halftone-factor geldt net als voor de lijn.
  const eigenVul = eigenVulDekking(annotation);
  const vormVulAlfa = eigenVul === null ? null
    : eigenVul * (_evHalftone ? (_evHalftone.opacity ?? 0.35) : 1);
  // Een meetvlak of gevuld vlak (#1603): alleen de vulling, ook dekkender dan
  // de lijn. Zonder eigen vulkleur blijft de standaardtint zoals hij was.
  const eigenVlak = annotation.fillColor ? vlakVulDekking(annotation) : undefined;
  const vlakAlfa = eigenVlak === undefined ? undefined
    : eigenVlak * (_evHalftone ? (_evHalftone.opacity ?? 0.35) : 1);
  const annFill = vormVulAlfa !== null ? annotation.fillColor
    : withFillAlpha(annotation.fillColor, annotation.fillOpacity, baseOpacity);
  fillColor = vormVulAlfa !== null ? fillColor : withFillAlpha(fillColor, annotation.fillOpacity, baseOpacity);

  ctx.strokeStyle = strokeColor;
  ctx.fillStyle = fillColor;
  let lw = annotation.lineWidth ?? 3;
  // Ensure a minimum visible stroke when there's no fill, so the annotation stays visible
  const annHasFill = hasFill(annotation.fillColor);
  if (lw === 0 && !annHasFill) lw = 0.5;
  lw = thinLw(lw);
  ctx.lineWidth = lw;
  ctx.globalAlpha = baseOpacity;
  // Alle zestien modi, met de canvasnamen (color-dodge, …) — #614.
  ctx.globalCompositeOperation = _zonderMengmodus ? 'source-over' : blendCanvasWaarde(effectiveBlendMode(annotation));

  // Another program's markup that nobody changed: what the file holds (#1636).
  const _uitBestand = !_evHalftone && !tekstInEditor(annotation) ? opgeslagenStand(annotation) : null;
  // The icon of a note is drawn below, together with the pointer to its popup.
  if (_uitBestand && !_uitBestand.alleenDoos && annotation.type !== 'comment') {
    tekenOpgeslagen(ctx, _uitBestand, thinLw);
    return;
  }

  function drawLinkedLeaders() {
    if (Array.isArray(annotation.leaders) && annotation.leaders.length > 0) {
      const _ldrStroke = rawStrokeColor || strokeColor || '#000000';
      const _ldrLw = thinLw(annotation.lineWidth !== undefined ? annotation.lineWidth : 1) || 1;
      for (const leader of annotation.leaders) {
        drawTextboxLeader(ctx, annotation, leader, _ldrStroke, _ldrLw);
      }
    }
  }

  switch (annotation.type) {
    case 'draw':
      drawInk(ctx, annotation, strokeColor, lw);
      break;

    case 'highlight':
      // Gedraaid om het midden, zoals een rechthoek (#944); het selectiekader
      // draaide al mee, de vulling bleef recht.
      ctx.save();
      if (annotation.rotation) {
        const hcx = annotation.x + annotation.width / 2;
        const hcy = annotation.y + annotation.height / 2;
        ctx.translate(hcx, hcy);
        ctx.rotate(annotation.rotation * Math.PI / 180);
        ctx.translate(-hcx, -hcy);
      }
      ctx.fillStyle = fillColor;
      ctx.fillRect(annotation.x, annotation.y, annotation.width, annotation.height);
      ctx.restore();
      break;

    case 'line':
      ctx.strokeStyle = strokeColor;
      if (drawGeometricLine(ctx, annotation)) break;
      ctx.lineCap = 'butt';
      applyBorderStyle(ctx, annotation.borderStyle);
      ctx.beginPath();
      ctx.moveTo(annotation.startX, annotation.startY);
      ctx.lineTo(annotation.endX, annotation.endY);
      ctx.stroke();
      ctx.setLineDash([]);
      break;

    case 'arrow': {
      // Draw arrow onto offscreen canvas at full opacity to avoid overlap artifacts,
      // then composite onto main canvas with the desired opacity
      const arrowFillColor = annotation.fillColor || strokeColor;
      const endHead = annotation.endHead || 'open';
      const startHead = annotation.startHead || 'none';
      const headSize = annotation.headSize || 8;
      let lw = annotation.lineWidth ?? 3;
      if (lw === 0) lw = 0.5;
      lw = thinLw(lw);

      // Calculate bounding box with padding for arrowheads
      const pad = headSize + lw + 2;
      const minAX = Math.min(annotation.startX, annotation.endX) - pad;
      const minAY = Math.min(annotation.startY, annotation.endY) - pad;
      const maxAX = Math.max(annotation.startX, annotation.endX) + pad;
      const maxAY = Math.max(annotation.startY, annotation.endY) + pad;
      const offW = maxAX - minAX;
      const offH = maxAY - minAY;

      // Create offscreen canvas at scaled resolution to avoid pixelation when zoomed
      const arrowDoc = getActiveDocument();
      let arrowScale = (arrowDoc ? schermSchaal(arrowDoc) : 1) || 1;
      // The viewport composites this bitmap onto a device-pixel overlay.
      // Bound the intermediate bitmap for long arrows at high zoom.
      if (targetCtx === annotationCtx && window.__pdfViewport?.active && arrowDoc?.filePath) {
        const m = ctx.getTransform();
        arrowScale = begrensdeBacking(offW, offH, Math.hypot(m.a, m.b)).scale;
      }
      const offCanvas = document.createElement('canvas');
      offCanvas.width = offW * arrowScale;
      offCanvas.height = offH * arrowScale;
      const offCtx = offCanvas.getContext('2d');

      // Scale and translate so coordinates match document space
      offCtx.scale(arrowScale, arrowScale);
      offCtx.translate(-minAX, -minAY);
      offCtx.strokeStyle = strokeColor;
      offCtx.fillStyle = arrowFillColor;
      offCtx.lineWidth = lw;
      offCtx.lineCap = 'butt';
      offCtx.lineJoin = 'miter';

      applyBorderStyle(offCtx, annotation.borderStyle);

      // Shorten line so it stops at the arrowhead. The amount depends on
      // whether the head is FILLED (closed, diamond, square, circle) or
      // OPEN/STROKED (open, stealth, openReversed, butt, slash, openCircle):
      //   • Filled head: shorten by full headSize so the line ends at the
      //     base of the triangle (no overlap → no double-thickness halo).
      //   • Open head: the V is hollow — if we shorten by full headSize the
      //     line ends BELOW the V base and you see a visible gap inside the
      //     V. Use a tiny shortening (just enough to keep the line tip from
      //     poking past the V tip with thick strokes).
      const FILLED_HEADS = new Set(['closed', 'closedReversed', 'diamond', 'square', 'circle']);
      // A closed head without /IC from another program is hollow: the line
      // runs into it like into an open head.
      const isHeadFilled = (s) => FILLED_HEADS.has(s) && annotation.headFill !== false;
      const aDx = annotation.endX - annotation.startX;
      const aDy = annotation.endY - annotation.startY;
      const aLen = Math.sqrt(aDx * aDx + aDy * aDy);
      let lineStartX = annotation.startX, lineStartY = annotation.startY;
      let lineEndX = annotation.endX, lineEndY = annotation.endY;
      if (aLen > 0) {
        const ux = aDx / aLen, uy = aDy / aLen;
        if (endHead !== 'none') {
          const off = isHeadFilled(endHead) ? headSize : Math.min(lw * 0.5, 1);
          lineEndX -= ux * off;
          lineEndY -= uy * off;
        }
        if (startHead !== 'none') {
          const off = isHeadFilled(startHead) ? headSize : Math.min(lw * 0.5, 1);
          lineStartX += ux * off;
          lineStartY += uy * off;
        }
      }

      offCtx.beginPath();
      offCtx.moveTo(lineStartX, lineStartY);
      offCtx.lineTo(lineEndX, lineEndY);
      offCtx.stroke();

      offCtx.setLineDash([]);

      if (endHead !== 'none') {
        const endAngle = Math.atan2(aDy, aDx);
        drawArrowheadOnCanvas(offCtx, annotation.endX, annotation.endY, endAngle, headSize, endHead, { hol: annotation.headFill === false });
      }

      if (startHead !== 'none') {
        const startAngle = Math.atan2(-aDy, -aDx);
        drawArrowheadOnCanvas(offCtx, annotation.startX, annotation.startY, startAngle, headSize, startHead, { hol: annotation.headFill === false });
      }

      // Composite the offscreen arrow onto the main canvas with opacity
      ctx.drawImage(offCanvas, minAX, minAY, offW, offH);
      break;
    }

    case 'arc': {
      ctx.beginPath();
      ctx.arc(annotation.centerX, annotation.centerY, annotation.radius, annotation.startAngle, annotation.endAngle);
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = lw;
      applyBorderStyle(ctx, annotation.borderStyle);
      ctx.stroke();
      ctx.setLineDash([]);
      break;
    }

    case 'spline': {
      if (annotation.controlPoints && annotation.controlPoints.length >= 3) {
        const samples = catmullRomSpline(annotation.controlPoints, 16);
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = lw;
        ctx.lineCap = 'butt';
        ctx.lineJoin = 'miter';
        applyBorderStyle(ctx, annotation.borderStyle);
        ctx.beginPath();
        ctx.moveTo(samples[0].x, samples[0].y);
        for (let i = 1; i < samples.length; i++) {
          ctx.lineTo(samples[i].x, samples[i].y);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }
      break;
    }

    case 'polyline':
      ctx.strokeStyle = strokeColor;
      if (drawGeometricLine(ctx, annotation)) break;
      if (annotation.points && annotation.points.length >= 2) {
        ctx.strokeStyle = strokeColor;
        ctx.lineCap = 'butt';
        ctx.lineJoin = 'miter';
        applyBorderStyle(ctx, annotation.borderStyle);
        ctx.beginPath();
        if (hasCurves(annotation.curves)) {
          // Segmenten met een kromme (#1169, curve-path.js).
          tracePath(ctx, annotation.points, annotation.curves, false);
        } else annotation.points.forEach((point, index) => {
          if (index === 0) {
            ctx.moveTo(point.x, point.y);
          } else {
            ctx.lineTo(point.x, point.y);
          }
        });
        ctx.stroke();
        ctx.setLineDash([]);
      }
      break;

    case 'splineArrow': {
      // Curved (spline) arrow — smooth Catmull-Rom curve through the clicked
      // points with an arrowhead at the last point along the end tangent.
      const saPts = annotation.points;
      if (saPts && saPts.length >= 2) {
        const segs = catmullRomToBezier(saPts);
        ctx.strokeStyle = strokeColor;
        ctx.fillStyle = annFill || strokeColor;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        applyBorderStyle(ctx, annotation.borderStyle);
        if (segs.length) {
          ctx.beginPath();
          ctx.moveTo(segs[0].x0, segs[0].y0);
          for (const s of segs) ctx.bezierCurveTo(s.c1x, s.c1y, s.c2x, s.c2y, s.x1, s.y1);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        // Arrowheads at end (and optionally start) of the curve.
        const saHeadSize = annotation.headSize || 8;
        const saEndHead = annotation.endHead || 'open';
        const saStartHead = annotation.startHead || 'none';
        if (saEndHead !== 'none') {
          const tip = saPts[saPts.length - 1];
          drawArrowheadOnCanvas(ctx, tip.x, tip.y, splineArrowEndTangent(saPts), saHeadSize, saEndHead);
        }
        if (saStartHead !== 'none') {
          const startTip = saPts[0];
          const revAngle = splineArrowEndTangent([...saPts].reverse());
          drawArrowheadOnCanvas(ctx, startTip.x, startTip.y, revAngle, saHeadSize, saStartHead);
        }
      }
      break;
    }

    case 'circle':
      // Draw ellipse that fits in bounding box
      const ellipseX = annotation.x;
      const ellipseY = annotation.y;
      const ellipseW = annotation.width || annotation.radius * 2;
      const ellipseH = annotation.height || annotation.radius * 2;
      const ellipseCX = ellipseX + ellipseW / 2;
      const ellipseCY = ellipseY + ellipseH / 2;

      ctx.save();
      if (annotation.rotation || annotation.flipX || annotation.flipY) {
        ctx.translate(ellipseCX, ellipseCY);
        if (annotation.rotation) ctx.rotate(annotation.rotation * Math.PI / 180);
        if (annotation.flipX || annotation.flipY) ctx.scale(annotation.flipX ? -1 : 1, annotation.flipY ? -1 : 1);
        ctx.translate(-ellipseCX, -ellipseCY);
      }

      ctx.beginPath();
      ctx.ellipse(ellipseCX, ellipseCY, Math.abs(ellipseW / 2), Math.abs(ellipseH / 2), 0, 0, 2 * Math.PI);

      metVulDekking(ctx, vormVulAlfa, () => {
        // Fill if fillColor is set and not 'none'
        if (annotation.fillColor && annotation.fillColor !== 'none' && annotation.fillColor !== null) {
          ctx.fillStyle = annFill;
          ctx.fill();
        }

        // Hatch pattern fill
        if (annotation.hatchPattern && annotation.hatchPattern !== 'none') {
          ctx.beginPath();
          ctx.ellipse(ellipseCX, ellipseCY, Math.abs(ellipseW / 2), Math.abs(ellipseH / 2), 0, 0, 2 * Math.PI);
          applyHatchFill(ctx, annotation);
        }
      });

      ctx.strokeStyle = strokeColor;
      applyBorderStyle(ctx, annotation.borderStyle);
      if (annHasStroke) {
        ctx.beginPath();
        ctx.ellipse(ellipseCX, ellipseCY, Math.abs(ellipseW / 2), Math.abs(ellipseH / 2), 0, 0, 2 * Math.PI);
        ctx.stroke();
      }
      // Kruis (rond gat / sparing): lijnen onder ±45° door het middelpunt tot
      // de omtrek, in dezelfde lijnstijl als de omtrek.
      if (annotation.cross) {
        ctx.beginPath();
        for (const l of kruisEindpuntenEllips(ellipseCX, ellipseCY, ellipseW / 2, ellipseH / 2)) {
          ctx.moveTo(l.x1, l.y1);
          ctx.lineTo(l.x2, l.y2);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
      break;

    case 'mask': {
      // Maskeer (wipeout): ALWAYS fully opaque white — its whole purpose is
      // hiding what's underneath, so the opacity property must not leak in.
      ctx.save();
      ctx.globalAlpha = 1;
      if (annotation.rotation) {
        const mCX = annotation.x + annotation.width / 2;
        const mCY = annotation.y + annotation.height / 2;
        ctx.translate(mCX, mCY);
        ctx.rotate(annotation.rotation * Math.PI / 180);
        ctx.translate(-mCX, -mCY);
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(annotation.x, annotation.y, annotation.width, annotation.height);
      // Only ONE edge carries the dash-dot hint line; the other three sides are
      // borderless, so the mask reads as a clean cover with a single marked side.
      // Which side is configurable via `maskDashSide` (top/right/bottom/left).
      ctx.strokeStyle = annotation.strokeColor || '#9a9a9a';
      ctx.lineWidth = thinLw(annotation.lineWidth || 0.75);
      applyBorderStyle(ctx, annotation.borderStyle || 'dash-dot');
      const _mx0 = annotation.x, _my0 = annotation.y;
      const _mx1 = annotation.x + annotation.width, _my1 = annotation.y + annotation.height;
      ctx.beginPath();
      switch (annotation.maskDashSide || 'left') {
        case 'top':    ctx.moveTo(_mx0, _my0); ctx.lineTo(_mx1, _my0); break;
        case 'right':  ctx.moveTo(_mx1, _my0); ctx.lineTo(_mx1, _my1); break;
        case 'bottom': ctx.moveTo(_mx0, _my1); ctx.lineTo(_mx1, _my1); break;
        default:       ctx.moveTo(_mx0, _my0); ctx.lineTo(_mx0, _my1); break; // left
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      break;
    }

    case 'box':
      ctx.save();
      if (annotation.rotation || annotation.flipX || annotation.flipY) {
        const boxCenterX = annotation.x + annotation.width / 2;
        const boxCenterY = annotation.y + annotation.height / 2;
        ctx.translate(boxCenterX, boxCenterY);
        if (annotation.rotation) ctx.rotate(annotation.rotation * Math.PI / 180);
        if (annotation.flipX || annotation.flipY) ctx.scale(annotation.flipX ? -1 : 1, annotation.flipY ? -1 : 1);
        ctx.translate(-boxCenterX, -boxCenterY);
      }

      metVulDekking(ctx, vormVulAlfa, () => {
        // Fill if fillColor is set and not 'none'
        if (annotation.fillColor && annotation.fillColor !== 'none' && annotation.fillColor !== null) {
          ctx.fillStyle = annFill;
          ctx.fillRect(annotation.x, annotation.y, annotation.width, annotation.height);
        }

        // Hatch pattern fill
        if (annotation.hatchPattern && annotation.hatchPattern !== 'none') {
          ctx.beginPath();
          ctx.rect(annotation.x, annotation.y, annotation.width, annotation.height);
          applyHatchFill(ctx, annotation);
        }
      });

      ctx.strokeStyle = strokeColor;
      applyBorderStyle(ctx, annotation.borderStyle);
      if (annHasStroke) ctx.strokeRect(annotation.x, annotation.y, annotation.width, annotation.height);
      // Kruis: beide diagonalen, in dezelfde lijnstijl als de rand.
      if (annotation.cross) {
        ctx.beginPath();
        ctx.moveTo(annotation.x, annotation.y);
        ctx.lineTo(annotation.x + annotation.width, annotation.y + annotation.height);
        ctx.moveTo(annotation.x + annotation.width, annotation.y);
        ctx.lineTo(annotation.x, annotation.y + annotation.height);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
      break;

    case 'polygon':
      if (isVreemdeTelling(annotation) && Array.isArray(annotation.points)) {
        // Telling van een ander programma (#621): een stip per hoekpunt.
        const tr = tellingStraal(annotation);
        ctx.save();
        ctx.fillStyle = strokeColor;
        for (const p of annotation.points) {
          ctx.beginPath(); ctx.arc(p.x, p.y, tr, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
        break;
      }
      ctx.save();
      if (annotation.rotation || annotation.flipX || annotation.flipY) {
        const polyCX = annotation.x + annotation.width / 2;
        const polyCY = annotation.y + annotation.height / 2;
        ctx.translate(polyCX, polyCY);
        if (annotation.rotation) ctx.rotate(annotation.rotation * Math.PI / 180);
        if (annotation.flipX || annotation.flipY) ctx.scale(annotation.flipX ? -1 : 1, annotation.flipY ? -1 : 1);
        ctx.translate(-polyCX, -polyCY);
      }
      // Imported /Polygon annotations carry their real vertices; the
      // regular-N-gon fallback is only for polygons drawn with the shape tool.
      const polyHasPoints = Array.isArray(annotation.points) && annotation.points.length >= 3;
      // Wolkrand (#1334): de bogen lopen langs de zijden van de veelhoek; de
      // hoekpunten blijven wat ze zijn.
      const wolkOmtrek = isWolkVeelhoek(annotation) ? buitenom(veelhoekGrondvorm(annotation)) : null;
      const buildPolyPath = () => {
        if (wolkOmtrek && wolkOmtrek.length >= 3) {
          buildCloudPolylinePath(ctx, wolkOmtrek, true, boogVrijeWolk(annotation));
        } else if (polyHasPoints) {
          buildPolygonPointsPath(ctx, annotation.points, annotation.x, annotation.y, annotation.width, annotation.height, annotation.curves);
        } else {
          buildPolygonPath(ctx, annotation.x, annotation.y, annotation.width, annotation.height, annotation.sides || 6);
        }
      };

      metVulDekking(ctx, vormVulAlfa, () => {
        // Fill if fillColor is set
        if (annotation.fillColor && annotation.fillColor !== 'none' && annotation.fillColor !== null) {
          buildPolyPath();
          ctx.fillStyle = annFill;
          ctx.fill();
        }

        // Hatch pattern fill
        if (annotation.hatchPattern && annotation.hatchPattern !== 'none') {
          buildPolyPath();
          applyHatchFill(ctx, annotation);
        }
      });

      ctx.strokeStyle = strokeColor;
      applyBorderStyle(ctx, annotation.borderStyle);
      if (annHasStroke) {
        buildPolyPath();
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
      break;

    case 'cloud':
      ctx.save();
      if (annotation.rotation || annotation.flipX || annotation.flipY) {
        const cloudCX = annotation.x + annotation.width / 2;
        const cloudCY = annotation.y + annotation.height / 2;
        ctx.translate(cloudCX, cloudCY);
        if (annotation.rotation) ctx.rotate(annotation.rotation * Math.PI / 180);
        if (annotation.flipX || annotation.flipY) ctx.scale(annotation.flipX ? -1 : 1, annotation.flipY ? -1 : 1);
        ctx.translate(-cloudCX, -cloudCY);
      }
      metVulDekking(ctx, vormVulAlfa, () => {
        // Fill if fillColor is set
        if (annotation.fillColor && annotation.fillColor !== 'none' && annotation.fillColor !== null) {
          buildCloudPath(ctx, annotation.x, annotation.y, annotation.width, annotation.height, cloudPuffSize(annotation));
          ctx.fillStyle = annFill;
          ctx.fill();
        }

        // Hatch pattern fill
        if (annotation.hatchPattern && annotation.hatchPattern !== 'none') {
          buildCloudPath(ctx, annotation.x, annotation.y, annotation.width, annotation.height, cloudPuffSize(annotation));
          applyHatchFill(ctx, annotation);
        }
      });

      ctx.strokeStyle = strokeColor;
      if (annHasStroke) {
        buildCloudPath(ctx, annotation.x, annotation.y, annotation.width, annotation.height, cloudPuffSize(annotation));
        ctx.stroke();
      }
      ctx.restore();
      break;

    case 'cloudPolyline':
      if (annotation.points && annotation.points.length >= 2) {
        // Fill if fillColor is set
        if (annotation.fillColor && annotation.fillColor !== 'none' && annotation.fillColor !== null) {
          buildCloudPolylinePath(ctx, annotation.points, true, boogVrijeWolk(annotation));
          ctx.fillStyle = annFill;
          ctx.fill();
        }
        // Hatch pattern fill
        if (annotation.hatchPattern && annotation.hatchPattern !== 'none') {
          buildCloudPolylinePath(ctx, annotation.points, true, boogVrijeWolk(annotation));
          applyHatchFill(ctx, annotation);
        }
        ctx.strokeStyle = strokeColor;
        buildCloudPolylinePath(ctx, annotation.points, true, boogVrijeWolk(annotation));
        ctx.stroke();
      }
      break;

    case 'comment': {
      // Draw comment icon using proper vector icon rendering
      const cSize = annotation.width || 24;
      const iconCX = annotation.x + cSize / 2;
      const iconCY = annotation.y + cSize / 2;

      // Draw leader triangle from icon to popup
      if (annotation.popupOpen && annotation._popupFocused) {
        const popX = annotation.popupX !== undefined ? annotation.popupX : annotation.x + 30;
        const popY = annotation.popupY !== undefined ? annotation.popupY : annotation.y;

        const doc = getActiveDocument();
        const scl = (doc ? schermSchaal(doc) : 1) || 1;
        // De popup is een rechtop staand schermvenster met zijn linkerbovenhoek
        // op (popupX, popupY). Bij een gedraaide weergave (#200) ligt dat vak in
        // de paginaruimte anders: via de weergave terugrekenen.
        let popBox = { x: popX, y: popY, width: 230 / scl, height: 150 / scl };
        if (weergaveRotatieVan(doc)) {
          const hoek = paginaNaarWeergave(annotation.page, popX, popY, doc);
          popBox = weergaveRectNaarPagina(annotation.page, { x: hoek.x, y: hoek.y, width: popBox.width, height: popBox.height }, doc);
        }
        const popW = popBox.width;
        const popH = popBox.height;

        // Popup center
        const cx = popBox.x + popW / 2;
        const cy = popBox.y + popH / 2;

        // Direction from popup center to icon
        const dx = iconCX - cx;
        const dy = iconCY - cy;

        // Line-rect intersection: find where line from center to icon hits popup edge
        const sx = dx !== 0 ? (popW / 2) / Math.abs(dx) : Infinity;
        const sy = dy !== 0 ? (popH / 2) / Math.abs(dy) : Infinity;
        const s = Math.min(sx, sy);
        if (s >= 1) break; // icon is inside popup, skip leader

        const edgeX = cx + dx * s;
        const edgeY = cy + dy * s;

        // Distance from icon to edge
        const eDx = edgeX - iconCX;
        const eDy = edgeY - iconCY;
        const edgeDist = Math.sqrt(eDx * eDx + eDy * eDy);
        if (edgeDist < cSize * 0.5) break; // too close

        // Unit direction from icon toward popup center
        const udx = eDx / edgeDist;
        const udy = eDy / edgeDist;

        // Target point: 15px past the edge into the popup interior
        const inset = 15 / scl;
        const tgtX = edgeX + udx * inset;
        const tgtY = edgeY + udy * inset;

        // Perpendicular spread (always same visual width)
        const perpX = -udy;
        const perpY = udx;
        const spread = 7 / scl;

        ctx.save();
        ctx.globalAlpha = 0.3;
        ctx.beginPath();
        ctx.moveTo(iconCX, iconCY);
        ctx.lineTo(tgtX + perpX * spread, tgtY + perpY * spread);
        ctx.lineTo(tgtX - perpX * spread, tgtY - perpY * spread);
        ctx.closePath();
        ctx.fillStyle = fillColor || '#FFFF00';
        ctx.fill();
        ctx.restore();
      }

      if (_uitBestand) {
        tekenOpgeslagen(ctx, _uitBestand, thinLw);
        break;
      }

      ctx.save();
      ctx.globalAlpha = baseOpacity;

      if (annotation.rotation || annotation.flipX || annotation.flipY) {
        const cCenterX = iconCX;
        const cCenterY = iconCY;
        ctx.translate(cCenterX, cCenterY);
        if (annotation.rotation) ctx.rotate(annotation.rotation * Math.PI / 180);
        if (annotation.flipX || annotation.flipY) ctx.scale(annotation.flipX ? -1 : 1, annotation.flipY ? -1 : 1);
        ctx.translate(-cCenterX, -cCenterY);
      }

      drawCommentIcon(ctx, annotation.icon, annotation.x, annotation.y, cSize, fillColor || '#FFFF00');

      ctx.restore();
      break;
    }

    case 'fileAttachment':
      // Bijlage-annotatie (#376): het pictogram, zoals in de appearance.
      ctx.save();
      ctx.globalAlpha = annotation.opacity ?? 1;
      tekenBijlageIcoon(ctx, annotation);
      ctx.restore();
      break;

    case 'count': {
      const cx = annotation.x, cy = annotation.y;
      const col = annotation.color || annotation.strokeColor || '#e11d48';
      // Grootte van de groep (#1235): 1 = de gewone maat.
      const telMaat = telSchaal(annotation);
      ctx.save();
      ctx.globalAlpha = annotation.opacity ?? 1;
      if (annotation.markerStyle === 'symbol' && annotation.symbolId) {
        const tpl = getTemplate(annotation.symbolId);
        if (tpl && typeof tpl.draw === 'function') {
          const s = 22 * telMaat;
          ctx.translate(cx - s / 2, cy - s / 2);
          ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
          try { tpl.draw(ctx, { width: s, height: s, color: col }, {}); } catch (_) { /* symbol draw signature mismatch */ }
        } else {
          ctx.beginPath(); ctx.arc(cx, cy, 9 * telMaat, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
        }
      } else {
        const r = 9 * telMaat;
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = col; ctx.fill();
        ctx.lineWidth = 1.5 * telMaat; ctx.strokeStyle = '#ffffff'; ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = `bold ${Math.round(r * 1.3)}px sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(annotation.number ?? ''), cx, cy);
      }
      ctx.restore();
      break;
    }

    case 'text': {
      const txtRawFamily = annotation.fontFamily || 'Arial';
      // camelCase-expanded fallback chain — see comment in shapes.js drawTextboxContent.
      const _txtCssQuote = s => `"${s.replace(/"/g, '\\"')}"`;
      const _txtExpanded = txtRawFamily.replace(/([a-z])([A-Z])/g, '$1 $2');
      const _txtChain = [];
      if (_txtExpanded !== txtRawFamily) _txtChain.push(_txtCssQuote(_txtExpanded));
      _txtChain.push(/[\s"',]/.test(txtRawFamily) ? _txtCssQuote(txtRawFamily) : txtRawFamily);
      _txtChain.push('sans-serif');
      const txtFontFamily = _txtChain.join(', ');
      const txtFontStyle = (annotation.fontItalic ? 'italic ' : '') + (annotation.fontBold ? 'bold ' : '');
      const txtFontSize = annotation.fontSize || 16;
      ctx.fillStyle = annotation.color || '#000000';
      ctx.font = `${txtFontStyle}${txtFontSize}px ${txtFontFamily}`;
      // Base direction follows the first strong-directional character (dir="auto",
      // issue #61/#255) so Arabic/Hebrew keeps correct bidi ordering of mixed and
      // neutral characters. Alignment/anchor is left unchanged for this point-text.
      ctx.direction = isRTLText(annotation.text) ? 'rtl' : 'ltr';
      ctx.textAlign = annotation.textAlign || 'left';

      const lines = (annotation.text || '').split('\n');
      let txtY = annotation.y;
      for (let i = 0; i < lines.length; i++) {
        ctx.fillText(lines[i], annotation.x, txtY);
        if (annotation.fontUnderline) {
          const lineWidth = ctx.measureText(lines[i]).width;
          let underlineX = annotation.x;
          if (annotation.textAlign === 'center') underlineX -= lineWidth / 2;
          else if (annotation.textAlign === 'right') underlineX -= lineWidth;
          ctx.beginPath();
          ctx.moveTo(underlineX, txtY + 2);
          ctx.lineTo(underlineX + lineWidth, txtY + 2);
          ctx.strokeStyle = annotation.color || '#000000';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        txtY += txtFontSize * 1.3;
      }
      ctx.textAlign = 'left';
      ctx.direction = 'ltr'; // Reset base direction for subsequent draws
      break;
    }

    case 'textbox':
      // Draw text box with border and optional fill
      const tbWidth = annotation.width || 150;
      const tbHeight = annotation.height || 50;
      const tbLineWidth = thinLw(annotation.lineWidth !== undefined ? annotation.lineWidth : 1);
      const tbBorderStyle = annotation.borderStyle || 'solid';

      ctx.save();
      if (annotation.rotation || annotation.flipX || annotation.flipY) {
        const tbCenterX = annotation.x + tbWidth / 2;
        const tbCenterY = annotation.y + tbHeight / 2;
        ctx.translate(tbCenterX, tbCenterY);
        if (annotation.rotation) ctx.rotate(annotation.rotation * Math.PI / 180);
        if (annotation.flipX || annotation.flipY) ctx.scale(annotation.flipX ? -1 : 1, annotation.flipY ? -1 : 1);
        ctx.translate(-tbCenterX, -tbCenterY);
      }

      // Draw fill (wolkrand-annotaties vullen het scallop-pad i.p.v. de rect)
      const tbPuff = cloudPuffSize(annotation);
      if (hasFill(annotation.fillColor)) {
        ctx.fillStyle = annFill;
        if (annotation.borderEffect === 'cloudy') {
          buildCloudPath(ctx, annotation.x, annotation.y, tbWidth, tbHeight, tbPuff);
          ctx.fill();
        } else if (vormVan(annotation) !== 'rect') {
          bouwVakPad(ctx, annotation.x, annotation.y, tbWidth, tbHeight, vormVan(annotation));
          ctx.fill();
        } else {
          ctx.fillRect(annotation.x, annotation.y, tbWidth, tbHeight);
        }
      }

      // Draw border with style
      if (tbLineWidth > 0 && annHasStroke) {
        ctx.strokeStyle = rawStrokeColor || strokeColor;
        ctx.lineWidth = tbLineWidth;
        applyBorderStyle(ctx, tbBorderStyle);
        if (annotation.borderEffect === 'cloudy') {
          buildCloudPath(ctx, annotation.x, annotation.y, tbWidth, tbHeight, tbPuff);
          ctx.stroke();
        } else if (vormVan(annotation) !== 'rect') {
          bouwVakPad(ctx, annotation.x, annotation.y, tbWidth, tbHeight, vormVan(annotation));
          ctx.stroke();
        } else {
          ctx.strokeRect(annotation.x, annotation.y, tbWidth, tbHeight);
        }
        ctx.setLineDash([]);
      }

      // Allow text to overflow slightly beyond textbox bounds
      // (other PDF viewers show overflow text; hard clipping hides words at edges).
      // Een typemachine-tekst knipt niet: zie tekstvakKnipvlak.
      const tbKnip = tekstvakKnipvlak(annotation, tbWidth, tbHeight);
      if (tbKnip) {
        ctx.beginPath();
        ctx.rect(tbKnip.x, tbKnip.y, tbKnip.width, tbKnip.height);
        ctx.clip();
      }

      // Draw text content
      if (!tekstInEditor(annotation)) drawTextboxContent(ctx, annotation);
      ctx.restore();

      drawLinkedLeaders();
      break;

    case 'callout':
      drawLinkedLeaders();
      // Draw callout annotation (text box with two-segment leader line)
      const coWidth = annotation.width || 150;
      const coHeight = annotation.height || 50;
      const coLineWidth = thinLw(annotation.lineWidth !== undefined ? annotation.lineWidth : 1);
      const coBorderStyle = annotation.borderStyle || 'solid';

      // Set stroke style for leader line and border
      ctx.strokeStyle = rawStrokeColor || strokeColor;
      ctx.lineWidth = coLineWidth > 0 ? coLineWidth : 1;
      applyBorderStyle(ctx, coBorderStyle);

      // Arrow tip position
      const arrowX = annotation.arrowX !== undefined ? annotation.arrowX : annotation.x - 60;
      const arrowY = annotation.arrowY !== undefined ? annotation.arrowY : annotation.y + coHeight;

      // Knee point
      const kneeX = annotation.kneeX !== undefined ? annotation.kneeX : annotation.x - 30;
      const kneeY = annotation.kneeY !== undefined ? annotation.kneeY : annotation.y + coHeight / 2;

      // Arm origin (connection point on text box edge)
      let armOriginX, armOriginY;
      if (annotation.armOriginX !== undefined && annotation.armOriginY !== undefined) {
        armOriginX = annotation.armOriginX;
        armOriginY = annotation.armOriginY;
      } else {
        if (arrowX < annotation.x + coWidth / 2) {
          armOriginX = annotation.x;
        } else {
          armOriginX = annotation.x + coWidth;
        }
        armOriginY = kneeY;
      }

      // Draw the leader line (not rotated - arrow stays in place).
      // 'curved' leader = vloeiende Catmull-Rom-spline door
      // [armOrigin, knee, arrowTip] i.p.v. twee rechte segmenten (ronde aanhaallijn).
      // Koppen (#612): End op de punt, Start waar de lijn het tekstvak
      // verlaat, beide op headSize (callout-koppen.js, ook voor de saver).
      const coCurved = annotation.leaderStyle === 'curved';
      const coKoppen = koppenVan(annotation);
      const coHol = annotation.headFill === false;
      const coLeider = calloutLeiderKoppen({
        arm: { x: armOriginX, y: armOriginY }, knie: { x: kneeX, y: kneeY }, tip: { x: arrowX, y: arrowY },
        startHead: coKoppen.startHead, endHead: coKoppen.endHead, headSize: coKoppen.headSize,
        lineWidth: ctx.lineWidth, hol: coHol, gebogen: coCurved,
      });
      ctx.beginPath();
      if (coCurved) {
        const coSegs = catmullRomToBezier(coLeider.lijn);
        ctx.moveTo(armOriginX, armOriginY);
        for (const s of coSegs) {
          ctx.bezierCurveTo(s.c1x, s.c1y, s.c2x, s.c2y, s.x1, s.y1);
        }
      } else {
        const [coL0, coL1, coL2] = coLeider.lijn;
        ctx.moveTo(coL0.x, coL0.y);
        ctx.lineTo(coL1.x, coL1.y);
        ctx.lineTo(coL2.x, coL2.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = rawStrokeColor || strokeColor;
      for (const kop of [coLeider.eind, coLeider.begin]) {
        if (kop) drawArrowheadOnCanvas(ctx, kop.x, kop.y, kop.hoek, coKoppen.headSize, kop.stijl, { hol: coHol });
      }
      // Only the line got a new course: the box stays as the file has it (#1637).
      if (_uitBestand) {
        tekenOpgeslagen(ctx, _uitBestand, thinLw);
        break;
      }

      ctx.save();
      if (annotation.rotation || annotation.flipX || annotation.flipY) {
        const coCenterX = annotation.x + coWidth / 2;
        const coCenterY = annotation.y + coHeight / 2;
        ctx.translate(coCenterX, coCenterY);
        if (annotation.rotation) ctx.rotate(annotation.rotation * Math.PI / 180);
        if (annotation.flipX || annotation.flipY) ctx.scale(annotation.flipX ? -1 : 1, annotation.flipY ? -1 : 1);
        ctx.translate(-coCenterX, -coCenterY);
      }

      // Draw fill (wolkrand-callouts vullen het scallop-pad i.p.v. de rect)
      const coPuff = cloudPuffSize(annotation);
      if (hasFill(annotation.fillColor)) {
        ctx.fillStyle = annFill;
        if (annotation.borderEffect === 'cloudy') {
          buildCloudPath(ctx, annotation.x, annotation.y, coWidth, coHeight, coPuff);
          ctx.fill();
        } else {
          bouwVakPad(ctx, annotation.x, annotation.y, coWidth, coHeight, vormVan(annotation));
          ctx.fill();
        }
      }

      // Draw border with style
      if (coLineWidth > 0 && annHasStroke) {
        ctx.strokeStyle = rawStrokeColor || strokeColor;
        ctx.lineWidth = coLineWidth;
        applyBorderStyle(ctx, coBorderStyle);
        if (annotation.borderEffect === 'cloudy') {
          buildCloudPath(ctx, annotation.x, annotation.y, coWidth, coHeight, coPuff);
          ctx.stroke();
        } else {
          bouwVakPad(ctx, annotation.x, annotation.y, coWidth, coHeight, vormVan(annotation));
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }

      // Draw text content
      if (!tekstInEditor(annotation)) drawTextboxContent(ctx, annotation);
      ctx.restore();
      break;

    // Vectorknipsel: in het bestand vector, op het scherm raster — net als de
    // paginaweergave zelf. bitmapVoor levert het scherpste niveau dat er nu is
    // en vraagt op de achtergrond een scherper niveau aan.
    case 'vectorSnippet': {
      const vpz = window.__pdfViewport;
      const zoom = (vpz && vpz.active)
        ? vpz.zoom
        : (schermSchaal(getActiveDocument()) || 1);
      // Afdruk of export: het beeld komt uit bereidKnipselsVoorUitvoer, nooit
      // uit de schermcache, en ontbreekt het, dan stopt de uitvoer in plaats
      // van het lege kader af te drukken (#511).
      const uitvoer = !laag('schermlijndikte');
      const bmp = snippetBitmaps ? snippetBitmaps.get(annotation) : (uitvoer ? null : bitmapVoor(annotation, zoom));
      if ((snippetBitmaps || uitvoer) && !bmp) {
        const fout = new Error('Vectorknipsel ontbreekt in uitvoer');
        fout.code = KNIPSEL_UITVOER_FOUT;
        throw fout;
      }
      ctx.save();
      const kcx = annotation.x + annotation.width / 2;
      const kcy = annotation.y + annotation.height / 2;
      ctx.translate(kcx, kcy);
      if (annotation.rotation) ctx.rotate((annotation.rotation || 0) * Math.PI / 180);
      ctx.translate(-kcx, -kcy);
      if (annotation.opacity !== undefined) ctx.globalAlpha = annotation.opacity;
      if (bmp) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        // Lijnwerk in één kleur (#1024); tekenSchermPreview kleurt ook de detailtegels.
        if (snippetBitmaps || uitvoer) ctx.drawImage(annotation.lijnKleur ? gekleurdeTegel(bmp, annotation.lijnKleur) : bmp, annotation.x, annotation.y, annotation.width, annotation.height);
        else tekenSchermPreview(ctx, annotation, bmp);
      } else {
        // Nog geen tegel: een kader met de herkomst, zodat je ziet dat er iets
        // staat en waar het vandaan komt.
        const eenheid = 1 / (zoom || 1);
        ctx.strokeStyle = '#1565c0';
        ctx.fillStyle = 'rgba(21, 101, 192, 0.06)';
        ctx.lineWidth = 1 * eenheid;
        ctx.setLineDash([5 * eenheid, 3 * eenheid]);
        ctx.fillRect(annotation.x, annotation.y, annotation.width, annotation.height);
        ctx.strokeRect(annotation.x, annotation.y, annotation.width, annotation.height);
        ctx.setLineDash([]);
        if (annotation.srcLabel) {
          ctx.fillStyle = '#1565c0';
          ctx.font = `${11 * eenheid}px sans-serif`;
          ctx.fillText(annotation.srcLabel, annotation.x + 4 * eenheid, annotation.y + 14 * eenheid);
        }
      }
      ctx.restore();
      break;
    }

    case 'image':
      // Draw image with rotation and flip
      const img = imageCache.get(annotation.imageId) || beeldUitImageData(annotation);
      // An image that is still loading: redraw once it is ready, otherwise
      // the "Loading..." placeholder stays until the next redraw.
      if (img && !img.complete && !img._redrawOnLoad) {
        img._redrawOnLoad = true;
        img.addEventListener('load', () => { try { hertekenActieveWeergave(); } catch (_) {} }, { once: true });
      }
      if (img && img.complete) {
        ctx.save();

        // Move to center of image for rotation and flip
        const centerX = annotation.x + annotation.width / 2;
        const centerY = annotation.y + annotation.height / 2;
        ctx.translate(centerX, centerY);
        ctx.rotate((annotation.rotation || 0) * Math.PI / 180);

        // Apply flip transformations
        const scaleX = annotation.flipX ? -1 : 1;
        const scaleY = annotation.flipY ? -1 : 1;
        ctx.scale(scaleX, scaleY);

        // High-quality image scaling. Canvas defaults to
        // imageSmoothingQuality='low' (cheap bilinear) which produces a
        // visibly grainy/blurry result when source ≠ destination — and
        // for image annotations the destination is almost ALWAYS scaled
        // (zoom + DPR + initial 1500px cap). 'high' uses a much better
        // resampler (Lanczos-ish on Chromium) at negligible cost for
        // single-shot drawImage in the annotation layer.
        const prevSmooth = ctx.imageSmoothingEnabled;
        const prevQuality = ctx.imageSmoothingQuality;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        // Non-destructive Word-style adjustments (grayscale / brightness /
        // contrast). Stored on the annotation, applied here via the canvas
        // `filter` property. brightness/contrast are 0-2 (1 = neutral);
        // grayscale is a boolean. Composed into a single filter string.
        const _imgFilters = imageFilterString(annotation);
        const _prevFilter = ctx.filter;
        if (_imgFilters) ctx.filter = _imgFilters;

        // Draw the image centered at origin, combining two independent
        // features: a compare-overlay colour tint (multiply, alpha-preserving —
        // see getTintedImage) AND non-destructive crop (#212). cropLeft/Top/
        // Right/Bottom are fractions 0-1 of the SOURCE trimmed per side; the
        // remaining source window maps onto the full annotation rect.
        const imgTint = annotation.tintColor;
        const imgSrc = (imgTint && imgTint !== 'none') ? getTintedImage(img, imgTint) : img;
        const cropL = Math.max(0, Math.min(0.95, annotation.cropLeft || 0));
        const cropT = Math.max(0, Math.min(0.95, annotation.cropTop || 0));
        const cropR = Math.max(0, Math.min(0.95, annotation.cropRight || 0));
        const cropB = Math.max(0, Math.min(0.95, annotation.cropBottom || 0));
        const cropW = 1 - cropL - cropR;
        const cropH = 1 - cropT - cropB;
        // getTintedImage returns a canvas (uses .width); a raw image uses
        // .naturalWidth — support both so crop works with and without tint.
        const srcW = imgSrc.naturalWidth || imgSrc.width || 0;
        const srcH = imgSrc.naturalHeight || imgSrc.height || 0;
        if (laag('bewerkhulp') && activeCropAnnotation() === annotation && srcW > 0 && srcH > 0) {
          // Bijsnij-modus: de VOLLEDIGE bron tekenen op het vak waar hij
          // hoort, zodat de weggesneden rand (gedimd door de overlay)
          // zichtbaar blijft en een greep weer naar buiten kan. De
          // rechthoek is het venster op dat vak (zie crop-geometrie.js).
          const vak = cropVolledigVak(
            { x: annotation.x, y: annotation.y, width: annotation.width, height: annotation.height },
            cropFracties(annotation),
          );
          const cxA = annotation.x + annotation.width / 2;
          const cyA = annotation.y + annotation.height / 2;
          ctx.drawImage(imgSrc, vak.x - cxA, vak.y - cyA, vak.w, vak.h);
        } else if ((cropL || cropT || cropR || cropB) && cropW > 0 && cropH > 0 && srcW > 0 && srcH > 0) {
          ctx.drawImage(imgSrc,
            srcW * cropL, srcH * cropT, srcW * cropW, srcH * cropH,
            -annotation.width / 2, -annotation.height / 2, annotation.width, annotation.height);
        } else {
          ctx.drawImage(imgSrc, -annotation.width / 2, -annotation.height / 2, annotation.width, annotation.height);
        }

        ctx.imageSmoothingEnabled = prevSmooth;
        ctx.imageSmoothingQuality = prevQuality;
        if (_imgFilters) ctx.filter = _prevFilter;

        ctx.restore();
      } else {
        // Draw placeholder while loading
        ctx.fillStyle = '#f0f0f0';
        ctx.fillRect(annotation.x, annotation.y, annotation.width, annotation.height);
        ctx.strokeStyle = '#ccc';
        ctx.strokeRect(annotation.x, annotation.y, annotation.width, annotation.height);
        ctx.fillStyle = '#999';
        ctx.font = '12px Arial';
        ctx.textAlign = 'center';
        ctx.fillText('Loading...', annotation.x + annotation.width/2, annotation.y + annotation.height/2);
        ctx.textAlign = 'left';
      }
      break;

    case 'textHighlight':
      // Text highlights multiply with the page: the dedicated CSS layer in
      // single-page view, or page-aware compositing in continuous view.
      // Drawing at full alpha gives the cleanest multiply result.
      ctx.fillStyle = fillColor;
      ctx.globalAlpha = 1;
      if (Array.isArray(annotation.quads) && annotation.quads.length > 0) {
        // Schuine tekst (#927): gedraaide quads [begin-boven, eind-boven,
        // begin-onder, eind-onder] die de tekst volgen.
        for (const q of annotation.quads) {
          if (!Array.isArray(q) || q.length < 4) continue;
          ctx.beginPath();
          ctx.moveTo(q[0].x, q[0].y);
          ctx.lineTo(q[1].x, q[1].y);
          ctx.lineTo(q[3].x, q[3].y);
          ctx.lineTo(q[2].x, q[2].y);
          ctx.closePath();
          ctx.fill();
        }
      } else if (annotation.rects && annotation.rects.length > 0) {
        annotation.rects.forEach(rect => {
          ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
        });
      } else {
        ctx.fillRect(annotation.x, annotation.y, annotation.width, annotation.height);
      }
      break;

    case 'textStrikethrough': {
      // Doorhaallijn door het midden van elk tekstvak; bij verticale tekst
      // (textDir 90/270) langs de tekst. De doorhaling van een vervanging
      // (#508) krijgt de kleur van haar invoegteken, zoals ze ook opgeslagen
      // wordt; een weergavetint gaat voor.
      const ouderKleur = _evHalftone?.color ? null
        : replaceStrikeColor(annotation, getActiveDocument()?.annotations);
      ctx.strokeStyle = ouderKleur || strokeColor;
      ctx.lineWidth = thinLw(annotation.lineWidth ?? 1);
      ctx.lineCap = 'round';
      drawMarkupLines(ctx, annotation);
      break;
    }

    case 'caret':
      // Invoegteken (#508): dezelfde vorm als zijn appearance in de PDF.
      drawCaret(ctx, annotation, fillColor);
      break;

    case 'textUnderline':
    case 'textSquiggly':
      // Onderstreping of kronkellijn langs de onderkant van de tekst in de
      // leesrichting (textDir), op dezelfde lijn als de opgeslagen
      // appearance (#564): bij verticale tekst langs de kolom. De kronkellijn
      // krijgt ronde hoeken, zoals in de appearance.
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = thinLw(annotation.lineWidth ?? 1);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      drawMarkupLines(ctx, annotation);
      break;

    case 'stamp': {
      // Dynamic stamp (#629): drawn from its template and field values.
      if (annotation.dynamicStamp) {
        drawDynamicStamp(ctx, annotation, { onImageLoad: hertekenActieveWeergave });
        break;
      }
      // Render stamp - image or text-based
      // Always prefer global imageCache (plain Map, no Proxy) for reliable .complete checks.
      // SolidJS createMutable can wrap _cachedImg in a Proxy, breaking HTMLImageElement checks.
      let stampImg = annotation.imageId ? imageCache.get(annotation.imageId) : null;
      if (!stampImg && annotation._cachedImg) {
        // Unwrap potential SolidJS proxy by reading src and re-fetching from cache
        const raw = annotation._cachedImg;
        if (raw instanceof HTMLImageElement) stampImg = raw;
      }
      // Bitmap not in the cache (yet), but the image data is on the
      // annotation (an image stamp, #749): decode it from there.
      if (!stampImg) stampImg = beeldUitImageData(annotation);
      // An image that is still decoding (just loaded from a PDF): redraw once it
      // is ready, otherwise the stamp stays invisible until the next redraw.
      if (stampImg && !stampImg.complete && !stampImg._redrawOnLoad) {
        stampImg._redrawOnLoad = true;
        stampImg.addEventListener('load', () => { try { hertekenActieveWeergave(); } catch (_) {} }, { once: true });
      }
      if (stampImg && stampImg.complete) {
        ctx.save();
        const cx = annotation.x + annotation.width / 2;
        const cy = annotation.y + annotation.height / 2;
        ctx.translate(cx, cy);
        ctx.rotate((annotation.rotation || 0) * Math.PI / 180);
        if (annotation.flipX || annotation.flipY) ctx.scale(annotation.flipX ? -1 : 1, annotation.flipY ? -1 : 1);
        ctx.drawImage(stampImg, -annotation.width / 2, -annotation.height / 2, annotation.width, annotation.height);
        ctx.restore();
      } else if (annotation.stampText) {
        // Text-based stamp
        ctx.save();
        const cx = annotation.x + annotation.width / 2;
        const cy = annotation.y + annotation.height / 2;
        ctx.translate(cx, cy);
        ctx.rotate((annotation.rotation || 0) * Math.PI / 180);
        if (annotation.flipX || annotation.flipY) ctx.scale(annotation.flipX ? -1 : 1, annotation.flipY ? -1 : 1);

        const color = annotation.stampColor || annotation.color || '#ef4444';
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        // Rounded corners, like the appearance the saver writes.
        ctx.beginPath();
        ctx.roundRect(-annotation.width / 2, -annotation.height / 2, annotation.width, annotation.height,
          Math.min(annotation.width, annotation.height) * 0.15);
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.font = `bold ${Math.min(annotation.height * 0.5, 24)}px Arial`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(annotation.stampText, 0, 0);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.restore();
      } else if (annotation.stampSvg) {
        // SVG fallback: rasterize on-the-fly when imageId is not yet in cache.
        // External <image href=URL> references must be inlined first so the
        // SVG-as-img security context doesn't show a broken-image placeholder
        // (e.g. NEN 1414 symbols).
        (async () => {
          let svgStr = annotation.stampSvg;
          if (/<image\b[^>]*\bhref=/i.test(svgStr)) {
            const hrefRegex = /(<image\b[^>]*\b(?:xlink:href|href)=)(["'])([^"']+)\2/gi;
            const matches = [...svgStr.matchAll(hrefRegex)];
            for (const m of matches) {
              const u = m[3];
              if (u.startsWith('data:')) continue;
              try {
                const res = await fetch(u);
                const b = await res.blob();
                const dataUrl = await new Promise((res2, rej) => {
                  const r = new FileReader();
                  r.onload = () => res2(r.result);
                  r.onerror = rej;
                  r.readAsDataURL(b);
                });
                svgStr = svgStr.replace(m[0], m[1] + m[2] + dataUrl + m[2]);
              } catch (_) {}
            }
          }
          const blob = new Blob([svgStr], { type: 'image/svg+xml' });
          const url = URL.createObjectURL(blob);
          const fallbackImg = new Image();
          fallbackImg.onload = () => {
            URL.revokeObjectURL(url);
            const cacheId = annotation.imageId || ('stamp_svg_' + annotation.id);
            imageCache.set(cacheId, fallbackImg);
            if (!annotation.imageId) annotation.imageId = cacheId;
            annotation._cachedImg = fallbackImg;
            redrawAnnotations();
          };
          fallbackImg.onerror = () => URL.revokeObjectURL(url);
          fallbackImg.src = url;
        })();
      }
      break;
    }

    case 'signature': {
      // Render signature image
      const sigImg = annotation.imageId ? imageCache.get(annotation.imageId) : null;
      if (sigImg && sigImg.complete) {
        ctx.save();
        const cx = annotation.x + annotation.width / 2;
        const cy = annotation.y + annotation.height / 2;
        ctx.translate(cx, cy);
        ctx.rotate((annotation.rotation || 0) * Math.PI / 180);
        if (annotation.flipX || annotation.flipY) ctx.scale(annotation.flipX ? -1 : 1, annotation.flipY ? -1 : 1);
        ctx.drawImage(sigImg, -annotation.width / 2, -annotation.height / 2, annotation.width, annotation.height);
        ctx.restore();
      } else {
        ctx.fillStyle = '#f0f0f0';
        ctx.fillRect(annotation.x, annotation.y, annotation.width, annotation.height);
        ctx.strokeStyle = '#999';
        ctx.setLineDash([4, 2]);
        ctx.strokeRect(annotation.x, annotation.y, annotation.width, annotation.height);
        ctx.setLineDash([]);
        ctx.fillStyle = '#999';
        ctx.font = '11px Arial';
        ctx.textAlign = 'center';
        ctx.fillText('Signature', annotation.x + annotation.width / 2, annotation.y + annotation.height / 2 + 4);
        ctx.textAlign = 'left';
      }
      break;
    }

    case 'wall': {
      // Plan-view wall segment with material hatch + mitred corner joins
      // (see rendering/walls.js). Needs sibling walls for the joins.
      const _wallDoc = getActiveDocument();
      ctx.lineWidth = thinLw(annotation.lineWidth ?? 0.7);
      drawWall(ctx, annotation, _wallDoc ? _wallDoc.annotations : []);
      break;
    }

    case 'parametricSymbol': {
      // Parametric symbol — driven by a template + params
      const template = getTemplate(annotation.symbolId);
      if (!template) {
        // Unknown symbol: draw a placeholder bbox
        ctx.save();
        ctx.strokeStyle = strokeColor;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(annotation.x, annotation.y, annotation.width, annotation.height);
        ctx.setLineDash([]);
        ctx.fillStyle = strokeColor;
        ctx.font = '10px Arial';
        ctx.textAlign = 'center';
        ctx.fillText('? ' + (annotation.symbolId || ''), annotation.x + annotation.width / 2, annotation.y + annotation.height / 2);
        ctx.textAlign = 'left';
        ctx.restore();
        break;
      }
      // Een ruimtetag toont naam, nummer en oppervlakte van zijn ruimte
      // (ruimte-koppeling.js); andere symbolen hun eigen params.
      const cmds = template.render(tagWeergaveParams(annotation, getActiveDocument()?.annotations) || {}, {
        x: annotation.x, y: annotation.y, width: annotation.width, height: annotation.height
      }) || [];
      ctx.save();
      // Apply rotation around centre (consistent with stamp/signature)
      const cx = annotation.x + annotation.width / 2;
      const cy = annotation.y + annotation.height / 2;
      const rot = (annotation.rotation || 0) * Math.PI / 180;
      if (rot) {
        ctx.translate(cx, cy);
        ctx.rotate(rot);
        ctx.translate(-cx, -cy);
      }
      // Lijndikte: eigen waarde of geërfd uit het tekeningtype (regelset).
      const basisLw = effectiveDraftingLineWidth(annotation);
      const lw = thinLw(basisLw);
      // Per opdracht: een vaste `lineWidth`, of `lineWidthFactor` als fractie
      // van de symbooldikte (kozijn: doorsnede vol, glas en draaicirkel dun).
      const cmdLw = (c) => {
        if (c.lineWidth != null) return c.lineWidth;          // vaste dikte, zoals altijd
        if (!(c.lineWidthFactor > 0)) return lw;
        return thinLw(symboolOpdrachtLijndikte(c, basisLw));
      };
      ctx.lineWidth = lw;
      ctx.strokeStyle = strokeColor;
      ctx.fillStyle = strokeColor;
      // Bij selectie kleuren de bewerkbare GETAL-labels blauw (klik opent de
      // inline invoer). De rects komen uit template.editableLabels in
      // ONgeroteerde coördinaten — hetzelfde frame als de cmds hier (de
      // rotatie zit al op de ctx), dus een simpele bevat-test volstaat.
      let hotLabelRects = null;
      if (inlineNumberHighlight(annotation)
          && typeof template.editableLabels === 'function') {
        try {
          hotLabelRects = (template.editableLabels(annotation.params || {}, annotation) || [])
            .filter(l => l?.rect && labelHasNumericField(template, l))
            .map(l => l.rect);
        } catch (_) { hotLabelRects = null; }
      }
      const inHotLabel = (x, y) => !!hotLabelRects && hotLabelRects.some(r =>
        x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height);
      for (const c of cmds) {
        if (!c) continue;
        switch (c.kind) {
          case 'line': {
            ctx.save();
            ctx.lineWidth = cmdLw(c);
            if (Array.isArray(c.dash)) ctx.setLineDash(c.dash);
            ctx.beginPath();
            ctx.moveTo(c.x1, c.y1);
            ctx.lineTo(c.x2, c.y2);
            ctx.stroke();
            ctx.restore();
            break;
          }
          case 'arc': {
            ctx.save();
            ctx.lineWidth = cmdLw(c);
            if (Array.isArray(c.dash)) ctx.setLineDash(c.dash);
            ctx.beginPath();
            ctx.arc(c.cx, c.cy, c.r, c.a0, c.a1, !!c.ccw);
            ctx.stroke();
            ctx.restore();
            break;
          }
          case 'circle': {
            ctx.save();
            // Per-cmd dikte (fijnwerk zoals het diameterteken van de
            // wapeningskorf); zonder eigen waarde geldt de annotatie-dikte.
            ctx.lineWidth = cmdLw(c);
            ctx.beginPath();
            ctx.arc(c.cx, c.cy, c.r, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
            break;
          }
          case 'polyline': {
            if (!Array.isArray(c.points) || c.points.length < 2) break;
            ctx.save();
            ctx.lineWidth = cmdLw(c);
            if (Array.isArray(c.dash)) ctx.setLineDash(c.dash);
            ctx.beginPath();
            ctx.moveTo(c.points[0].x, c.points[0].y);
            for (let i = 1; i < c.points.length; i++) ctx.lineTo(c.points[i].x, c.points[i].y);
            if (c.close) ctx.closePath();
            if (c.fill) {
              // fill may be `true` (symbol colour) or a CSS colour string.
              if (typeof c.fill === 'string') ctx.fillStyle = c.fill;
              ctx.fill();
            }
            ctx.stroke();
            ctx.restore();
            break;
          }
          case 'hatch': {
            // Pattern-hatched region: loops[0] = outer contour, loops 1..n =
            // holes (evenodd). Pattern ids come from the hatch catalog.
            // MATERIAL hatches are PAPER-FIXED: constant pitch on paper
            // (NEN drafting practice), independent of the region scale —
            // `scale` 100 = the standard pattern pitch, lower = denser.
            if (!Array.isArray(c.loops) || c.loops.length === 0) break;
            applyHatchFillPolygon(
              ctx, c.loops[0], c.loops.slice(1),
              c.pattern, c.color || strokeColor, c.scale ?? 100, c.angle ?? 0
            );
            break;
          }
          case 'zigzag': {
            // Insulation fill for an arbitrary closed loop: solid bg +
            // 60° triangle-wave spanning the loop's height (same look as
            // insulation walls). Clipped to the loop.
            if (!Array.isArray(c.loop) || c.loop.length < 3) break;
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(c.loop[0].x, c.loop[0].y);
            for (let i = 1; i < c.loop.length; i++) ctx.lineTo(c.loop[i].x, c.loop[i].y);
            ctx.closePath();
            ctx.clip();
            let zx0 = Infinity, zy0 = Infinity, zx1 = -Infinity, zy1 = -Infinity;
            for (const p of c.loop) {
              if (p.x < zx0) zx0 = p.x; if (p.x > zx1) zx1 = p.x;
              if (p.y < zy0) zy0 = p.y; if (p.y > zy1) zy1 = p.y;
            }
            const zh = zy1 - zy0;
            if (c.bg) {
              ctx.fillStyle = c.bg;
              ctx.fill();
            }
            const amp = (zh / 2) * 0.92;
            const midY = (zy0 + zy1) / 2;
            const step = Math.max(zh / Math.tan(Math.PI / 3), 0.5);
            ctx.strokeStyle = c.color || strokeColor;
            ctx.lineWidth = Math.max(0.3, Math.min(0.6, zh * 0.012));
            ctx.beginPath();
            let zx = zx0 - step;
            let side = -1;
            ctx.moveTo(zx, midY + side * amp);
            while (zx < zx1 + step) {
              zx += step;
              side = -side;
              ctx.lineTo(zx, midY + side * amp);
            }
            ctx.stroke();
            ctx.restore();
            break;
          }
          case 'rings': {
            // Multiple closed loops as ONE path with an evenodd fill —
            // loops 2..n cut holes out of loop 1 (e.g. hollow-section walls
            // filled solid while the inside stays open).
            if (!Array.isArray(c.loops) || c.loops.length === 0) break;
            ctx.beginPath();
            for (const loop of c.loops) {
              if (!Array.isArray(loop) || loop.length < 3) continue;
              ctx.moveTo(loop[0].x, loop[0].y);
              for (let i = 1; i < loop.length; i++) ctx.lineTo(loop[i].x, loop[i].y);
              ctx.closePath();
            }
            if (c.fill) ctx.fill('evenodd');
            if (c.stroke !== false) ctx.stroke();
            break;
          }
          case 'text': {
            ctx.save();
            ctx.font = `${c.bold ? 'bold ' : ''}${c.size || 12}px Arial`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            if (inHotLabel(c.x, c.y)) ctx.fillStyle = EDITABLE_NUMBER_COLOR;
            ctx.fillText(c.text || '', c.x, c.y);
            ctx.textAlign = 'left';
            ctx.textBaseline = 'alphabetic';
            ctx.restore();
            break;
          }
        }
      }
      ctx.restore();
      break;
    }

    case 'stavenreeks': {
      // Wapeningsstaven-reeks: reekslijn + N schuine poten die elk in een
      // gevulde punt eindigen + label "N ⌀ D".
      //
      // ROTATIE-VEILIG: de volledige geometrie komt uit buildStavenreeks(),
      // dat alles afleidt uit startX/startY/endX/endY. Er wordt hier GEEN
      // ctx.rotate()/translate() toegepast en er is geen `rotation`-veld — een
      // schuine reeks ontstaat doordat de coördinaten schuin liggen. Dezelfde
      // functie voedt straks de PDF-appearance, zodat scherm en PDF niet uit
      // elkaar kunnen lopen.
      // Lijndikte + label-teksthoogte: eigen waarde of geërfd uit het
      // tekeningtype van het schaalgebied (drafting-rules.js).
      const lw = thinLw(effectiveDraftingLineWidth(annotation));
      const geom = buildStavenreeks(annotation, {
        // Alleen de puntstraal volgt de plaatselijke tekeningschaal.
        pxPerMm: stavenreeksPxPerMm(annotation),
        measureText: (text, size) => {
          ctx.save();
          ctx.font = `${size}px Arial`;
          const w = ctx.measureText(text).width;
          ctx.restore();
          return w;
        },
      });

      ctx.save();
      ctx.strokeStyle = strokeColor;
      ctx.fillStyle = strokeColor;
      ctx.lineWidth = lw;
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'miter';
      ctx.setLineDash([]);

      // Reekslijn + poten in één pad.
      ctx.beginPath();
      ctx.moveTo(geom.line.x1, geom.line.y1);
      ctx.lineTo(geom.line.x2, geom.line.y2);
      for (const leg of geom.legs) {
        ctx.moveTo(leg.x1, leg.y1);
        ctx.lineTo(leg.x2, leg.y2);
      }
      ctx.stroke();

      // Gevulde punten (staafposities); straal schaalt met de diameter.
      for (const dot of geom.dots) {
        ctx.beginPath();
        ctx.arc(dot.x, dot.y, dot.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Label "N ⌀ D", uitgelijnd langs de lijnrichting. Het diameterteken
      // wordt als VECTOR getekend (cirkel + schuine streep) — exact zoals in
      // de PDF-appearance, zodat scherm en PDF identiek zijn en er geen
      // font-afhankelijkheid voor U+2300 bestaat.
      const lbl = geom.label;
      ctx.save();
      ctx.translate(lbl.x, lbl.y);
      ctx.rotate(lbl.angle);
      ctx.font = `${lbl.fontSize}px Arial`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const x0 = lbl.align === 'right' ? -lbl.width : 0;
      // Bij selectie kleuren het AANTAL en de DIAMETER blauw: de klik-
      // affordance van de inline getalbewerking (klik opent het invoerveld).
      const srNumbersHot = inlineNumberHighlight(annotation);
      for (const part of lbl.parts) {
        if (part.kind === 'text') {
          if (srNumbersHot) {
            ctx.save();
            ctx.fillStyle = EDITABLE_NUMBER_COLOR;
            ctx.fillText(part.text, x0 + part.dx, 0);
            ctx.restore();
          } else {
            ctx.fillText(part.text, x0 + part.dx, 0);
          }
        } else {
          // Wapenings-diameterteken: cirkel + schuine streep + twee
          // vlaggetjes. De lijnstukken komen uit de GEDEELDE module
          // (diameterSignSegments via labelLayout), zodat het canvas en de
          // PDF-appearance exact hetzelfde symbool tekenen. Die segmenten
          // staan in een y-OMHOOG frame; het canvas heeft y omlaag, dus de
          // y-waarden worden gespiegeld.
          const r = lbl.signRadius;
          const cx = x0 + part.dx + part.w / 2;
          ctx.save();
          ctx.lineWidth = Math.max(0.4, lbl.fontSize * 0.07);
          ctx.strokeStyle = strokeColor;
          ctx.beginPath();
          ctx.arc(cx, 0, r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          for (const seg of (lbl.signSegments || [])) {
            ctx.moveTo(cx + seg.x1, -seg.y1);
            ctx.lineTo(cx + seg.x2, -seg.y2);
          }
          ctx.stroke();
          ctx.restore();
        }
      }
      ctx.restore();

      ctx.restore();
      break;
    }

    case 'betonbalk': {
      // Betonbalk in plattegrond: één lijnstuk-band met twee randlijnen,
      // eindkappen op vrije uiteinden, dunne hartlijn en optionele tag. De
      // volledige geometrie komt uit buildBetonbalk() — dezelfde bron als de
      // PDF-appearance. Aansluitingen op ANDERE balken (hoek-verstek / T)
      // worden per render opnieuw berekend uit de sibling-annotaties; de
      // doelbalk zelf wordt nooit gemuteerd.
      const _bbDoc = getActiveDocument();
      // Tijdens het tekenen doet het voorbeeld-lijnstuk (shape-preview) mee
      // als sibling, zodat een BESTAANDE balk zijn verstek/open-T al toont
      // vóór de tweede klik — anders ziet de gebruiker een rauwe overlap met
      // eindkap op het aansluitpunt die na het vastleggen ineens verspringt.
      const _bbAnns = _bbDoc ? (_bbDoc.annotations || []) : [];
      const _bbSibs = (laag('bewerkhulp') && state._previewJoinAnn && state._previewJoinAnn !== annotation)
        ? [..._bbAnns, state._previewJoinAnn]
        : _bbAnns;
      const bbGeom = buildBetonbalk(annotation, {
        ...betonbalkBuildOpts(annotation, _bbSibs),
        measureText: (text, size) => {
          ctx.save();
          ctx.font = `${size}px Arial`;
          const w = ctx.measureText(text).width;
          ctx.restore();
          return w;
        },
      });
      if (!bbGeom) break;
      drawBetonbalkGeom(ctx, bbGeom, {
        strokeColor,
        lineWidth: thinLw(effectiveDraftingLineWidth(annotation)),
        // Blauwe tag bij selectie: klik-affordance van de inline bewerking.
        tagColor: inlineNumberHighlight(annotation) ? EDITABLE_NUMBER_COLOR : null,
      });
      break;
    }

    case 'systeemraster': {
      // Systeemraster: contour gevuld met een geclipt platenraster. De
      // volledige geometrie komt uit buildSysteemraster() — dezelfde bron
      // als de PDF-appearance (schaalgebied-bewuste plaatmaat in mm).
      const srGeomG = buildSysteemraster(annotation, {
        ...systeemrasterBuildOpts(annotation),
        measureText: (text, size) => {
          ctx.save();
          ctx.font = `${size}px Arial`;
          const w = ctx.measureText(text).width;
          ctx.restore();
          return w;
        },
      });
      if (!srGeomG) break;
      // Sub-element-selectie en -hover (tweede klik binnen het component)
      // alléén tonen als dit de enige geselecteerde annotatie is — zelfde
      // regel als de blauwe inline-getallen.
      const srSubShow = inlineNumberHighlight(annotation);
      drawSysteemrasterGeom(ctx, srGeomG, {
        strokeColor,
        lineWidth: thinLw(annotation.lineWidth ?? 1),
        // Blauwe tag bij selectie: klik-affordance van de inline bewerking.
        tagColor: srSubShow ? EDITABLE_NUMBER_COLOR : null,
        selectedSub: srSubShow && annotation.selectedSub ? annotation.selectedSub : null,
        hoverSub: srSubShow && annotation._hoverSub ? annotation._hoverSub : null,
        // Component-in-cel: symboolbeeld uit de bibliotheek-cache (laadt
        // async; na het laden volgt automatisch een redraw).
        getSymbolImage: getSysteemSymbolImage,
      });
      break;
    }

    case 'measureDistance': {
      // Distance measurement line with label
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = thinLw(annotation.lineWidth ?? 1);
      applyBorderStyle(ctx, annotation.borderStyle);

      drawDimension(ctx, {
        startX: annotation.startX, startY: annotation.startY,
        endX: annotation.endX, endY: annotation.endY,
        leaderStartX: annotation.leaderStartX, leaderStartY: annotation.leaderStartY,
        leaderEndX: annotation.leaderEndX, leaderEndY: annotation.leaderEndY,
        startHead: annotation.startHead || 'openCircle',
        endHead: annotation.endHead || 'openCircle',
        headSize: annotation.headSize || 12,
        color: strokeColor,
        // dimShowUnit === false: alleen het getal (maat-label.js).
        measureText: annotation.measureShowLabel === false ? '' : maatlijnTekst(annotation.measureText, annotation.dimShowUnit),
        fontSize: annotation.fontSize,
        // User-dragged text position (offset from dimension-line midpoint)
        textOffsetX: annotation.textOffsetX || 0,
        textOffsetY: annotation.textOffsetY || 0,
        // Extension is the DEFAULT (NL drafting style): only explicitly
        // disabling it (dimExtension === false) turns it off.
        extension: annotation.dimExtension !== false,
        // Uitloop en hulplijnen in papiermillimeters (maatlijn-geometrie.js).
        dimLineOvershootMm: maatlijnVelden(annotation).dimLineOvershootMm,
        dimOvershootEnds: annotation.dimOvershootEnds,
        dimExtGapMm: annotation.dimExtGapMm,
        dimExtOvershootMm: annotation.dimExtOvershootMm,
        // Opmaak van een maat uit een ander programma (loader/maatlijn-uit-
        // bestand.js): holle punten, bijschrift in de lijn, eigen tekstkleur.
        headFill: annotation.headFill,
        textPosition: annotation.dimTextPosition,
        labelColor: _evHalftone?.color ? strokeColor : annotation.labelColor,
        lineWidth: annotation.lineWidth ?? 1,
      });
      break;
    }

    case 'measureArea': {
      // Area measurement polygon
      if (!annotation.points || annotation.points.length < 3) break;
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = thinLw(annotation.lineWidth ?? 1);

      const maRegionFactor = getRegionScaleFactor(
        annotation.page, annotation.points[0]?.x, annotation.points[0]?.y
      );
      const maHatch = annotation.hatchPattern === 'none'
        ? null  // User explicitly disabled hatch
        : annotation.hatchPattern
          ? { pattern: annotation.hatchPattern, color: annotation.hatchColor || '#ff0000', scale: (annotation.hatchScale ?? 100) * maRegionFactor, angle: annotation.hatchAngle }
          : { pattern: 'diagonal-left', color: annotation.hatchColor || '#ff0000', scale: 100, angle: 0 };  // Default: red 45° hatch
      // annFill, niet de kale fillColor: daarin zit een eigen vul-alfa
      // (fillOpacity, bv. /ca 0.3 van een extern meetvlak) al verrekend, net als
      // bij de andere vormen. Met de kale hex kwam zo'n vlak dekkend over de
      // tekening en over het eigen maatlabel heen.
      drawMeasureAreaShape(ctx, annotation.points, annotation.color || '#ff0000', annotation.lineWidth, vlakAlfa === undefined ? annFill : annotation.fillColor, annotation.borderStyle, annotation.holes, maHatch, vlakAlfa, annHasStroke);
      // measureShowLabel === false: de oppervlakte staat elders (bijvoorbeeld
      // in de ruimtetag van een plattegrond) en het vlak toont geen eigen label.
      if (annotation.measureText && annotation.measureShowLabel !== false) {
        drawCentroidLabel(ctx, annotation.points, vlakLabelTekst(annotation), strokeColor, annotation);
      }
      // Zijdematen (#536): alleen als ze voor dit vlak aanstaan; dezelfde
      // schaal, eenheid en afronding als de oppervlaktetekst.
      if (annotation.measureShowEdgeLengths === true) {
        drawVlakZijdematen(ctx, vlakZijdeTeksten(annotation), strokeColor,
          zijdeTekstGrootte(annotation), zijdeOffsets(annotation));
      }
      break;
    }

    case 'filledArea': {
      // User-drawn polygon contour (with optional arc segments and holes),
      // filled with a solid color and/or hatch pattern.
      if (!annotation.points || annotation.points.length < 3) break;
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = thinLw(annotation.lineWidth ?? 1);
      // Hatch density follows the scale region the area sits in (sampled at
      // the first vertex): same material pattern → same real-world spacing
      // across regions of different scales.
      const faRegionFactor = getRegionScaleFactor(
        annotation.page, annotation.points[0]?.x, annotation.points[0]?.y
      );
      const faHatch = (annotation.hatchPattern && annotation.hatchPattern !== 'none')
        ? {
            pattern: annotation.hatchPattern,
            color: annotation.hatchColor || strokeColor,
            scale: (annotation.hatchScale ?? 100) * faRegionFactor,
            angle: annotation.hatchAngle ?? 0,
          }
        : null;
      // Treat unset / null fillColor as no fill (we don't want measureArea's
      // semi-transparent default for an explicit user-drawn fill annotation).
      const faFill = annotation.fillColor && annotation.fillColor !== 'none' && annotation.fillColor !== 'transparent'
        ? annotation.fillColor
        : 'none';
      drawMeasureAreaShape(
        ctx,
        annotation.points,
        annotation.strokeColor || annotation.color || '#000000',
        annotation.lineWidth,
        faFill,
        annotation.borderStyle || 'solid',
        annotation.holes,
        faHatch,
        vlakAlfa,
        annHasStroke
      );
      break;
    }

    case 'link':
      // Hyperlink (#953): rand of onderstreping zoals in het bestand; zonder
      // rand alleen op het scherm een hulplijn (rendering/link.js).
      drawLink(ctx, annotation, {
        gids: laag('selectie'),
        schermSchaal: schermSchaal(getActiveDocument()) || 1,
      });
      break;

    case 'redaction': {
      // Redaction mark - red hatched overlay
      const rw = annotation.width || 0;
      const rh = annotation.height || 0;
      // Semi-transparent red fill
      ctx.fillStyle = 'rgba(255, 0, 0, 0.25)';
      ctx.fillRect(annotation.x, annotation.y, rw, rh);
      // Animated marching-ants border (signals an active/pending redaction area)
      ctx.strokeStyle = '#ff0000';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.lineDashOffset = -(state.redactAntsOffset || 0);
      ctx.strokeRect(annotation.x, annotation.y, rw, rh);
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
      // Diagonal hatch lines
      ctx.lineWidth = 1;
      ctx.beginPath();
      const step = 10;
      for (let d = -rh; d < rw; d += step) {
        const x1 = Math.max(0, d) + annotation.x;
        const y1 = Math.max(0, -d) + annotation.y;
        const x2 = Math.min(rw, d + rh) + annotation.x;
        const y2 = Math.min(rh, -d + rw) + annotation.y;
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
      ctx.stroke();
      // Label
      ctx.font = '10px Arial';
      ctx.fillStyle = '#ff0000';
      // The colour the area is covered with, when it is not black (#1443).
      const dekKleur = annotation.overlayColor && !/^#0{6}$/.test(annotation.overlayColor) ? annotation.overlayColor : null;
      ctx.fillText('REDACT', annotation.x + (dekKleur ? 17 : 4), annotation.y + 14);
      if (dekKleur) {
        ctx.fillStyle = dekKleur;
        ctx.fillRect(annotation.x + 4, annotation.y + 5, 10, 10);
        ctx.strokeRect(annotation.x + 4, annotation.y + 5, 10, 10);
      }
      break;
    }

    case 'measurePerimeter': {
      // Perimeter measurement polyline
      if (!annotation.points || annotation.points.length < 2) break;
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = thinLw(annotation.lineWidth ?? 1);

      drawMeasurePerimeterShape(ctx, annotation.points, strokeColor, annotation.borderStyle);

      // Line endings at first and last points
      const mpPts = annotation.points;
      const mpHeadSize = annotation.headSize || 12;
      const mpStartHead = annotation.startHead || 'none';
      const mpEndHead = annotation.endHead || 'none';
      if (mpStartHead !== 'none' && mpPts.length >= 2) {
        const startAngle = Math.atan2(mpPts[0].y - mpPts[1].y, mpPts[0].x - mpPts[1].x);
        ctx.fillStyle = strokeColor;
        drawDimensionLineEnding(ctx, mpPts[0].x, mpPts[0].y, startAngle, mpHeadSize, mpStartHead, { hol: annotation.headFill === false });
      }
      if (mpEndHead !== 'none' && mpPts.length >= 2) {
        const last = mpPts[mpPts.length - 1];
        const prev = mpPts[mpPts.length - 2];
        const endAngle = Math.atan2(last.y - prev.y, last.x - prev.x);
        ctx.fillStyle = strokeColor;
        drawDimensionLineEnding(ctx, last.x, last.y, endAngle, mpHeadSize, mpEndHead, { hol: annotation.headFill === false });
      }

      if (annotation.measureShowLabel !== false && annotation.measureText && mpPts.length > 0) {
        const lastPt = mpPts[mpPts.length - 1];
        ctx.font = '11px Arial';
        ctx.fillStyle = strokeColor;
        ctx.fillText(omtrekLabel(annotation), lastPt.x + 8, lastPt.y - 4);
      }
      break;
    }

    case 'scaleRegion': {
      // Scale region: dashed boundary, translucent fill, top-left badge.
      // Kleuren en doorzichtigheid uit de eigenschappen (#611), via dezelfde
      // regel als de appearance in het bestand (scale-region-style.js):
      // vulling op fillOpacity (zonder eigen waarde 10 % van opacity, het oude
      // uiterlijk), rand en label op opacity.
      const srX = annotation.x, srY = annotation.y;
      const srW = annotation.width, srH = annotation.height;
      const srStijl = schaalgebiedStijl(annotation);
      const srColor = srStijl.randKleur;

      ctx.save();
      // Translucent fill
      if (srStijl.vulAlfa > 0) {
        ctx.globalAlpha = srStijl.vulAlfa;
        ctx.fillStyle = srStijl.vulKleur;
        ctx.fillRect(srX, srY, srW, srH);
      }
      // Dashed border
      ctx.globalAlpha = srStijl.randAlfa;
      ctx.setLineDash([6, 3]);
      ctx.strokeStyle = srColor;
      ctx.lineWidth = annotation.lineWidth || 1.5;
      ctx.strokeRect(srX, srY, srW, srH);
      ctx.setLineDash([]);

      // Badge top-left: "[label · ]1:100 [mm]"
      const scaleStr = annotation.scaleString || '1:100';
      const unitStr = annotation.units || 'mm';
      const labelStr = annotation.label || '';
      // Imperiaal als 1/8" = 1'-0" (#1000).
      const badgeText = (labelStr ? `${labelStr} · ` : '') + `${scaleDisplayLabel(scaleStr, unitStr, { withRatio: false })} [${unitStr}]`;
      ctx.font = 'bold 11px sans-serif';
      const badgeW = ctx.measureText(badgeText).width + 10;
      const badgeH = 16;
      ctx.fillStyle = srColor;
      ctx.fillRect(srX, srY - badgeH, badgeW, badgeH);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, srX + 5, srY - badgeH / 2);

      // Default 1-meter (or 1-foot for imperial) scale bar in bottom-right corner.
      // Visual aid only; not stored in annotation data.
      try {
        const ppu = pixelsPerUnitFor(scaleStr, unitStr, userUnitVanPagina(getActiveDocument(), annotation.page));
        // Determine display unit + magnitude in that unit.
        let barUnits;        // amount in the chosen display unit
        let barUnitLabel;    // human label
        if (unitStr === 'in' || unitStr === 'ft') {
          // imperial → 1 ft
          barUnits = (unitStr === 'ft') ? 1 : 12; // 1 ft = 12 in
          barUnitLabel = '1 ft';
        } else {
          // metric → 1 m
          switch (unitStr) {
            case 'mm': barUnits = 1000; break;
            case 'cm': barUnits = 100; break;
            case 'm':  barUnits = 1; break;
            default:   barUnits = 1000; break;
          }
          barUnitLabel = '1 m';
        }
        const barLen = barUnits * ppu;
        // Only draw if the scaleRegion is wide enough and bar fits.
        if (srW >= 60 && srH >= 24 && barLen >= 16 && barLen <= srW - 16) {
          const margin = 8;
          const barH = 6;
          const barX = srX + srW - margin - barLen;
          const barY = srY + srH - margin - barH;
          const segments = 4;
          const segW = barLen / segments;
          ctx.globalAlpha = 1;
          // Outer black frame
          ctx.fillStyle = '#000000';
          ctx.fillRect(barX, barY, barLen, barH);
          // White segments (alternating)
          ctx.fillStyle = '#ffffff';
          for (let i = 0; i < segments; i++) {
            if (i % 2 === 1) {
              ctx.fillRect(barX + i * segW, barY, segW, barH);
            }
          }
          // Black border
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 1;
          ctx.strokeRect(barX + 0.5, barY + 0.5, barLen - 1, barH - 1);

          // Label above the bar
          ctx.font = '9px sans-serif';
          ctx.fillStyle = '#000000';
          ctx.textAlign = 'right';
          ctx.textBaseline = 'bottom';
          ctx.fillText(barUnitLabel, barX + barLen, barY - 1);
        }
      } catch (_) { /* defensive: never break rendering on a label glitch */ }

      ctx.globalAlpha = 1;
      ctx.restore();
      break;
    }

    case 'viewport': {
      // Viewport: dashed boundary rectangle with name label
      const vpX = annotation.x, vpY = annotation.y;
      const vpW = annotation.width, vpH = annotation.height;
      const vpColor = annotation.color || '#0066cc';

      ctx.save();
      ctx.setLineDash([6, 3]);
      ctx.strokeStyle = vpColor;
      ctx.lineWidth = annotation.lineWidth || 1.5;
      ctx.globalAlpha = annotation.opacity || 0.6;
      ctx.strokeRect(vpX, vpY, vpW, vpH);
      ctx.setLineDash([]);

      // Name label (top-left corner)
      const vpLabel = (annotation.name && annotation.name !== annotation.scaleRatio)
        ? annotation.name
        : scaleDisplayLabel(annotation.scaleRatio, annotation.unit, { withRatio: false });
      if (vpLabel) {
        ctx.globalAlpha = 0.85;
        ctx.font = 'bold 9px sans-serif';
        const labelWidth = ctx.measureText(vpLabel).width + 8;
        ctx.fillStyle = vpColor;
        ctx.fillRect(vpX, vpY - 14, labelWidth, 14);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(vpLabel, vpX + 4, vpY - 7);
      }

      ctx.globalAlpha = 1;
      ctx.restore();
      break;
    }

    case 'scaleBar': {
      const sbX = annotation.x;
      const sbY = annotation.y;
      const sbW = annotation.width;
      const sbH = annotation.height || 12;
      const divisions = annotation.divisions || 5;
      const totalUnits = annotation.totalUnits || divisions;
      const unit = annotation.unit || 'mm';
      const divWidth = sbW / divisions;
      const barColor = annotation.color || '#000000';
      const barLW = annotation.lineWidth || 1;

      ctx.save();

      if (annotation.rotation) {
        const cx = sbX + sbW / 2;
        const cy = sbY + sbH / 2;
        ctx.translate(cx, cy);
        ctx.rotate(annotation.rotation * Math.PI / 180);
        ctx.translate(-cx, -cy);
      }

      // Scale ratio label above the bar (e.g., "1:100")
      const _sbDoc = getActiveDocument();
      const _sbMs = _sbDoc?.measureScale;
      if (_sbMs?.scaleRatio) {
        ctx.fillStyle = barColor;
        ctx.font = `bold ${Math.max(8, sbH * 0.65)}px sans-serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(scaleDisplayLabel(_sbMs.scaleRatio, _sbMs.unit, { withRatio: false }), sbX, sbY - 2);
      }

      // Alternating blocks
      for (let i = 0; i < divisions; i++) {
        const bx = sbX + i * divWidth;
        if (i % 2 === 0) {
          ctx.fillStyle = barColor;
          ctx.fillRect(bx, sbY, divWidth, sbH);
        } else {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(bx, sbY, divWidth, sbH);
          ctx.strokeStyle = barColor;
          ctx.lineWidth = 0.5;
          ctx.strokeRect(bx, sbY, divWidth, sbH);
        }
      }

      // Outer border
      ctx.strokeStyle = barColor;
      ctx.lineWidth = barLW;
      ctx.strokeRect(sbX, sbY, sbW, sbH);

      // Tick marks and labels below
      ctx.fillStyle = barColor;
      ctx.strokeStyle = barColor;
      const sbFontSize = Math.max(7, Math.min(10, sbH * 0.7));
      ctx.font = `${sbFontSize}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const unitsPerDiv = totalUnits / divisions;

      for (let i = 0; i <= divisions; i++) {
        const tx = sbX + i * divWidth;
        ctx.beginPath();
        ctx.moveTo(tx, sbY + sbH);
        ctx.lineTo(tx, sbY + sbH + 4);
        ctx.lineWidth = barLW;
        ctx.stroke();

        const rawVal = Math.round(i * unitsPerDiv * 100) / 100;
        let labelStr;
        if (unit === 'mm' && totalUnits >= 1000) labelStr = String(rawVal / 1000);
        else if (unit === 'cm' && totalUnits >= 100) labelStr = String(rawVal / 100);
        else labelStr = String(rawVal);
        ctx.fillText(labelStr, tx, sbY + sbH + 5);
      }

      // Unit label (right of bar)
      let _sbDisplayUnit = unit;
      if (unit === 'mm' && totalUnits >= 1000) _sbDisplayUnit = 'm';
      else if (unit === 'cm' && totalUnits >= 100) _sbDisplayUnit = 'm';
      ctx.textAlign = 'left';
      ctx.fillText(_sbDisplayUnit, sbX + sbW + 4, sbY + sbH + 5);


      ctx.restore();
      break;
    }

    case 'scheduleTable': {
      // Generic columns/rows format (schedules panel + Hoeveelheden placement).
      // rows: [{ cells: string[], group?, total?, grand? }]
      if (Array.isArray(annotation.columns) && Array.isArray(annotation.rows)) {
        const columns = annotation.columns;
        const rows = annotation.rows;
        const ncols = Math.max(1, columns.length);
        const tw = annotation.width || Math.max(300, ncols * 90);
        // Beeldcellen (data:image data-URL's) krijgen hogere rijen zodat de
        // thumbnail herkenbaar zichtbaar is; anders de compacte standaardhoogte.
        const isImg = (v) => typeof v === 'string' && v.startsWith('data:image');
        const hasImages = rows.some(row => !row.group && !row.total
          && Array.isArray(row.cells) && row.cells.some(isImg));
        const rowH = hasImages ? 40 : 18, headerH = 22, pad = 6;
        const colW = tw / ncols;
        const bodyH = headerH + rows.length * rowH;

        ctx.save();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';

        // Truncate a string with an ellipsis to fit maxW (uses current font).
        const clip = (s, maxW) => {
          s = String(s ?? '');
          if (ctx.measureText(s).width <= maxW) return s;
          while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
          return s + '…';
        };

        // Background + header
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(annotation.x, annotation.y, tw, bodyH);
        ctx.fillStyle = '#f0f0f0';
        ctx.fillRect(annotation.x, annotation.y, tw, headerH);
        ctx.fillStyle = '#333';
        ctx.font = 'bold 10px sans-serif';
        for (let i = 0; i < ncols; i++) {
          ctx.fillText(clip(columns[i], colW - pad * 2), annotation.x + i * colW + pad, annotation.y + headerH / 2);
        }

        // Rows
        for (let r = 0; r < rows.length; r++) {
          const ry = annotation.y + headerH + r * rowH;
          const row = rows[r] || {};
          if (row.group) { ctx.fillStyle = '#eef2f7'; ctx.fillRect(annotation.x, ry, tw, rowH); }
          else if (row.total) { ctx.fillStyle = row.grand ? '#e6e6e6' : '#f4f4f4'; ctx.fillRect(annotation.x, ry, tw, rowH); }
          else if (r % 2 === 1) { ctx.fillStyle = '#f8f8f8'; ctx.fillRect(annotation.x, ry, tw, rowH); }
          ctx.strokeStyle = '#ddd'; ctx.lineWidth = 0.5;
          ctx.beginPath(); ctx.moveTo(annotation.x, ry + rowH); ctx.lineTo(annotation.x + tw, ry + rowH); ctx.stroke();
          ctx.fillStyle = '#000';
          ctx.font = (row.total || row.group) ? 'bold 10px sans-serif' : '10px sans-serif';
          const cells = row.cells || [];
          if (row.group) {
            ctx.fillText(clip(cells[0] || '', tw - pad * 2), annotation.x + pad, ry + rowH / 2);
          } else {
            for (let i = 0; i < ncols; i++) {
              const raw = cells[i];
              if (isImg(raw)) {
                // Teken de echte thumbnail in de cel (aspect-behoudend, gecentreerd).
                const thumb = getScheduleThumb(raw);
                const cellX = annotation.x + i * colW;
                const maxW = colW - pad * 2, maxH = rowH - 6;
                if (thumb && thumb.width && thumb.height) {
                  const sc = Math.min(maxW / thumb.width, maxH / thumb.height, 1);
                  const dw = thumb.width * sc, dh = thumb.height * sc;
                  ctx.drawImage(thumb, cellX + (colW - dw) / 2, ry + (rowH - dh) / 2, dw, dh);
                } else {
                  ctx.fillStyle = '#bbb';
                  ctx.fillText('…', cellX + pad, ry + rowH / 2);
                  ctx.fillStyle = '#000';
                }
                continue;
              }
              const val = raw != null ? String(raw) : '';
              if (!row.total && isKleurCel(val)) {
                // Een kleur als vlakje (#1242), met een dunne rand zodat ook
                // wit en lichtgeel te zien zijn.
                const vlakH = Math.min(10, rowH - 6);
                const vlakB = Math.min(28, colW - pad * 2);
                const vx = annotation.x + i * colW + pad;
                const vy = ry + (rowH - vlakH) / 2;
                ctx.fillStyle = val.trim();
                ctx.fillRect(vx, vy, vlakB, vlakH);
                ctx.strokeStyle = '#888'; ctx.lineWidth = 0.5;
                ctx.strokeRect(vx, vy, vlakB, vlakH);
                ctx.strokeStyle = '#ddd';
                ctx.fillStyle = '#000';
                continue;
              }
              ctx.fillText(clip(val, colW - pad * 2), annotation.x + i * colW + pad, ry + rowH / 2);
            }
          }
        }

        // Column separators
        ctx.strokeStyle = '#e6e6e6'; ctx.lineWidth = 0.5;
        for (let i = 1; i < ncols; i++) {
          ctx.beginPath(); ctx.moveTo(annotation.x + i * colW, annotation.y); ctx.lineTo(annotation.x + i * colW, annotation.y + bodyH); ctx.stroke();
        }
        // Outer border
        ctx.strokeStyle = '#999'; ctx.lineWidth = 1;
        ctx.strokeRect(annotation.x, annotation.y, tw, bodyH);

        annotation.width = tw;
        annotation.height = bodyH;
        ctx.restore();
        break;
      }

      // Legacy scheduleData format (fixed columns).
      const data = annotation.scheduleData || [];
      if (data.length === 0) break;
      const tx = annotation.x;
      const ty = annotation.y;
      const tw = annotation.width || 400;
      const rowH = 18;
      const headerH = 22;
      const pad = 8;
      const cols = [0, 0.22, 0.42, 0.65, 0.82]; // fractional column positions

      ctx.save();
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'left';

      // White background
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(tx, ty, tw, headerH + data.length * rowH);

      // Header background
      ctx.fillStyle = '#f0f0f0';
      ctx.fillRect(tx, ty, tw, headerH);
      ctx.strokeStyle = '#999';
      ctx.lineWidth = 0.5;
      ctx.strokeRect(tx, ty, tw, headerH);

      // Header text
      ctx.fillStyle = '#333';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 10px sans-serif';
      const headers = ['Label', 'Subject', 'Value', 'Unit', 'Pg'];
      for (let i = 0; i < headers.length; i++) {
        ctx.fillText(headers[i], tx + cols[i] * tw + pad, ty + headerH / 2);
      }

      // Data rows
      ctx.font = '10px sans-serif';
      for (let r = 0; r < data.length; r++) {
        const ry = ty + headerH + r * rowH;
        // Alternating row background
        if (r % 2 === 1) {
          ctx.fillStyle = '#f8f8f8';
          ctx.fillRect(tx, ry, tw, rowH);
        }
        ctx.strokeStyle = '#ddd';
        ctx.lineWidth = 0.5;
        ctx.beginPath();
        ctx.moveTo(tx, ry + rowH);
        ctx.lineTo(tx + tw, ry + rowH);
        ctx.stroke();
        ctx.fillStyle = '#000';
        const d = data[r];
        ctx.fillText(d.label || d.type || '', tx + cols[0] * tw + pad, ry + rowH / 2);
        ctx.fillText(d.subject || '', tx + cols[1] * tw + pad, ry + rowH / 2);
        ctx.fillText(d.text || String(d.value || ''), tx + cols[2] * tw + pad, ry + rowH / 2);
        ctx.fillText(d.unit || '', tx + cols[3] * tw + pad, ry + rowH / 2);
        ctx.fillText(String(d.page || ''), tx + cols[4] * tw + pad, ry + rowH / 2);
      }

      // Outer border
      ctx.strokeStyle = '#999';
      ctx.lineWidth = 1;
      ctx.strokeRect(tx, ty, tw, headerH + data.length * rowH);

      // Update annotation dimensions for accurate selection
      annotation.height = headerH + data.length * rowH;

      ctx.restore();
      break;
    }

    case 'measureAngle': {
      if (!annotation.point1 || !annotation.vertex || !annotation.point2) break;
      const p1 = annotation.point1;
      const v = annotation.vertex;
      const p2 = annotation.point2;
      const r = annotation.arcRadius || 30;

      // Draw two rays from vertex
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = thinLw(annotation.lineWidth ?? 1);
      applyBorderStyle(ctx, annotation.borderStyle);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(v.x, v.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();

      // Draw arc between the two rays (shortest arc)
      const a1 = Math.atan2(p1.y - v.y, p1.x - v.x);
      const a2 = Math.atan2(p2.y - v.y, p2.x - v.x);
      let diff = a2 - a1;
      if (diff < 0) diff += 2 * Math.PI;
      const counterclockwise = diff > Math.PI;
      ctx.beginPath();
      ctx.arc(v.x, v.y, r, a1, a2, counterclockwise);
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw angle label near the arc midpoint
      if (annotation.measureText) {
        const midAngle = counterclockwise
          ? a1 - (2 * Math.PI - diff) / 2
          : a1 + diff / 2;
        const labelR = r + 12;
        const lx = v.x + labelR * Math.cos(midAngle);
        const ly = v.y + labelR * Math.sin(midAngle);
        ctx.font = '11px sans-serif';
        ctx.fillStyle = strokeColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(annotation.measureText, lx, ly);
      }
      break;
    }

    default: {
      const typeHandler = getAnnotationType(annotation.type);
      if (typeHandler && typeHandler.render) {
        typeHandler.render(ctx, annotation);
      }
      break;
    }
  }
}

// Draw text edits (cover-and-replace) for a specific page
// ctx is already scaled by state.scale, so coordinates are in unscaled page space
function drawTextEdits(ctx, pageNum) {
  const doc = getActiveDocument();
  if (!doc) return;
  const actief = tekstEditorOpCanvas(pageNum);
  const pageEdits = (doc.textEdits || []).filter(e => e.page === pageNum);
  if (actief?.afdekking) pageEdits.push(actief.afdekking);
  if (pageEdits.length === 0) return;

  const canvasEl = ctx.canvas;
  const dims = doc.pageDims?.[pageNum];
  // Text-edit records stay in the page's unrotated PDF frame. Apply the page
  // matrix only while painting so save coordinates remain stable across turns.
  const fallbackScale = schermSchaal(doc) || 1;
  // Oorsprong van de pagina-box (meestal 0,0; CAD-plots hebben vaak een
  // MediaBox rond de oorsprong). PDF-tekstcoördinaten staan in ECHTE
  // user-space, de tekenlaag werkt in app-ruimte 0..breedte/hoogte.
  const offXPt = Number.isFinite(Number(dims?.offsetXPt)) ? Number(dims.offsetXPt) : 0;
  const offYPt = Number.isFinite(Number(dims?.offsetYPt)) ? Number(dims.offsetYPt) : 0;
  const pageWidth = dims?.widthPt || canvasEl.width / fallbackScale;
  const pageHeight = dims?.heightPt || canvasEl.height / fallbackScale;
  const totalRotation = (Number(dims?.rotation) || 0) + (doc?.pageRotations?.[pageNum] || 0);

  ctx.save();
  ctx.transform(...getPageRotationMatrix(pageWidth, pageHeight, totalRotation));
  const afdekSleutels = [];
  const type3Sleutels = [];
  // Pagina-box in user-space: het tekenkader van deze painter (#723).
  const paginaBox = { x: offXPt, y: offYPt, width: pageWidth, height: pageHeight };
  const uitvoerType3 = !laag('schermlijndikte');

  for (const edit of pageEdits) {
    const fontSize = edit.fontSize;
    const ls = edit.lineSpacing || fontSize * 1.2;
    // Richting van de originele run (graden CCW in PDF-ruimte). Canvas heeft
    // y-omlaag, dus een CCW-PDF-hoek is -angle op de context.
    const angle = Number(edit.textAngle) || 0;
    const angleRad = angle * Math.PI / 180;

    // First line baseline in canvas coordinates
    const firstBaseY = (offYPt + pageHeight) - edit.pdfY;

    // Afdekking van de oude tekst (nieuw toegevoegde tekst heeft er geen):
    // strakke vlakken per originele run met daarin de pagina zonder tekst.
    ctx.save();
    if (edit.originalText) {
      tekenTekstAfdekking(ctx, doc, pageNum, edit, offXPt, offYPt + pageHeight, afdekSleutels);
    }

    ctx.textBaseline = 'alphabetic';

    // In de open editor staat deze tekst al: hier alleen de afdekking.
    const inEditor = !!actief && (edit === actief.afdekking
      || (edit.id != null && (edit.id === actief.recordId || edit.id === actief.afdekking?.id)));
    // Type3-font (#723): de tekst zoals de saver hem schrijft, door PDF.js
    // gerenderd uit een tijdelijk document. Tot die bitmap er is (of als hij
    // niet kan), de gewone fillText-weergave hieronder.
    let type3 = null;
    if (edit.id != null && edit !== actief?.afdekking) {
      type3Sleutels.push(type3Sleutel(pageNum, edit.id));
      if (!inEditor) {
        const m = ctx.getTransform();
        type3 = type3Voorbeeld(doc, pageNum, edit, paginaBox, Math.hypot(m.a, m.b) || 1,
          { plannen: !uitvoerType3 });
      }
    }
    if (type3) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(
        type3.canvas,
        type3.kader.x, type3.kader.y,
        type3.canvas.width / type3.px, type3.canvas.height / type3.px,
      );
    }
    const newLines = inEditor ? [] : (type3 ? [] : String(edit.newText ?? '').split('\n'));
    for (let i = 0; i < newLines.length; i++) {
      const line = newLines[i];
      if (!line) continue;

      // Stijl per regel (kop blijft kop, broodtekst blijft broodtekst); valt
      // terug op de record-brede stijl voor oudere records/panel-overrides.
      const lineStyle = resolveTextEditLineStyle(edit, i);
      const lineFontSize = lineStyle.fontSize || fontSize;
      const ff = (lineStyle.fontFamily || 'Helvetica').toLowerCase();
      const cssFallback = ff.includes('courier') ? '"Courier New", Courier, monospace'
        : ff.includes('times') ? '"Times New Roman", Times, serif'
        : 'Helvetica, Arial, sans-serif';
      // Use PDF.js loaded font for exact visual match on canvas, with standard font fallback
      const fontFamily = lineStyle.loadedFontName
        ? `"${lineStyle.loadedFontName}", ${cssFallback}`
        : cssFallback;
      ctx.fillStyle = lineStyle.color || '#000000';

      // Canvas-fontstring voor een bold/italic-variant binnen de familie-
      // klasse van de regelstijl (embedded loadedFontName blijft de basis;
      // de browser synthetiseert weight/style erbovenop).
      // Een deel van de tekst kan een eigen grootte en familie hebben (#1621).
      const fontStringFor = (runBold, runItalic, run = null) => {
        const w = runBold ? 'bold ' : '';
        const st = runItalic ? 'italic ' : '';
        const familie = run?.font ? cssFamilyForFontName(run.font) : fontFamily;
        return `${st}${w}${run?.size || lineFontSize}px ${familie}`;
      };
      const baseBold = ff.includes('bold');
      const baseItalic = ff.includes('italic') || ff.includes('oblique');

      // Regel-anker in user-space (regels verschuiven loodrecht op de
      // baseline-richting), dan naar canvas-frame via de y-flip.
      const anchor = textEditLineAnchor(edit.pdfX, edit.pdfY, i, ls, angle);
      ctx.save();
      ctx.translate(anchor.x - offXPt, (offYPt + pageHeight) - anchor.y);
      if (angle) ctx.rotate(-angleRad);

      const scaleX = heeftRtl(line) ? 1 : textEditLineScaleX(edit, i);
      if (scaleX !== 1) ctx.scale(scaleX, 1);

      // Uitgevulde regel: dezelfde woordspatie-verdeling als de saver (Tw),
      // zodat het canvas toont wat er bij opslaan in het bestand komt.
      const jtw = Array.isArray(edit.lineJustifyTw) ? edit.lineJustifyTw[i] : null;
      if (jtw != null && 'wordSpacing' in ctx) ctx.wordSpacing = `${jtw / scaleX}px`;
      // Gespatieerde tekst (#718): de tekenafstand (Tc) van het origineel.
      const tc = textEditLineCharSpacing(edit, i);
      if (tc > 0 && 'letterSpacing' in ctx) ctx.letterSpacing = `${tc / scaleX}px`;

      const decorate = (fromX, toX, run = null) => {
        const onder = run ? !!run.underline && !edit.fontUnderline : !!edit.fontUnderline;
        const door = run ? !!run.strikethrough && !edit.fontStrikethrough : !!edit.fontStrikethrough;
        if (!(onder || door) || toX <= fromX) return;
        const size = run?.size || lineFontSize;
        ctx.strokeStyle = run?.color || lineStyle.color || '#000000';
        ctx.lineWidth = Math.max(0.5, size * 0.06);
        ctx.lineCap = 'butt';
        ctx.beginPath();
        if (onder) {
          const underlineY = size * 0.1;
          ctx.moveTo(fromX, underlineY);
          ctx.lineTo(toX, underlineY);
        }
        if (door) {
          const strikeY = -size * 0.3;
          ctx.moveTo(fromX, strikeY);
          ctx.lineTo(toX, strikeY);
        }
        ctx.stroke();
      };

      const segs = Array.isArray(edit.lineSegments) ? edit.lineSegments[i] : null;
      if (heeftRtl(line)) {
        // Rechts-naar-links (#1607): dezelfde stukken en rechterkant als de saver.
        const runs = (segs || []).flatMap((sg, s) => [
          ...(s ? [{ text: ' ', bold: baseBold, italic: baseItalic }] : []),
          ...(sg.runs?.length ? sg.runs : [{ text: sg.text, bold: baseBold, italic: baseItalic }]),
        ]);
        if (!runs.length) runs.push({ text: line, bold: baseBold, italic: baseItalic });
        const basis = basisRichting(line);
        const stukken = visueleStukken(runs, basis).map((stuk) => {
          ctx.font = fontStringFor(!!stuk.bold, !!stuk.italic, stuk);
          ctx.direction = stuk.rtl ? 'rtl' : 'ltr';
          return { stuk, breedte: ctx.measureText(stuk.text.replace(/\t/g, ' ')).width };
        });
        const rechts = basis === 'rtl' ? rtlRechterkant(edit, i) : null;
        const begin = rechts === null ? 0 : rechts - stukken.reduce((som, s) => som + s.breedte, 0);
        let penX = begin;
        ctx.textAlign = 'left';
        for (const { stuk, breedte } of stukken) {
          ctx.font = fontStringFor(!!stuk.bold, !!stuk.italic, stuk);
          ctx.direction = stuk.rtl ? 'rtl' : 'ltr';
          ctx.fillStyle = stuk.color || lineStyle.color || '#000000';
          ctx.fillText(stuk.text.replace(/\t/g, ' '), penX, 0);
          decorate(penX, penX + breedte, stuk);
          penX += breedte;
        }
        decorate(begin, penX);
      } else if (segs && segs.length) {
        // Kolom-segmenten: elk segment op zijn eigen x langs de baseline;
        // binnen een segment optioneel runs met eigen vet/cursief.
        for (const sg of segs) {
          let penX = (Number(sg.dx) || 0) / scaleX;
          const segStart = penX;
          const chunks = (Array.isArray(sg.runs) && sg.runs.length)
            ? sg.runs
            : [{ text: sg.text, bold: baseBold, italic: baseItalic }];
          for (const run of chunks) {
            const t = String(run.text ?? '').replace(/\t/g, ' ');
            if (!t) continue;
            ctx.font = fontStringFor(!!run.bold, !!run.italic, run);
            ctx.fillStyle = run.color || lineStyle.color || '#000000';
            ctx.fillText(t, penX, 0);
            const breedte = ctx.measureText(t).width;
            decorate(penX, penX + breedte, run);
            penX += breedte;
          }
          decorate(segStart, penX);
        }
      } else {
        ctx.font = fontStringFor(baseBold, baseItalic);
        const t = line.replace(/\t/g, ' ');
        ctx.fillText(t, 0, 0);
        decorate(0, ctx.measureText(t).width);
      }
      ctx.restore();
    }
    ctx.restore();
  }
  ctx.restore();
  houdAfdekkingen(doc, pageNum, afdekSleutels);
  houdType3Voorbeelden(doc, pageNum, type3Sleutels);
}

// De PDF-tekstbewerking die nu open staat op deze pagina (#698), alleen op
// het scherm: { page, recordId?, afdekking? }. De editor is doorzichtig; het
// canvas dekt de oude tekst af (afdekking: een tijdelijk record met de
// originele regels) en tekent de tekst van het record in de editor niet.
function tekstEditorOpCanvas(pageNum) {
  if (_lagen) return null;
  const a = state.pdfTekstEditorCanvas;
  return a && a.page === pageNum ? a : null;
}

// Afdekking van de oude tekst van één bewerking (#669). Het afdekgebied is
// per originele run een strak vlak (textEditCoverRects): lijnen tussen en
// rond de runs, zoals tabelranden, liggen er buiten. Binnen die vlakken komt
// een uitsnede van de pagina zonder tekst (text-edit-afdekking.js), zodat ook
// lijnen die de oude tekst raken of kruisen blijven staan. Zolang die
// uitsnede er niet is, of in een afdruk/export waarvoor er nog geen klaarligt:
// wit. ctx staat in het tekenkader (x vanaf de linkerrand van de pagina-box,
// y omlaag vanaf `top`, in punten).
function tekenTekstAfdekking(ctx, doc, pageNum, edit, offX, top, sleutels) {
  const rects = textEditCoverRects(edit);
  const omhullende = coverRectsFrameBounds(rects, offX, top);
  if (!omhullende) return;
  const vlakken = new Path2D();
  for (const r of rects) {
    const rad = (Number(r.angle) || 0) * Math.PI / 180;
    const lx = Math.cos(rad); const ly = Math.sin(rad);
    const ox = -Math.sin(rad); const oy = Math.cos(rad);
    const hoeken = [
      [r.x, r.y],
      [r.x + lx * r.width, r.y + ly * r.width],
      [r.x + lx * r.width + ox * r.height, r.y + ly * r.width + oy * r.height],
      [r.x + ox * r.height, r.y + oy * r.height],
    ];
    hoeken.forEach(([ux, uy], k) => {
      if (k === 0) vlakken.moveTo(ux - offX, top - uy);
      else vlakken.lineTo(ux - offX, top - uy);
    });
    vlakken.closePath();
  }
  const m = ctx.getTransform();
  const pxPerPt = Math.hypot(m.a, m.b) || 1;
  const sleutel = afdekSleutel(pageNum, edit.id);
  sleutels.push(sleutel);
  // Een afdruk of export tekent synchroon: alleen een uitsnede die al klaar
  // ligt, geen nieuwe plannen die pas na de uitvoer binnenkomt.
  const uitvoer = !laag('schermlijndikte');
  // Ook een bewerking via de MCP-teksttools dekt op een scan het gescande
  // woord af (#720), in het bestand en dus ook hier.
  const uitsnede = afdekUitsnede(doc, pageNum, sleutel, omhullende, pxPerPt, { plannen: !uitvoer });
  ctx.save();
  ctx.clip(vlakken);
  if (uitsnede) {
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(
      uitsnede.canvas,
      uitsnede.kader.x, uitsnede.kader.y,
      uitsnede.canvas.width / uitsnede.px, uitsnede.canvas.height / uitsnede.px,
    );
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(omhullende.x, omhullende.y, omhullende.width, omhullende.height);
  }
  ctx.restore();
}

// ── Tekstbewerkingen op het paginacanvas (viewport-weergave, #669) ──
// De viewport tekent de pagina op devicepixels; met dezelfde transform
// tekent hij daarna de tekstbewerkingen (pdf-viewport.js, paginaschilder).
// Zo is de nieuwe tekst op elke zoom even scherp als de tekst eromheen.
let _getekendeTekstBewerkingen = null;

function tekstBewerkingenHandtekening(doc, pageNum) {
  if (!doc) return '';
  const opPagina = (doc.textEdits || []).filter(e => e && e.page === pageNum);
  const actief = tekstEditorOpCanvas(pageNum);
  if (actief?.afdekking) opPagina.push(actief.afdekking);
  const inEditor = actief ? `${actief.recordId ?? ''}|${actief.afdekking?.id ?? ''}` : '';
  return `${doc.id ?? ''}|${doc.filePath ?? ''}|${pageNum}|${inEditor}|${JSON.stringify(opPagina.map(e => [
    e.id, e.newText, e.originalText, e.pdfX, e.pdfY, e.fontSize, e.lineSpacing, e.color,
    e.fontFamily, e.loadedFontName, e.textAngle, e.fontUnderline, e.fontStrikethrough,
    e.lineStyles, e.lineSegments, e.lineJustifyTw, e.originalLineInfo,
  ]))}`;
}

/**
 * Tekent de tekstbewerkingen van een pagina op het paginacanvas van de
 * viewport. ctx staat in de paginaruimte (punten, y omlaag) met de
 * device-pixeltransform van de viewport.
 */
export function tekenTekstBewerkingenOpPagina(ctx, pageNum) {
  const doc = getActiveDocument();
  _getekendeTekstBewerkingen = tekstBewerkingenHandtekening(doc, pageNum);
  drawTextEdits(ctx, pageNum);
}

function vraagTekstBewerkingenOpPagina(vp, pageNum) {
  const doc = getActiveDocument();
  if (tekstBewerkingenHandtekening(doc, pageNum) !== _getekendeTekstBewerkingen) vp.dirty = true;
}

// Een uitsnede zonder tekst is klaar: dezelfde hertekening als na een
// wijziging aan de bewerking (doorlopend, viewport of enkele pagina).
function hertekenTekstBewerkingen() {
  const doc = getActiveDocument();
  const vp = window.__pdfViewport;
  if (doc?.viewMode === 'continuous') redrawContinuous();
  else if (vp?.active && doc?.filePath) vp.dirty = true;
  else redrawAnnotations();
}
zetAfdekkingHerteken(hertekenTekstBewerkingen);
// Ook als een voorbeeld in het originele Type3-font klaar is (#723).
zetType3Herteken(hertekenTekstBewerkingen);

// Redraw all annotations (single page mode)
// Pass lightweight=true during drag/resize to skip expensive DOM updates
// Track annotation count to know when spatial index needs rebuild
let _lastIndexedCount = -1;

// Het paginacanvas onder een annotatie-overlay op het scherm: #pdf-canvas
// onder #annotation-canvas, .pdf-canvas in dezelfde paginacontainer in de
// doorlopende weergave. Null voor een canvas buiten beeld (export, afdruk,
// miniatuur): daar staat de pagina op hetzelfde canvas of draagt het bestand
// de mengmodus zelf (/BM).
function _paginaOnder(canvas) {
  if (!canvas || typeof canvas.getBoundingClientRect !== 'function') return null;
  if (canvas.id === 'annotation-canvas') return document.getElementById('pdf-canvas');
  if (canvas.classList?.contains('annotation-canvas') || canvas.classList?.contains('annotation-canvas-sharp')) {
    return canvas.parentElement?.querySelector(':scope > .pdf-canvas') || null;
  }
  return null;
}

// Een annotatie met mengmodus (#614): op de doorzichtige overlay mengt
// globalCompositeOperation met niets, dus mengen we met de pagina eronder
// (rendering/mengen-tegen-pagina.js). Valt dat terug, dan gewoon tekenen.
function _tekenGemengd(ctx, annotation, snippetBitmaps, tussenlagen, viewportDpr = 1, doorloop = null) {
  const teken = (c, normaal) => {
    c.save();
    _zonderMengmodus = normaal;
    try {
      drawAnnotation(c, annotation, snippetBitmaps, ctx);
    } finally {
      _zonderMengmodus = false;
      c.restore();
    }
  };
  const gelukt = tekenGemengdTegenPagina(ctx, _paginaOnder(ctx.canvas), teken,
    annotationBounds(annotation, { goedkoop: true }),
    { marge: Math.max(4, (annotation.lineWidth || 1) * 2), tussenlagen, viewportDpr, doorloop });
  if (!gelukt) {
    teken(ctx, false);
    mengDoorloopVerouderd(doorloop);
  }
}

// De omhullenden van de gemengde annotaties op een pagina die in beeld zijn:
// zo groot leest een hertekening de achtergrond in één keer.
function _gemengdeGrenzen(kaal, pageNum, x, y, w, h) {
  return kaal.filter((k) => k.page === pageNum && isGemengd(effectiveBlendMode(k)) && !_buitenBeeld(k, x, y, w, h))
    .map((k) => annotationBounds(k, { goedkoop: true }));
}

// Valt deze annotatie volledig buiten het (ruim genomen) zichtbare gebied?
// De omhullende komt uit annotationBounds — dezelfde definitie die de spatial
// index hanteert — zodat lijnen, polylijnen, vrije hand, wolken en metingen
// óók wegvallen. Voorheen keek de tekenlus alleen naar x/width, waardoor elk
// lijn-achtig object op de pagina altijd volledig getekend werd, hoe ver het
// ook buiten beeld lag. Typen zonder goedkope omhullende (parametrische
// figuren) leveren null en worden dus gewoon getekend.
function _buitenBeeld(annotation, vpX, vpY, vpW, vpH) {
  const b = annotationBounds(annotation, { goedkoop: true });
  if (!b) return false;
  return b.x + b.width < vpX || b.x > vpX + vpW
      || b.y + b.height < vpY || b.y > vpY + vpH;
}

export function rebuildSpatialIndex() {
  const doc = getActiveDocument();
  const annotations = doc ? doc.annotations : [];
  spatialIndex.rebuild(annotations);
  _lastIndexedCount = annotations.length;
}

// Hertekent wat er van het actieve document op het scherm staat: in de
// doorlopende weergave alle zichtbare pagina's, anders de ene pagina.
function hertekenActieveWeergave() {
  const doc = state.documents[state.activeDocumentIndex];
  if (doc?.viewMode === 'continuous') redrawContinuous();
  else redrawAnnotations();
}

// Ná het async laden van een component-in-cel-symboolbeeld: hertekenen
// zodat de placeholder door het echte symbool vervangen wordt.
// Een net gerasterd vectorknipsel moet meteen zichtbaar worden.
bijNieuweTegel(hertekenActieveWeergave);

registerSysteemSymbolRedraw(hertekenActieveWeergave);
// Vloerdoorsneden laden hun geometrie bij het eerste tekenen (#454): daarna
// de omtrek door de echte doorsnede vervangen.
bijTemplateDataGeladen(() => { try { hertekenActieveWeergave(); } catch (_) { /* geen document */ } });

export function redrawAnnotations(lightweight = false) {
  if (!annotationCtx || !annotationCanvas) return;

  // Read scale and annotations from the active document directly
  // (bypass createMutable proxy getter caching)
  const doc = getActiveDocument();
  const scale = doc ? doc.scale : 1;
  const annotations = doc ? doc.annotations : [];

  // Bij een gewijzigd aantal (toevoegen/verwijderen) is de index verouderd.
  // Alleen markeren — de herbouw is O(n) en bouwt parametrische figuren
  // helemaal opnieuw op, dus die gebeurt pas als er echt bevraagd wordt
  // (spatialIndex.zorgVoorActueel).
  if (annotations.length !== _lastIndexedCount) {
    spatialIndex.markStale();
    _lastIndexedCount = annotations.length;
  }

  // Scale-region lookup cache: invalidate per redraw so moves/resizes
  // are reflected lazily on next draw. O(1) cost.
  invalidateScaleRegionCache();

  annotationCtx.clearRect(0, 0, annotationCanvas.width, annotationCanvas.height);

  // Sync the dedicated text-highlight canvas with the annotation canvas.
  // It uses CSS mix-blend-mode: multiply so it blends with #pdf-canvas below.
  if (textHighlightCanvas && textHighlightCtx) {
    if (textHighlightCanvas.width !== annotationCanvas.width ||
        textHighlightCanvas.height !== annotationCanvas.height) {
      textHighlightCanvas.width = annotationCanvas.width;
      textHighlightCanvas.height = annotationCanvas.height;
    }
    textHighlightCanvas.style.width = annotationCanvas.style.width;
    textHighlightCanvas.style.height = annotationCanvas.style.height;
    textHighlightCtx.setTransform(1, 0, 0, 1, 0, 0);
    textHighlightCtx.clearRect(0, 0, textHighlightCanvas.width, textHighlightCanvas.height);
  }

  // Apply scale transformation for zooming.
  // Blank docs (no filePath) bypass the viewport singleton — their pixels are
  // painted directly to #pdf-canvas via PDF.js, and the annotation overlay
  // must match doc.scale, NOT the viewport zoom that belongs to a previously-
  // open real PDF.
  const dpr = window.devicePixelRatio || 1;
  const vp = window.__pdfViewport;
  const _activeDoc = getActiveDocument();
  const useViewport = vp && vp.active && _activeDoc?.filePath;
  // Paginamodus met begrensde backing store (#1247, overlay-canvas-size.js):
  // tekenen op die resolutie in plaats van op de dpr.
  const overlayBacking = parseFloat(annotationCanvas.dataset?.backingScale);
  const effectiveScale = useViewport ? vp.zoom : scale * (Number.isFinite(overlayBacking) && overlayBacking > 0 ? overlayBacking : dpr);

  // CRITICAL: in vector viewport mode, key the annotation page off
  // viewport.pageNum (what's currently drawn on #pdf-canvas) NOT
  // doc.currentPage (what the user *asked* for). When the user wheels to a
  // new uncached page, doc.currentPage updates immediately but the PDF takes
  // hundreds of ms to extract draw commands; if we used doc.currentPage we'd
  // draw the new page's annotations on top of the old page's PDF for that
  // entire window. viewport.pageNum only updates after setPage() runs, so it
  // always matches the visible PDF.
  const curPage = useViewport
    ? (vp.pageNum || (doc ? doc.currentPage : 1))
    : (doc ? doc.currentPage : 1);

  // Weergave draaien (#200): annotaties staan in de paginaruimte; de
  // transform legt ze gedraaid op het scherm, net als de pagina zelf.
  const vpGeo = useViewport ? viewportGeometrie(vp) : null;
  const legacyWeergave = useViewport ? null : weergaveTransform(curPage, doc);
  annotationCtx.save();
  if (textHighlightCtx) textHighlightCtx.save();
  if (useViewport) {
    // Viewport mode: annotations are in app-space (top-left origin, Y-down, scale=1).
    // Page top-left on screen = (offsetX, offsetY) without view rotation.
    // App coord → screen = offset + zoom · (view rotation of the app coord).
    // No Y-flip needed for annotations.
    const deviceMatrix = viewportDeviceMatrix(vpGeo.matrix, dpr);
    annotationCtx.setTransform(...deviceMatrix);
    if (textHighlightCtx) textHighlightCtx.setTransform(...deviceMatrix);
  } else {
    // Legacy mode: simple scale from origin
    annotationCtx.scale(effectiveScale, effectiveScale);
    if (textHighlightCtx) textHighlightCtx.scale(effectiveScale, effectiveScale);
    if (legacyWeergave) {
      annotationCtx.transform(...legacyWeergave);
      if (textHighlightCtx) textHighlightCtx.transform(...legacyWeergave);
    }
  }

  // Het canvas in paginaruimte: bij een gedraaide weergave liggen breedte en
  // hoogte anders dan op het scherm (raster en watermerken rekenen erin).
  // Screen-sized guides use logical zoom. Only backing dimensions need DPR.
  const pixelsPerPoint = useViewport ? vp.zoom * dpr : effectiveScale;
  const canvasW = annotationCanvas.width / pixelsPerPoint;
  const canvasH = annotationCanvas.height / pixelsPerPoint;
  let canvasInPagina = { x: 0, y: 0, width: canvasW, height: canvasH };
  if (vpGeo && vpGeo.rotatie) {
    canvasInPagina = rectNaarPagina(
      { x: -vp.offsetX / vp.zoom, y: -vp.offsetY / vp.zoom, width: canvasW, height: canvasH },
      vpGeo.paginaBreedte, vpGeo.paginaHoogte, vpGeo.rotatie,
    );
  } else if (legacyWeergave) {
    canvasInPagina = weergaveRectNaarPagina(curPage, canvasInPagina, doc);
  }

  // Draw grid overlay if enabled (BEFORE annotations, as a background pass).
  // Pass effectiveScale so the dot grid hides when too zoomed-out.
  if (state.preferences.showGrid) {
    drawGrid(annotationCtx, canvasInPagina.x + canvasInPagina.width, canvasInPagina.y + canvasInPagina.height, effectiveScale);
  }

  // Watermerken rekenen hun plek op de pagina uit de paginamaat. De viewport
  // kent die maat; zonder viewport is het canvas de pagina.
  const wmMaat = vpGeo
    ? { w: vpGeo.paginaBreedte, h: vpGeo.paginaHoogte }
    : { w: canvasInPagina.width, h: canvasInPagina.height };

  // Draw watermarks behind content
  renderWatermarksBehind(annotationCtx, curPage, wmMaat.w, wmMaat.h);

  // In de viewport tekent de paginaschilder tekstbewerkingen op het
  // paginacanvas (#669). Vraag alleen bij wijzigingen een nieuw frame.
  if (useViewport) vraagTekstBewerkingenOpPagina(vp, curPage);
  else drawTextEdits(annotationCtx, curPage);

  // Viewport culling: skip annotations outside the visible area for performance
  let vpX = 0, vpY = 0, vpW = canvasW, vpH = canvasH;
  if (useViewport) {
    // Vector mode: visible area in app-coords = screen area mapped through inverse transform
    // Screen (0,0) → app (-offsetX/zoom, -offsetY/zoom)
    // Screen (canvasW, canvasH) → app ((canvasW-offsetX)/zoom, (canvasH-offsetY)/zoom)
    // (in de weergaveruimte; bij een weergaverotatie daarna terug naar de pagina).
    vpX = -vp.offsetX / vp.zoom;
    vpY = -vp.offsetY / vp.zoom;
    // Generous margin
    const margin = 200 / vp.zoom;
    vpX -= margin; vpY -= margin; vpW += margin * 2; vpH += margin * 2;
    if (vpGeo.rotatie) {
      const r = rectNaarPagina({ x: vpX, y: vpY, width: vpW, height: vpH }, vpGeo.paginaBreedte, vpGeo.paginaHoogte, vpGeo.rotatie);
      vpX = r.x; vpY = r.y; vpW = r.width; vpH = r.height;
    }
  } else {
    const scrollContainer = document.getElementById('pdf-container');
    if (scrollContainer) {
      const scale = doc ? doc.scale : 1;
      vpX = scrollContainer.scrollLeft / scale;
      vpY = scrollContainer.scrollTop / scale;
      vpW = scrollContainer.clientWidth / scale;
      vpH = scrollContainer.clientHeight / scale;
      const margin = 200 / scale;
      vpX -= margin; vpY -= margin; vpW += margin * 2; vpH += margin * 2;
    }
    if (legacyWeergave) {
      const r = weergaveRectNaarPagina(curPage, { x: vpX, y: vpY, width: vpW, height: vpH }, doc);
      vpX = r.x; vpY = r.y; vpW = r.width; vpH = r.height;
    }
  }

  // Draw all annotations for current page (with viewport culling).
  // Text highlights go to the dedicated #text-highlight-canvas (CSS multiply
  // blend with #pdf-canvas below); everything else goes to #annotation-canvas.
  // One scale pass: annotations that look up their scale while drawing (walls,
  // bar series, hatches) share the scale sources collected once (#491).
  // Which annotations are on this page and in view is decided on the plain
  // objects (kale-lijst.js): that test runs for every annotation of the
  // document on every redraw. What is drawn is the store's own object.
  const kaal = kaleLijst(annotations);
  const mengDoorloop = maakMengDoorloop(() => _gemengdeGrenzen(kaal, curPage, vpX, vpY, vpW, vpH));
  metSchaalBronnen(() => kaal.forEach((kandidaat, index) => {
    if (kandidaat.page !== curPage) return;
    if (kandidaat.cloudVertex != null) syncCloudNote(annotations[index], kaal);
    if (_buitenBeeld(kandidaat, vpX, vpY, vpW, vpH)) return;
    // Een tekstmarkering met een andere mengmodus dan vermenigvuldigen mengt
    // zelf met de pagina; de markeerlaag kan alleen vermenigvuldigen.
    const blendMode = effectiveBlendMode(kandidaat);
    const gemengd = isGemengd(blendMode);
    if (gemengd && !(kandidaat.type === 'textHighlight' && textHighlightCtx && blendMode === 'multiply')) {
      _tekenGemengd(annotationCtx, annotations[index], null,
        textHighlightCanvas ? [{ canvas: textHighlightCanvas, op: 'multiply' }] : [], useViewport ? dpr : 1, mengDoorloop);
      return;
    }
    const targetCtx = (kandidaat.type === 'textHighlight' && blendMode === 'multiply' && textHighlightCtx)
      ? textHighlightCtx
      : annotationCtx;
    mengDoorloopVerouderd(mengDoorloop);
    // Wrap each annotation in save/restore to prevent clip leaks between annotations
    targetCtx.save();
    drawAnnotation(targetCtx, tekenObject(annotations, kandidaat, index));
    targetCtx.restore();
  }));

  annotationCtx.globalAlpha = 1;
  annotationCtx.globalCompositeOperation = 'source-over';
  if (textHighlightCtx) {
    textHighlightCtx.globalAlpha = 1;
    textHighlightCtx.globalCompositeOperation = 'source-over';
  }

  tekenStatusBadgesOpScherm(annotationCtx, annotations, curPage);

  // Draw watermarks in front of content
  renderWatermarksInFront(annotationCtx, curPage, wmMaat.w, wmMaat.h);
  drawPartHighlight(annotationCtx, doc?.id, curPage, pixelsPerPoint);

  // Draw polar ray + tooltip when an active polar snap is engaged
  if (state.lastSnapResult && state.lastSnapResult.type === 'polar') {
    _drawPolarOverlay(annotationCtx, state.lastSnapResult, effectiveScale);
  }
  // Snap indicator during interactive G-move/G-rotate sessions. Drawing
  // tools render theirs via the shape-preview pass, which never runs for
  // the select-tool — without this the session snaps invisibly.
  if ((state.gMoveMode || state.gRotateMode || state.isDragging) &&
      state.lastSnapResult && state.lastSnapResult.snapped &&
      state.lastSnapResult.type !== 'polar') {
    drawSnapIndicator(annotationCtx, state.lastSnapResult, effectiveScale);
  }
  // Inference guides of a move session (#519): tracking/extension/parallel/
  // polar lines, acquired points and the tooltip naming the inference.
  if (state.gMoveMode || state.isDragging) drawMoveInferenceOverlay(annotationCtx, curPage, effectiveScale);

  // Image alignment guides (edge/centre snap while moving, equal-width/height
  // while resizing). State-driven — same principle as the rubber-band and the
  // snap indicator above: drawn INSIDE the redraw so a viewport re-render can't
  // wipe them. The one-shot overlay in tool-dispatcher gives instant feedback
  // within a single mousemove; this pass keeps them visible across the
  // viewport's RAF re-renders. Guides are in app-space, matching the transform
  // already applied to annotationCtx.
  if (state._imageAlignGuides && state._imageAlignGuides.length > 0) {
    drawImageAlignGuides(annotationCtx, state._imageAlignGuides, effectiveScale);
  }

  // Draw selection highlight and handles (use selectedAnnotations array as source of truth)
  const _renderDoc = getActiveDocument();
  const selected = _renderDoc ? _renderDoc.selectedAnnotations : [];
  if (selected.length > 0) {
    const groep = state._groepSleep?.vak || groepsvak(selected);
    for (const ann of selected) {
      if (ann.page !== curPage) continue;
      drawSelectionHandles(annotationCtx, ann, { grepen: !groep });
    }
    if (groep?.page === curPage) tekenGroepsvak(annotationCtx, groep, schermSchaal(_renderDoc) || 1, state._groepSleep?.beweging);
  }

  // Interactive image-crop overlay (contextual "Afbeelding" tab → Croppen).
  // Drawn after selection handles so the crop rectangle sits on top.
  drawImageCropOverlay(annotationCtx, curPage);

  // Embedded image-removal tool highlights (issue #184).
  drawEmbeddedImageOverlay(annotationCtx, curPage);
  drawScanTextOverlay(annotationCtx, curPage);
  tekenRuimteGaten(annotationCtx, _renderDoc, curPage, effectiveScale);
  // Text cursor and selection of the proofreading mode (#508).
  drawProofreadingOverlay(annotationCtx, curPage, _renderDoc?.id, effectiveScale);

  // Blender-style 2D cursor (Shift+right-click places it; hidden until set).
  if (_renderDoc?.cursor2D && _renderDoc.cursor2D.page === curPage) {
    _draw2DCursor(annotationCtx, _renderDoc.cursor2D.x, _renderDoc.cursor2D.y, effectiveScale);
  }

  // Rubber-band selection marquee (state-driven so it can't be cleared by the
  // next redraw frame; gated to the page the drag started on).
  if (state.isRubberBanding && (state.rubberBandPage == null || state.rubberBandPage === curPage)) {
    drawRubberBand(annotationCtx, effectiveScale);
  }

  // Restore context
  annotationCtx.restore();
  if (textHighlightCtx) textHighlightCtx.restore();

  if (!lightweight) {
    // Update annotation count in status bar
    updateStatusAnnotations();

    // Update annotations list panel
    updateAnnotationsList();

    // Update quick access button states
    updateQuickAccessButtons();

    // Show/hide contextual ribbon tabs based on selection
    updateContextualTabs();
  }

  // Gesplitste weergave (#715): het andere paneel tekent de wijziging mee.
  meldSplit('annotatiesHertekend');
}

// Render annotations for a specific page (continuous mode)
// Rubber-band selection marquee. Drawn as part of the render/overlay pass —
// driven purely by state — so it survives every redraw frame. (It used to be
// hand-painted in select-tool AFTER calling redraw(), which raced the redraw
// and left the marquee visible on some gestures but not others.) The render
// context is already scaled to app/PDF space, so coords are app-space and
// stroke widths/dashes are divided by effectiveScale to stay screen-constant.
function drawRubberBand(ctx, effectiveScale) {
  if (!state.isRubberBanding) return;
  const sx = state.rubberBandStartX, sy = state.rubberBandStartY;
  const ex = state.rubberBandEndX, ey = state.rubberBandEndY;
  if (sx == null || sy == null || ex == null || ey == null) return;
  const x = Math.min(sx, ex), y = Math.min(sy, ey);
  const w = Math.abs(ex - sx), h = Math.abs(ey - sy);
  // Tekendrempel in schermpixels (was 0,5 paginapunt = 32 px bij 6400 %).
  const rbTekenMin = 0.5 / (effectiveScale > 0 ? effectiveScale : 1);
  if (w < rbTekenMin && h < rbTekenMin) return;
  const isCrossing = state.rubberBandMode === 'crossing';
  ctx.save();
  ctx.lineWidth = 1 / effectiveScale;
  if (isCrossing) {
    // drag-left → crossing (green, dashed)
    ctx.strokeStyle = '#10b981';
    ctx.fillStyle = 'rgba(16, 185, 129, 0.15)';
    ctx.setLineDash([4 / effectiveScale, 4 / effectiveScale]);
  } else {
    // drag-right → window (blue, solid)
    ctx.strokeStyle = '#3b82f6';
    ctx.fillStyle = 'rgba(59, 130, 246, 0.15)';
    ctx.setLineDash([]);
  }
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);
  ctx.setLineDash([]);
  ctx.restore();
}

// `renderOffset` (optioneel, in schaal-1-paginacoördinaten) verschuift de
// oorsprong: daarmee tekent een viewport-gebonden canvas alleen zijn eigen
// uitsnede van de pagina (zie de scherpe overlay hieronder).
// `pageDims` (optioneel, {w,h} in schaal-1-paginacoördinaten): volledige
// paginamaat voor de watermerken; zonder deze parameter wordt de canvasmaat
// gebruikt, wat bij een viewport-uitsnede te klein is.
// `opties` (optioneel): `{ uitvoer: true }` voor een afdruk, export of
// voorbeeld — dan geen selectiekader, grepen of andere bewerkingstoestand, en
// echte lijndiktes; `{ markeringen: false }` laat de annotatielaag weg
// ("Afdrukken: Document"). Zie rendering/uitvoer-lagen.js.
// `weergave` (optioneel, alleen op het scherm): matrix paginaruimte →
// weergaveruimte van een gedraaide weergave (#200, weergaveTransform()).
// Dan zijn `renderOffset`, `pageDims` en de canvasmaat weergavematen; de
// annotaties zelf blijven in de paginaruimte en draaien via deze matrix mee.
export function renderAnnotationsForPage(ctx, pageNum, width, height, overrideDpr, renderOffset, pageDims, opties, weergave) {
  const lagen = weergaveLagen(opties);
  // Alleen tijdens deze (synchrone) rendering, zodat drawAnnotation weet dat
  // er geen bewerkingstoestand in de uitvoer hoort.
  const vorigeLagen = _lagen;
  _lagen = opties ? lagen : null;
  try {
    tekenPaginaLagen(ctx, pageNum, width, height, overrideDpr, renderOffset, pageDims, lagen, weergave, opties?.snippetBitmaps);
  } finally {
    _lagen = vorigeLagen;
  }
}

function tekenPaginaLagen(ctx, pageNum, width, height, overrideDpr, renderOffset, pageDims, lagen, weergave, snippetBitmaps) {
  ctx.clearRect(0, 0, width, height);

  // Read scale and annotations from the active document directly
  const doc = getActiveDocument();
  const scale = doc ? schermSchaal(doc) : 1;
  const annotations = lagen.markeringen && doc ? doc.annotations : [];

  // Apply scale transformation for zooming (includes hi-DPI factor)
  const dpr = overrideDpr !== undefined ? overrideDpr : (window.devicePixelRatio || 1);
  const effectiveScale = scale * dpr;
  ctx.save();
  ctx.scale(effectiveScale, effectiveScale);
  if (renderOffset) ctx.translate(-renderOffset.x, -renderOffset.y);
  if (weergave) ctx.transform(...weergave);

  // Draw watermarks behind content. Gedraaide weergave: de watermerken
  // staan in de paginaruimte en rekenen dus met de paginamaat.
  let wmW = pageDims ? pageDims.w : width / effectiveScale;
  let wmH = pageDims ? pageDims.h : height / effectiveScale;
  if (weergave) {
    const m = paginaMaat(pageNum, doc);
    if (m) { wmW = m.breedte; wmH = m.hoogte; }
  }
  if (lagen.watermerken) renderWatermarksBehind(ctx, pageNum, wmW, wmH);

  // Draw text edits (cover-and-replace)
  if (lagen.tekstbewerkingen) drawTextEdits(ctx, pageNum);

  // Viewport-culling. Dit canvas dekt alleen de zichtbare uitsnede van de
  // pagina (zie setupContinuousAnnotationCanvas); alles daarbuiten kostte tot
  // nu toe wél een volledige drawAnnotation.
  const cullMarge = 200 / (effectiveScale || 1);
  let cvX = (renderOffset ? renderOffset.x : 0) - cullMarge;
  let cvY = (renderOffset ? renderOffset.y : 0) - cullMarge;
  let cvW = width / effectiveScale + cullMarge * 2;
  let cvH = height / effectiveScale + cullMarge * 2;
  if (weergave) {
    // De uitsnede is een stuk van de gedraaide pagina: terug naar de pagina.
    const r = weergaveRectNaarPagina(pageNum, { x: cvX, y: cvY, width: cvW, height: cvH }, doc);
    cvX = r.x; cvY = r.y; cvW = r.width; cvH = r.height;
  }

  const kaal = kaleLijst(annotations);
  const mengDoorloop = maakMengDoorloop(() => _gemengdeGrenzen(kaal, pageNum, cvX, cvY, cvW, cvH));
  metSchaalBronnen(() => kaal.forEach((kandidaat, index) => {
    if (kandidaat.page !== pageNum) return;
    if (kandidaat.cloudVertex != null) syncCloudNote(annotations[index], kaal);
    if (_buitenBeeld(kandidaat, cvX, cvY, cvW, cvH)) return;
    if (isGemengd(effectiveBlendMode(kandidaat)) && _paginaOnder(ctx.canvas)) {
      _tekenGemengd(ctx, annotations[index], snippetBitmaps, [], 1, mengDoorloop);
      return;
    }
    mengDoorloopVerouderd(mengDoorloop);
    drawAnnotation(ctx, tekenObject(annotations, kandidaat, index), snippetBitmaps);
  }));

  if (lagen.schermlijndikte && lagen.markeringen) tekenStatusBadgesOpScherm(ctx, annotations, pageNum);

  // Draw watermarks in front of content
  if (lagen.watermerken) renderWatermarksInFront(ctx, pageNum, wmW, wmH);

  // Vanaf hier alleen bewerkingstoestand: die hoort niet in een afdruk,
  // export of voorbeeld (lagen.selectie en lagen.bewerkhulp).
  // Blender-achtige 2D-cursor (Shift+rechtsklik). Werd alleen in het
  // enkelpagina-pad getekend; in de doorlopende weergave plaatste de klik hem
  // dus onzichtbaar. Zelfde gate op de pagina als de enkelpagina-render.
  if (lagen.bewerkhulp && doc?.cursor2D && doc.cursor2D.page === pageNum) {
    _draw2DCursor(ctx, doc.cursor2D.x, doc.cursor2D.y, effectiveScale);
  }

  if (lagen.bewerkhulp) drawPartHighlight(ctx, doc?.id, pageNum, effectiveScale);

  // Selectie-omranding en grippunten. Dit pad tekende ze niet, waardoor een
  // selectie in de doorlopende weergave onzichtbaar bleef: geen grippunten op
  // tekstblokken en geen visuele bevestiging na knippen/plakken. Zelfde bron
  // (selectedAnnotations) en zelfde volgorde als de enkelpagina-render.
  const selected = lagen.selectie && doc ? doc.selectedAnnotations : [];
  if (selected && selected.length > 0) {
    const groep = state._groepSleep?.vak || groepsvak(selected);
    for (const ann of selected) {
      if (ann.page !== pageNum) continue;
      drawSelectionHandles(ctx, ann, { grepen: !groep });
    }
    if (groep?.page === pageNum) tekenGroepsvak(ctx, groep, schermSchaal(doc) || 1, state._groepSleep?.beweging);
  }

  // Move session (continuous): snap indicator and inference guides (#519) on
  // the page of the moved selection — this path never drew them before.
  if (lagen.bewerkhulp && (state.gMoveMode || state.isDragging)) {
    const snap = state.lastSnapResult;
    if (snap && snap.snapped && snap.type !== 'polar' && snap.page === pageNum) {
      drawSnapIndicator(ctx, snap, effectiveScale);
    }
    drawMoveInferenceOverlay(ctx, pageNum, effectiveScale);
  }

  // Rubber-band selection marquee on the page the drag started on (continuous).
  if (lagen.bewerkhulp && state.isRubberBanding && state.rubberBandPage === pageNum) {
    drawRubberBand(ctx, effectiveScale);
  }

  // Image alignment guides on the page being edited (continuous). Same
  // state-driven principle as single-page mode: drawn here so the viewport's
  // RAF re-render can't wipe them.
  if (lagen.bewerkhulp && state._imageAlignGuides && state._imageAlignGuides.length > 0 &&
      state._imageAlignGuidesPage === pageNum) {
    drawImageAlignGuides(ctx, state._imageAlignGuides, effectiveScale);
  }

  if (lagen.bewerkhulp) {
    // Where the Room tool found the walls open (#1610).
    tekenRuimteGaten(ctx, doc, pageNum, effectiveScale);
    // Interactive image-crop overlay for the page being cropped (continuous).
    drawImageCropOverlay(ctx, pageNum);

    // Embedded image-removal tool highlights (issue #184).
    drawEmbeddedImageOverlay(ctx, pageNum);
    drawScanTextOverlay(ctx, pageNum);
    drawProofreadingOverlay(ctx, pageNum, doc?.id, effectiveScale);
  }

  // Restore context
  ctx.restore();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

// ── Scherpe annotatie-overlay (doorlopende weergave, hoge zoom) ─────────────
// Het basis-annotatiecanvas per pagina is gecapt op een vaste as-limiet (zie
// setupContinuousAnnotationCanvas in renderer.js): boven ~700% zoom wordt het
// CSS-opgerekt en dus korrelig. Annotaties zijn vectorwerk, dus we leggen er
// bij hoge zoom een tweede canvas overheen dat ALLEEN de zichtbare uitsnede
// van de pagina op volle resolutie tekent (viewport-groot, dus altijd binnen
// de canvaslimieten). pointer-events: none — hit-testing blijft op het
// basiscanvas. Het basiscanvas wordt dan leeggemaakt zodat halftransparante
// annotaties niet dubbel composieten.
// UITGESCHAKELD (2026-09-01) — zie SCHERPE_OVERLAYS_ACTIEF in renderer.js:
// extra overlay-lagen lieten de paginacanvas zelf wit rasteren op zware
// bladen. Basiscanvas tekent weer gewoon zelf (korrelig boven ~700%, maar
// altijd correct) tot het herontwerp zonder extra lagen.
const SCHERPE_ANN_OVERLAY_ACTIEF = false;

export function updateContinuousSharpOverlay(wrapper, pageNum) {
  if (!SCHERPE_ANN_OVERLAY_ACTIEF) {
    wrapper?.querySelectorAll('.annotation-canvas-sharp').forEach((c) => c.remove());
    return;
  }
  const container = document.getElementById('pdf-container');
  const baseCanvas = wrapper?.querySelector('.annotation-canvas');
  const cc = wrapper?.querySelector('.canvas-container-cont');
  if (!container || !baseCanvas || !cc) return;
  const dpr = window.devicePixelRatio || 1;
  const backingScale = parseFloat(baseCanvas.dataset.backingScale);
  let sharp = cc.querySelector('.annotation-canvas-sharp');
  // Basiscanvas op volle resolutie? Dan is er niets te verscherpen.
  if (!Number.isFinite(backingScale) || backingScale >= dpr - 0.01) {
    if (sharp) sharp.style.display = 'none';
    return;
  }
  const contRect = container.getBoundingClientRect();
  const ccRect = cc.getBoundingClientRect();
  // Zichtbare uitsnede van de pagina in CSS-px (relatief aan de pagina).
  const visLinks = Math.max(0, contRect.left - ccRect.left);
  const visBoven = Math.max(0, contRect.top - ccRect.top);
  const visRechts = Math.min(ccRect.width, contRect.right - ccRect.left);
  const visOnder = Math.min(ccRect.height, contRect.bottom - ccRect.top);
  const visB = visRechts - visLinks;
  const visH = visOnder - visBoven;
  if (visB <= 0 || visH <= 0) {
    if (sharp) sharp.style.display = 'none';
    return;
  }
  if (!sharp) {
    sharp = document.createElement('canvas');
    sharp.className = 'annotation-canvas-sharp';
    sharp.style.position = 'absolute';
    sharp.style.pointerEvents = 'none';
    baseCanvas.insertAdjacentElement('afterend', sharp);
  }
  sharp.width = Math.max(1, Math.floor(visB * dpr));
  sharp.height = Math.max(1, Math.floor(visH * dpr));
  sharp.style.width = `${visB}px`;
  sharp.style.height = `${visH}px`;
  sharp.style.left = `${visLinks}px`;
  sharp.style.top = `${visBoven}px`;
  sharp.style.display = '';
  // z-orde meebewegen met het basiscanvas (editText verlaagt die tijdelijk).
  sharp.style.zIndex = baseCanvas.style.zIndex || '';
  const doc = getActiveDocument();
  const scale = doc ? doc.scale : 1;
  renderAnnotationsForPage(
    sharp.getContext('2d'), pageNum, sharp.width, sharp.height, dpr,
    { x: visLinks / scale, y: visBoven / scale },
    undefined, undefined, weergaveTransform(pageNum, doc),
  );
  // Basis leegmaken: de overlay dekt het zichtbare deel al scherp af.
  const bctx = baseCanvas.getContext('2d');
  bctx.clearRect(0, 0, baseCanvas.width, baseCanvas.height);
}

// Verberg alle scherpe overlays (tijdens een zoomgebaar kloppen positie en
// uitsnede niet meer; de eerstvolgende settle-hertekening zet ze terug).
export function hideContinuousSharpOverlays() {
  document.querySelectorAll('.annotation-canvas-sharp').forEach((c) => { c.style.display = 'none'; });
}

// Ververs de overlays van alle zichtbare pagina's (na zoom-/scroll-settle en
// na annotatiewijzigingen).
export function updateAllContinuousSharpOverlays() {
  // De scherpe-overlaylaag staat uit; zonder deze poort deed elke aanroep
  // alsnog een getBoundingClientRect per pagina (geforceerde layout-reflow)
  // voor werk dat direct weer terugkeert.
  if (!SCHERPE_ANN_OVERLAY_ACTIEF) return;
  const container = document.getElementById('pdf-container');
  if (!container) return;
  const contRect = container.getBoundingClientRect();
  document.querySelectorAll('#continuous-container .page-wrapper').forEach((wrapper) => {
    const pageNum = parseInt(wrapper.dataset.page, 10);
    if (!pageNum) return;
    const r = wrapper.getBoundingClientRect();
    if (r.top < contRect.bottom && r.bottom > contRect.top) {
      updateContinuousSharpOverlay(wrapper, pageNum);
    } else {
      const sharp = wrapper.querySelector('.annotation-canvas-sharp');
      if (sharp) sharp.style.display = 'none';
    }
  });
}

// Redraw all pages in continuous mode.
// lightweight=true tijdens slepen/resizen: alleen de zichtbare pagina's
// hertekenen en de ribbon-/knoppen-verversing overslaan. Zonder die vlag
// draaide elke muisbeweging een volledige annotatie-scan per pagina — op een
// document van 200 bladen is dat 200x de hele array per frame.
export function redrawContinuous(lightweight = false) {
  const _cullContainer = lightweight ? document.getElementById('pdf-container') : null;
  const _cullRect = _cullContainer ? _cullContainer.getBoundingClientRect() : null;
  const CULL_MARGE_PX = 200;
  const pageWrappers = document.querySelectorAll('.page-wrapper');
  pageWrappers.forEach(wrapper => {
    if (_cullRect) {
      const r = wrapper.getBoundingClientRect();
      if (r.bottom < _cullRect.top - CULL_MARGE_PX || r.top > _cullRect.bottom + CULL_MARGE_PX) return;
    }
    const pageNum = parseInt(wrapper.dataset.page);
    const canvas = wrapper.querySelector('.annotation-canvas');
    if (canvas) {
      const ctx = canvas.getContext('2d');
      // Viewport-gebonden uitsnede (zie setupContinuousAnnotationCanvas):
      // backing-schaal en clip-offset meegeven zodat de tekening exact op de
      // uitsnede past.
      const backingScale = parseFloat(canvas.dataset.backingScale);
      const doc = getActiveDocument();
      const schaal = (doc && doc.scale) || 1;
      const cc = canvas.parentElement;
      const ccW = cc ? parseFloat(cc.style.width) || cc.getBoundingClientRect().width : 0;
      const ccH = cc ? parseFloat(cc.style.height) || cc.getBoundingClientRect().height : 0;
      renderAnnotationsForPage(ctx, pageNum, canvas.width, canvas.height,
        Number.isFinite(backingScale) ? backingScale : undefined,
        { x: (parseFloat(canvas.dataset.clipX) || 0) / schaal, y: (parseFloat(canvas.dataset.clipY) || 0) / schaal },
        ccW > 0 && ccH > 0 ? { w: ccW / schaal, h: ccH / schaal } : undefined,
        undefined, weergaveTransform(pageNum, doc));
    }
  });
  updateAllContinuousSharpOverlays();

  if (!lightweight) {
    // Update quick access button states
    updateQuickAccessButtons();

    // Show/hide contextual ribbon tabs based on selection
    updateContextualTabs();
  }

  // Gesplitste weergave (#715): het andere paneel tekent de wijziging mee.
  meldSplit('annotatiesHertekend');
}
