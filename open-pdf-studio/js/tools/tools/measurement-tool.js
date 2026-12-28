import { state, getActiveDocument } from '../../core/state.js';
import { metBladmaat } from '../../annotations/bladmaat-app.js';
import { cloneAnnotation } from '../../annotations/factory.js';
import { recordModify } from '../../core/undo-manager.js';
import { getMeasureScale, maatlijnTekst, expandArcPoints, herberekenVlakMaat, vlakMeting, vlakZijdeTeksten, vlakTekst } from '../../annotations/measurement.js';
import { drawVlakZijdematen } from '../../annotations/rendering/measurements.js';
import { zijdeTekstGrootte } from '../../annotations/vlak-zijden.js';
import { applyToolTransform } from '../tool-context.js';
import { randkleurenUitVoorkeur } from '../../annotations/fill-utils.js';
import { zetRechtopRond, weergaveVectorNaarPagina, paginaVectorNaarWeergave } from '../../pdf/weergave-ruimte.js';
import { isKlikSleep } from '../../annotations/minimummaat.js';
import { rechthoekPunten, rechthoekEindUitTekst } from './meetvlak-rechthoek.js';
import { documentHeeftSchaal } from '../../annotations/schaal-op-punt.js';
import { handmatigeSchaal } from '../../annotations/eenhedenstelsel.js';
import { meldMetingZonderSchaal } from '../meting-zonder-schaal.js';
import { zonderDubbelEindpunt } from './dubbelklik-afronden.js';
import { herarmeerLengteInvoer } from '../punt-invoer.js';
import { maatlijnAfstand } from './maatlijn-afstand.js';
import {
  enterTypeLengthMode,
  exitTypeLengthMode,
  setTypeLengthStart,
  applyToEndpoint,
  typeLengthHasBuffer,
  typeLengthBuffer,
  setTypeLengthTabSeparator,
} from '../type-length-input.js';

// Last cursor position for measurement tools — used when Enter commits at
// typed length so we know the direction.
const _measureCursor = { x: 0, y: 0 };

// Direction anchors frozen at the moment the user starts TYPING a length —
// keeps a Shift-straightened segment straight while typing digits (Shift
// can't stay held for numbers). Cleared when the buffer empties or the
// segment commits. One for the dimension click-2 flow, one for the
// area/perimeter multi-click flow.
const _dimDirLock = { x: null, y: null };
const _macDirLock = { x: null, y: null };
// Previous-frame preview point for the multi-click flow (the lock anchor —
// captured BEFORE the first typed character arrived).
const _macPrev = { x: 0, y: 0 };

// Default hatch options for area measurement preview (red diagonal lines at 45°)
const DEFAULT_AREA_HATCH = { pattern: 'diagonal-left', color: '#ff0000', scale: 100, angle: 0 };

// Arc mode state for area measurement (press 'A' to toggle)
const arcState = { active: false, bulge: 0.3 };

/**
 * Measurement tools — measureDistance (3-click dimension), measureArea, measurePerimeter
 */
export const measureDistanceTool = {
  name: 'measureDistance',
  cursor: 'crosshair',

  onPointerDown(ctx, e) {
    const { x, y, state, scale } = ctx;

    // Right-click cancels (shared routine, also used by Escape)
    if (e.button === 2) {
      _cancelDimensionDrawing(ctx);
      return;
    }

    const snap = ctx.snap(x, y, null, state.dimPoints);
    const dimX = snap.snapped ? snap.x : x;
    const dimY = snap.snapped ? snap.y : y;

    if (state.dimPoints.length === 0) {
      // Click 1: first measurement point
      state.dimPoints.push({ x: dimX, y: dimY });
      state.isDrawingDimension = true;
      enterTypeLengthMode(dimX, dimY);
      state._typeLengthCommit = (length) => _commitMeasureDistanceClick2(ctx, e);
    } else if (state.dimPoints.length === 1) {
      // Click 2: second measurement point
      let pt2X = dimX, pt2Y = dimY;
      // Honor typed length if buffer active — along the LOCKED direction
      // (the preview already applied it into _measureCursor).
      if (typeLengthHasBuffer()) {
        const last = state.dimPoints[0];
        const dirX = _dimDirLock.x ?? _measureCursor.x;
        const dirY = _dimDirLock.y ?? _measureCursor.y;
        const ep = applyToEndpoint(last.x, last.y, dirX, dirY);
        pt2X = ep.x; pt2Y = ep.y;
        _dimDirLock.x = null; _dimDirLock.y = null;
        // Skip further snap-modifications
        state.dimPoints.push({ x: pt2X, y: pt2Y });
        exitTypeLengthMode();
        state._typeLengthCommit = null;
        return;
      }
      // Apply Shift+angle snap (same logic as preview)
      const prefs = state.preferences;
      if (!snap.snapped && e.shiftKey && prefs.enableAngleSnap) {
        const last = state.dimPoints[0];
        const adx = dimX - last.x, ady = dimY - last.y;
        const alen = Math.sqrt(adx * adx + ady * ady);
        const aangle = Math.atan2(ady, adx) * (180 / Math.PI);
        const asnapped = ctx.snapAngle(aangle, prefs.angleSnapDegrees) * (Math.PI / 180);
        pt2X = last.x + alen * Math.cos(asnapped);
        pt2Y = last.y + alen * Math.sin(asnapped);
      }
      const dx = pt2X - state.dimPoints[0].x;
      const dy = pt2Y - state.dimPoints[0].y;
      if (Math.sqrt(dx * dx + dy * dy) < 3 / scale) return;
      let finalPt = { x: pt2X, y: pt2Y };
      if (e.ctrlKey) finalPt = ctx.snapDistanceTo10(state.dimPoints[0].x, state.dimPoints[0].y, pt2X, pt2Y);
      state.dimPoints.push(finalPt);
      // The typed-length hint belongs between the first and the second point;
      // only the typed route removed it, so it stayed after a mouse click (#1648).
      exitTypeLengthMode();
      state._typeLengthCommit = null;
    } else if (state.dimPoints.length === 2) {
      // Click 3 places the dimension line: its side and its distance to the
      // measured points (#1650). The preference measureDistFixedOffset (PDF
      // points) keeps a fixed distance, with the click only picking the side.
      const p1 = state.dimPoints[0];
      const p2 = state.dimPoints[1];
      const lineAngle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      const perpX = -Math.sin(lineAngle);
      const perpY = Math.cos(lineAngle);
      const perpDist = maatlijnAfstand(p1, p2, { x: dimX, y: dimY }, state.preferences?.measureDistFixedOffset);
      const startX = p1.x + perpDist * perpX;
      const startY = p1.y + perpDist * perpY;
      const endX = p2.x + perpDist * perpX;
      const endY = p2.y + perpDist * perpY;

      const prefs = state.preferences;
      const currentPage = getActiveDocument()?.currentPage || 1;
      // Measured between the clicked points, where the scale source is looked
      // up too: the dimension line can now stand outside a scale region.
      const dist = ctx.calculateDistance(p1.x, p1.y, p2.x, p2.y, currentPage);
      // Schaal erven: heeft het document een schaalbron (schaalgebied,
      // schaalbalk, viewport, een viewport uit de PDF zelf of de
      // documentschaal uit de kalibratie, #554), dan neemt de maat haar schaal
      // daaruit (calculateDistance zoekt de bron op het gemeten punt). De
      // handmatige voorkeursschaal geldt alleen zonder enige bron.
      // In het imperiale stelsel telt de onaangeroerde standaard (1 per punt,
      // mm) niet als handmatige schaal (#1158): dan de maat op papier in inches.
      const hasScaleSource = documentHeeftSchaal(getActiveDocument());
      const handmatig = hasScaleSource ? null : handmatigeSchaal(prefs, 'measureDist');
      const dimScale = handmatig ? handmatig.scale : 0;
      const dimUnit = handmatig ? handmatig.unit : dist.unit;
      // mm shows whole numbers (no decimals); other units use the user pref.
      const dimPrecision = (dimUnit === 'mm') ? 0
        : (prefs.measureDistDimPrecision != null ? prefs.measureDistDimPrecision : 2);
      // Getalopmaak automatisch (measureFraction niet gezet, core/maat-opmaak.js):
      // met de schaal van de pagina volgt de maat de opmaak van de viewport
      // (`dist.opmaak`, /D in de PDF), ook als die later verandert.
      const opmaakDrager = { measurePrecision: dimPrecision };
      let mText;
      if (dimScale) {
        const pixelDist = Math.sqrt((endX - startX) ** 2 + (endY - startY) ** 2);
        mText = maatlijnTekst({ ...opmaakDrager, measureScale: dimScale }, { value: pixelDist * dimScale, unit: dimUnit });
      } else {
        mText = maatlijnTekst(opmaakDrager, dist);
      }
      const ann = ctx.createAnnotation(metBladmaat({
        type: 'measureDistance',
        page: currentPage,
        startX, startY, endX, endY,
        leaderStartX: p1.x, leaderStartY: p1.y,
        leaderEndX: p2.x, leaderEndY: p2.y,
        startHead: prefs.measureDistStartHead || 'openCircle',
        endHead: prefs.measureDistEndHead || 'openCircle',
        headSize: prefs.measureDistHeadSize || 12,
        color: prefs.measureDistStrokeColor,
        strokeColor: prefs.measureDistStrokeColor,
        lineWidth: prefs.measureDistLineWidth,
        fontSize: prefs.measureDistFontSize || undefined,
        dimType: prefs.measureDistDimType || undefined,
        dimExtension: prefs.measureDistDimExtension !== false, // default ON
        opacity: (prefs.measureDistOpacity || 100) / 100,
        measureShowLabel: prefs.measureDistShowLabel !== false,
        measureText: mText,
        measureValue: dist.value,
        measureUnit: dimUnit,
        measurePixels: dist.pixels,
        measureScale: dimScale || undefined,
        measurePrecision: dimPrecision,
      }));
      const doc = state.documents[state.activeDocumentIndex];
      if (doc) doc.annotations.push(ann);
      ctx.recordAdd(ann);
      state.dimPoints = [];
      state.isDrawingDimension = false;
      ctx.redraw();
      meldMetingZonderSchaal(getActiveDocument());

      // Auto-reset to select tool
      import("../../tools/manager.js").then(m => m.maybeRevertToSelect && m.maybeRevertToSelect());
    }
  },

  onPointerMove(ctx, e) {
    const { x, y, state, canvasCtx, scale } = ctx;
    _measureCursor.x = x; _measureCursor.y = y;
    if (!state.isDrawingDimension || state.dimPoints.length === 0) {
      _drawHoverSnap(ctx, x, y);
      return;
    }

    const prefs = state.preferences;
    const dimColor = prefs.measureDistStrokeColor || '#FF0000';
    const snap = ctx.snap(x, y, null, state.dimPoints);
    let dimSnapX = snap.snapped ? snap.x : x;
    let dimSnapY = snap.snapped ? snap.y : y;
    state.lastSnapResult = snap.snapped ? snap : null;
    // Shift+snap angle constraint
    if (!snap.snapped && e.shiftKey && prefs.enableAngleSnap) {
      const last = state.dimPoints[state.dimPoints.length - 1];
      const dx = x - last.x, dy = y - last.y;
      const len = Math.sqrt(dx * dx + dy * dy);
      const angle = Math.atan2(dy, dx) * (180 / Math.PI);
      const snapped = ctx.snapAngle(angle, prefs.angleSnapDegrees) * (Math.PI / 180);
      dimSnapX = last.x + len * Math.cos(snapped);
      dimSnapY = last.y + len * Math.sin(snapped);
    }

    // Type-length for the click-2 preview, with DIRECTION LOCK: the first
    // buffered character freezes the current (possibly Shift-straightened)
    // direction; mouse movement no longer changes it while typing.
    if (typeLengthHasBuffer() && state.dimPoints.length === 1) {
      if (_dimDirLock.x == null) {
        _dimDirLock.x = _measureCursor.x;
        _dimDirLock.y = _measureCursor.y;
      }
      const last = state.dimPoints[0];
      const ep = applyToEndpoint(last.x, last.y, _dimDirLock.x, _dimDirLock.y);
      dimSnapX = ep.x; dimSnapY = ep.y;
      state.lastSnapResult = null;
    } else if (!typeLengthHasBuffer()) {
      _dimDirLock.x = null;
      _dimDirLock.y = null;
    }

    // Track the SNAPPED cursor (object/shift-angle/lock applied) as the
    // direction anchor for Enter-committed typed lengths.
    _measureCursor.x = dimSnapX;
    _measureCursor.y = dimSnapY;

    ctx.redraw();
    canvasCtx.save();
    applyToolTransform(canvasCtx);
    canvasCtx.strokeStyle = dimColor;
    canvasCtx.lineWidth = prefs.measureDistLineWidth || 1;
    canvasCtx.globalAlpha = (prefs.measureDistOpacity || 100) / 100;
    canvasCtx.setLineDash([]);

    const p1 = state.dimPoints[0];
    const sHead = prefs.measureDistStartHead || 'openCircle';
    const eHead = prefs.measureDistEndHead || 'openCircle';
    const { headSize: hSize, fontSize: fSize, lineWidth: lijn } = metBladmaat({
      type: 'measureDistance',
      headSize: prefs.measureDistHeadSize || 12,
      fontSize: prefs.measureDistFontSize || undefined,
      lineWidth: prefs.measureDistLineWidth || 1,
    });
    canvasCtx.lineWidth = lijn;
    const dimExt = prefs.measureDistDimExtension !== false; // default ON
    // Zelfde regel als bij het vastleggen: elke schaalbron van het document,
    // ook de kalibratie en de viewports uit de PDF (#554), gaat voor de
    // handmatige voorkeursschaal.
    const hasScaleSourcePreview = documentHeeftSchaal(getActiveDocument());
    const handmatig = hasScaleSourcePreview ? null : handmatigeSchaal(prefs, 'measureDist');
    const dimScale = handmatig ? handmatig.scale : 0;
    const dimUnit = handmatig ? handmatig.unit : '';
    // mm shows whole numbers (no decimals); other units use the user pref.
    const dimPrecision = (dimUnit === 'mm') ? 0
      : (prefs.measureDistDimPrecision != null ? prefs.measureDistDimPrecision : 2);

    // Dezelfde tekst als de maat die straks ontstaat (core/maat-opmaak.js).
    function dimMeasureText(sx, sy, ex, ey) {
      if (prefs.measureDistShowLabel === false) return '';
      if (dimScale) {
        const pixelDist = Math.sqrt((ex - sx) ** 2 + (ey - sy) ** 2);
        return maatlijnTekst({ measurePrecision: dimPrecision, measureScale: dimScale }, { value: pixelDist * dimScale, unit: dimUnit });
      }
      const d = ctx.calculateDistance(sx, sy, ex, ey, getActiveDocument()?.currentPage);
      return maatlijnTekst({ measurePrecision: dimPrecision }, d);
    }

    if (state.dimPoints.length === 1) {
      if (e.ctrlKey) {
        const s = ctx.snapDistanceTo10(p1.x, p1.y, dimSnapX, dimSnapY);
        dimSnapX = s.x; dimSnapY = s.y;
      }
      ctx.drawDimension(canvasCtx, {
        startX: p1.x, startY: p1.y, endX: dimSnapX, endY: dimSnapY,
        startHead: sHead, endHead: eHead, headSize: hSize, fontSize: fSize,
        color: dimColor, measureText: dimMeasureText(p1.x, p1.y, dimSnapX, dimSnapY)
      });
    } else if (state.dimPoints.length === 2) {
      const p2 = state.dimPoints[1];
      const lineAngle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      const perpX = -Math.sin(lineAngle);
      const perpY = Math.cos(lineAngle);
      // Same rule as the click-3 commit, so the preview matches the result.
      const perpDist = maatlijnAfstand(p1, p2, { x: dimSnapX, y: dimSnapY }, prefs.measureDistFixedOffset);
      const dStartX = p1.x + perpDist * perpX;
      const dStartY = p1.y + perpDist * perpY;
      const dEndX = p2.x + perpDist * perpX;
      const dEndY = p2.y + perpDist * perpY;
      ctx.drawDimension(canvasCtx, {
        startX: dStartX, startY: dStartY, endX: dEndX, endY: dEndY,
        leaderStartX: p1.x, leaderStartY: p1.y, leaderEndX: p2.x, leaderEndY: p2.y,
        startHead: sHead, endHead: eHead, headSize: hSize, fontSize: fSize,
        extension: dimExt,
        color: dimColor, measureText: dimMeasureText(p1.x, p1.y, p2.x, p2.y)
      });
    }

    canvasCtx.globalAlpha = 1;
    canvasCtx.restore();
    if (snap.snapped) {
      ctx.drawSnapIndicator(snap);
    }
  },

  // Escape (GitHub #273): zelfde annulering als rechtermuisklik. De
  // keyboard-handler schakelt daarna naar de selectietool.
  onEscape(ctx) {
    return _cancelDimensionDrawing(ctx);
  },

  // Ctrl+Z / Ctrl+Y op de geklikte punten (#1599).
  puntStand() {
    return { points: state.dimPoints || [] };
  },

  zetPuntStand(ctx, stand) {
    state.dimPoints = stand.points;
    state.isDrawingDimension = stand.points.length > 0;
    _dimDirLock.x = null; _dimDirLock.y = null;
    // Met twee punten kiest de derde klik alleen de kant: geen lengte meer.
    herarmeerLengteInvoer(stand.points.length === 1 ? stand.points : [],
      () => _commitMeasureDistanceClick2(ctx, {}));
    ctx.redraw();
  },

  onDeactivate(ctx) {
    const { state } = ctx;
    if (state.isDrawingDimension) {
      state.dimPoints = [];
      state.isDrawingDimension = false;
      ctx.redraw();
    }
    exitTypeLengthMode();
    state._typeLengthCommit = null;
  },
};

// Gedeelde annuleerroutine voor de dimensie-flow: rechtermuisklik én Escape
// gooien de tot-nu-toe geklikte dimensiepunten weg. Retourneert true als er
// daadwerkelijk een dimensie in aanbouw was.
function _cancelDimensionDrawing(ctx) {
  const { state } = ctx;
  const hadDrawing = state.isDrawingDimension || (state.dimPoints && state.dimPoints.length > 0);
  state.dimPoints = [];
  state.isDrawingDimension = false;
  _dimDirLock.x = null; _dimDirLock.y = null;
  ctx.redraw();
  return !!hadDrawing;
}

// Helper: Enter pressed in measureDistance with one point + buffered length.
function _commitMeasureDistanceClick2(ctx, e) {
  const { state } = ctx;
  if (!state.dimPoints || state.dimPoints.length !== 1) return;
  const last = state.dimPoints[0];
  const ep = applyToEndpoint(last.x, last.y, _measureCursor.x, _measureCursor.y);
  state.dimPoints.push({ x: ep.x, y: ep.y });
  _dimDirLock.x = null; _dimDirLock.y = null;
  exitTypeLengthMode();
  state._typeLengthCommit = null;
  ctx.redraw();
}

// ── Meetvlak als rechthoek in twee klikken (#1374) ──────────────────────────
// Schakelaar in het lint (voorkeur measureAreaRectangle, standaard uit). Klik
// de eerste hoek, dan klik of sleep naar de overliggende hoek; of typ breedte
// en diepte (`5400,3600`, of `5400` Tab `3600`) + Enter. Het resultaat gaat
// door dezelfde aanmaakroutine als de veelhoek, dus label, omtrek, schaal,
// eenheid, hoeveelheden en bewerken volgen vanzelf. De veelhoekwerkwijze is
// ongewijzigd: staat de schakelaar uit, of is er al een veelhoek begonnen,
// dan doet dit niets.
const _rechthoek = { actief: false, start: null, cursor: null, eersteDruk: false };

function _rechthoekBezig(state) {
  if (_rechthoek.actief) return true;
  if (state.preferences?.measureAreaRectangle !== true) return false;
  const veelhoekBezig = (state.measurePoints && state.measurePoints.length > 0)
    || state.measurePhase === 'holes';
  return !veelhoekBezig;
}

function _rechthoekStop(ctx) {
  if (!_rechthoek.actief) return;
  _rechthoek.actief = false;
  _rechthoek.start = null;
  _rechthoek.cursor = null;
  _rechthoek.eersteDruk = false;
  exitTypeLengthMode();
  if (ctx?.state) ctx.state._typeLengthCommit = null;
  if (ctx?.state) ctx.state.lastSnapResult = null;
  if (ctx?.redraw) ctx.redraw();
}

// De tegenoverliggende hoek: de getypte maten, anders de gesnapte cursor.
function _rechthoekEind(ctx, x, y) {
  const start = _rechthoek.start;
  const buf = typeLengthBuffer();
  if (buf) {
    const page = getActiveDocument()?.currentPage || 1;
    const schaal = getMeasureScale(page, start.x, start.y);
    const eind = rechthoekEindUitTekst({
      buffer: buf, eenheid: schaal.unit, start, cursor: { x, y }, ppu: schaal.pixelsPerUnit || 1,
      naarWeergave: (dx, dy) => paginaVectorNaarWeergave(dx, dy),
      naarPagina: (du, dv) => weergaveVectorNaarPagina(du, dv),
    });
    if (eind) return { eind, snap: null };
  }
  const snap = ctx.snap(x, y, null, [start]);
  return { eind: snap.snapped ? { x: snap.x, y: snap.y } : { x, y }, snap: snap.snapped ? snap : null };
}

function _rechthoekDown(ctx, e) {
  const { x, y, state } = ctx;
  if (e.button === 2) {
    // Rechtsklik annuleert een rechthoek in aanbouw.
    if (_rechthoek.actief) _rechthoekStop(ctx);
    return;
  }
  // De dubbelklik die de dispatcher doorgeeft hoort bij de veelhoek.
  if (e.detail === 2 || (e.button !== undefined && e.button !== 0)) return;
  if (!_rechthoek.actief) {
    const snap = ctx.snap(x, y, null, []);
    const start = snap.snapped ? { x: snap.x, y: snap.y } : { x, y };
    _rechthoek.actief = true;
    _rechthoek.start = start;
    _rechthoek.cursor = { x: start.x, y: start.y };
    _rechthoek.eersteDruk = true;
    enterTypeLengthMode(start.x, start.y);
    setTypeLengthTabSeparator(true);
    state._typeLengthCommit = () => _rechthoekVoltooi(ctx, _rechthoek.cursor.x, _rechthoek.cursor.y);
    ctx.redraw();
    return;
  }
  _rechthoekVoltooi(ctx, x, y);
}

function _rechthoekUp(ctx) {
  if (!_rechthoek.eersteDruk) return false;
  _rechthoek.eersteDruk = false;
  const start = _rechthoek.start;
  // Zonder sleep blijft de rechthoek wachten op de tweede klik (of getypte maten).
  if (isKlikSleep(ctx.x - start.x, ctx.y - start.y, ctx.scale)) return true;
  _rechthoekVoltooi(ctx, ctx.x, ctx.y);
  return true;
}

function _rechthoekVoltooi(ctx, x, y) {
  if (!_rechthoek.actief) return;
  const start = _rechthoek.start;
  const { eind } = _rechthoekEind(ctx, x, y);
  const punten = rechthoekPunten(start, eind);
  if (!punten) {
    // Zonder breedte of diepte ontstaat er niets; de eerste hoek blijft staan.
    if (ctx.redraw) ctx.redraw();
    return;
  }
  const doc = ctx.state.documents[ctx.state.activeDocumentIndex];
  const ann = ctx.createMeasureAreaAnnotation(punten);
  if (ann) { if (doc) doc.annotations.push(ann); ctx.recordAdd(ann); meldMetingZonderSchaal(doc); }
  _rechthoekStop(ctx);
  import('../../tools/manager.js').then(m => m.maybeRevertToSelect && m.maybeRevertToSelect());
}

function _rechthoekMove(ctx, e) {
  const { x, y, state, canvasCtx } = ctx;
  _measureCursor.x = x; _measureCursor.y = y;
  if (!_rechthoek.actief) { _drawHoverSnap(ctx, x, y); return; }
  _rechthoek.cursor = { x, y };
  const { eind, snap } = _rechthoekEind(ctx, x, y);
  state.lastSnapResult = snap;
  ctx.redraw();
  const punten = rechthoekPunten(_rechthoek.start, eind);
  if (!punten) { if (snap) ctx.drawSnapIndicator(snap); return; }
  const prefs = state.preferences;
  const kleur = randkleurenUitVoorkeur(prefs, 'measureArea', 'measureArea', '#FF0000').color;
  const randStijl = prefs.measureAreaBorderStyle || 'solid';
  const vulling = prefs.measureAreaFillNone ? 'none' : (prefs.measureAreaFillColor || null);
  canvasCtx.save();
  applyToolTransform(canvasCtx);
  canvasCtx.strokeStyle = kleur;
  canvasCtx.lineWidth = prefs.measureAreaLineWidth || 1;
  canvasCtx.globalAlpha = (prefs.measureAreaOpacity || 100) / 100;
  canvasCtx.lineCap = 'round';
  canvasCtx.lineJoin = 'round';
  ctx.drawMeasureAreaShape(canvasCtx, punten, kleur, canvasCtx.lineWidth, vulling, randStijl, undefined, DEFAULT_AREA_HATCH);
  const page = getActiveDocument()?.currentPage || 1;
  ctx.drawCentroidLabel(canvasCtx, punten, _nieuwVlakTekst(ctx.calculateArea(punten, undefined, page)), kleur);
  _voorvertoningZijdematen(canvasCtx, punten, kleur);
  canvasCtx.globalAlpha = 1;
  canvasCtx.restore();
  if (snap) ctx.drawSnapIndicator(snap);
}

export const measureAreaTool = {
  name: 'measureArea',
  cursor: 'crosshair',

  onPointerDown(ctx, e) {
    if (_rechthoekBezig(ctx.state)) { _rechthoekDown(ctx, e); return; }
    _measureMultiClickDown(ctx, e, 'measureArea');
  },

  onPointerMove(ctx, e) {
    if (_rechthoekBezig(ctx.state)) { _rechthoekMove(ctx, e); return; }
    _measureMultiClickMove(ctx, e, 'measureArea');
  },

  // Rechthoekmodus: een sleep van hoek naar hoek rondt bij het loslaten af.
  onPointerUp(ctx, e) {
    return _rechthoek.actief ? _rechthoekUp(ctx, e) : false;
  },

  // Ctrl+Z / Ctrl+Y op de hoekpunten (#1599). Tijdens een rechthoeksleep niet.
  puntStand() {
    return _rechthoek.actief ? null : _meetStand(true);
  },

  zetPuntStand(ctx, stand) {
    arcState.active = false;
    _zetMeetStand(ctx, 'measureArea', stand);
  },

  onKeyDown(ctx, e) {
    // Toggle arc mode with 'A' key during area drawing
    if ((e.key === 'a' || e.key === 'A') && state.measurePoints && state.measurePoints.length > 0) {
      e.preventDefault();
      arcState.active = !arcState.active;
      ctx.redraw();
    }
  },

  onWheel(ctx, e) {
    // Adjust arc bulge with mouse wheel while in arc mode
    if (arcState.active && state.measurePoints && state.measurePoints.length > 0) {
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.05 : 0.05;
      arcState.bulge = Math.max(-1, Math.min(1, arcState.bulge + delta));
      ctx.redraw();
    }
  },

  // Escape (GitHub #273): punten-tot-nu-toe committen met dezelfde
  // afrondroutines als rechtermuisklik (_finishMeasureWithHoles /
  // _finishMeasure); <3 punten → annuleren (dat doet _finishMeasure zelf).
  // De keyboard-handler schakelt daarna naar de selectietool.
  onEscape(ctx) {
    const { state } = ctx;
    arcState.active = false;
    // Rechthoek in aanbouw: Esc annuleert, er ontstaat niets.
    if (_rechthoek.actief) { _rechthoekStop(ctx); return true; }
    if (state.measurePhase === 'holes' && state.measureOuterPoints) {
      _finishMeasureWithHoles(ctx);
      return true;
    }
    if (state.measurePoints && state.measurePoints.length > 0) {
      _finishMeasure(ctx, 'measureArea');
      return true;
    }
    return false;
  },

  onDeactivate(ctx) {
    arcState.active = false;
    arcState.bulge = 0.3;
    _rechthoekStop(ctx);
    _measureDeactivate(ctx);
  },
};

export const measurePerimeterTool = {
  name: 'measurePerimeter',
  cursor: 'crosshair',

  onPointerDown(ctx, e) {
    _measureMultiClickDown(ctx, e, 'measurePerimeter');
  },

  onPointerMove(ctx, e) {
    _measureMultiClickMove(ctx, e, 'measurePerimeter');
  },

  // Ctrl+Z / Ctrl+Y op de punten (#1599).
  puntStand() {
    return _meetStand(false);
  },

  zetPuntStand(ctx, stand) {
    _zetMeetStand(ctx, 'measurePerimeter', stand);
  },

  // Escape (GitHub #273): zelfde afronding als rechtermuisklik — punten
  // committen (≥2) via _finishMeasure, anders annuleren. De keyboard-
  // handler schakelt daarna naar de selectietool.
  onEscape(ctx) {
    const { state } = ctx;
    if (state.measurePoints && state.measurePoints.length > 0) {
      _finishMeasure(ctx, 'measurePerimeter');
      return true;
    }
    return false;
  },

  onDeactivate(ctx) {
    _measureDeactivate(ctx);
  },
};

// Poolhoek-volgen (F10) werkt per zijde vanaf het laatst GEPLAATSTE hoekpunt,
// net als bij het lijngereedschap (#536). De dispatcher zet het poolanker bij
// elke klik op het klikpunt, vóór de tool het hoekpunt bepaalt; dat punt kan
// nog door de poolhoek, Shift, een getypte lengte of Ctrl verschuiven. Hier
// komt het anker terug op het echte laatste hoekpunt van de ring in aanbouw,
// en zonder punten is er geen anker (anders trekt het eerste punt naar een
// oud anker).
function _zetPoolAnker(ctx, punten) {
  if (punten && punten.length > 0) {
    const laatste = punten[punten.length - 1];
    if (ctx.setPolarAnchor) ctx.setPolarAnchor(laatste.x, laatste.y, ctx.pageNum);
  } else if (ctx.clearPolarAnchor) {
    ctx.clearPolarAnchor();
  }
}

// Shared helpers for area/perimeter
function _measureMultiClickDown(ctx, e, toolType) {
  const { x, y, state } = ctx;
  const prefs = state.preferences;
  const isArea = toolType === 'measureArea';

  // Right-click finishes
  if (e.button === 2) {
    if (isArea && state.measurePhase === 'holes') {
      // In holes phase: right-click finalizes the entire annotation
      _finishMeasureWithHoles(ctx);
    } else if (isArea && state.measurePoints && state.measurePoints.length >= 3) {
      // In outer phase with enough points: close outer and enter holes phase
      _closeOuterAndEnterHolesPhase(ctx, state);
    } else {
      _finishMeasure(ctx, toolType);
    }
    return;
  }

  // Double-click finishes (#1375), like polyline and polygon. The second real
  // click already added a duplicate vertex; it is dropped first.
  if (e.detail === 2) {
    if (!state.measurePoints) return;
    state.measurePoints = zonderDubbelEindpunt(state.measurePoints, ctx.scale);
    if (isArea && state.measurePhase === 'holes') {
      // A hole in progress (3+ points) closes; otherwise the area is committed.
      if (state.measurePoints.length >= 3) _closeCurrentHole(ctx, state);
      else _finishMeasureWithHoles(ctx);
    } else if (isArea && state.measurePoints.length >= 3) {
      // Same as Enter in Filled Area: close the outer contour and commit.
      _closeOuterAndEnterHolesPhase(ctx, state);
      _finishMeasureWithHoles(ctx);
    } else {
      _finishMeasure(ctx, toolType);
    }
    return;
  }

  if (!state.measurePoints) state.measurePoints = [];

  // Poolanker op het laatste hoekpunt, niet op het klikpunt van de dispatcher.
  _zetPoolAnker(ctx, state.measurePoints);

  // Object snap (including in-progress vertices)
  const allInProgressPoints = _getAllInProgressPoints(state, isArea);
  const snap = ctx.snap(x, y, null, allInProgressPoints, _loodlijnOpties(state));
  let ptX = snap.snapped ? snap.x : x;
  let ptY = snap.snapped ? snap.y : y;

  // Angle snap when Shift held (ortho) — FIRST, so a typed length below is
  // applied along the straightened direction instead of the raw diagonal.
  if (!snap.snapped && e.shiftKey && prefs.enableAngleSnap && state.measurePoints.length > 0) {
    const last = state.measurePoints[state.measurePoints.length - 1];
    const dx = x - last.x, dy = y - last.y;
    const length = Math.sqrt(dx * dx + dy * dy);
    const angle = Math.atan2(dy, dx) * (180 / Math.PI);
    const snapped = ctx.snapAngle(angle, prefs.angleSnapDegrees) * (Math.PI / 180);
    ptX = last.x + length * Math.cos(snapped);
    ptY = last.y + length * Math.sin(snapped);
  }

  // Type-length lock: when buffer is non-empty and we have a previous point,
  // constrain this click to the typed length along the LOCKED direction
  // (frozen at first keystroke) or, without a lock, the direction above.
  if (typeLengthHasBuffer() && state.measurePoints.length > 0) {
    const last = state.measurePoints[state.measurePoints.length - 1];
    const dirX = _macDirLock.x ?? ptX;
    const dirY = _macDirLock.y ?? ptY;
    const ep = applyToEndpoint(last.x, last.y, dirX, dirY);
    ptX = ep.x; ptY = ep.y;
    _macDirLock.x = null; _macDirLock.y = null;
  }

  // Ctrl: snap distance to nearest N units
  if (e.ctrlKey && state.measurePoints.length > 0) {
    const last = state.measurePoints[state.measurePoints.length - 1];
    const s = ctx.snapDistanceTo10(last.x, last.y, ptX, ptY);
    ptX = s.x; ptY = s.y;
  }

  // Close polygon when clicking near the first point
  if (isArea && state.measurePoints.length >= 3) {
    const first = state.measurePoints[0];
    const dx = ptX - first.x, dy = ptY - first.y;
    if (Math.sqrt(dx * dx + dy * dy) < 10 / ctx.scale) {
      if (state.measurePhase === 'holes') {
        // Close the current hole
        _closeCurrentHole(ctx, state);
      } else {
        // Close outer boundary and enter holes phase
        _closeOuterAndEnterHolesPhase(ctx, state);
      }
      return;
    }
  }

  // Store arc data if arc mode is active (only for measureArea)
  if (isArea && arcState.active) {
    state.measurePoints.push({ x: ptX, y: ptY, arc: true, bulge: arcState.bulge });
    arcState.active = false; // reset arc mode after placing point
  } else {
    state.measurePoints.push({ x: ptX, y: ptY });
  }
  // De volgende zijde begint bij dit hoekpunt (poolhoek-volgen).
  _zetPoolAnker(ctx, state.measurePoints);
  // Arm/refresh type-length anchor for next segment
  if (state.measurePoints.length === 1) {
    enterTypeLengthMode(ptX, ptY);
    state._typeLengthCommit = (length) => _commitMeasureSegmentByLength(ctx, toolType);
  } else {
    setTypeLengthStart(ptX, ptY);
  }
  ctx.redraw();

  // Draw in-progress measurement
  _drawMeasureInProgress(ctx, toolType);
}

function _meetStand(isArea) {
  const gaten = isArea && state.measurePhase === 'holes';
  return {
    points: state.measurePoints || [],
    phase: gaten ? 'holes' : 'outer',
    outer: gaten ? state.measureOuterPoints : null,
    holes: gaten ? state.measureHoles : [],
  };
}

function _zetMeetStand(ctx, toolType, stand) {
  const gaten = stand.phase === 'holes';
  state.measurePoints = stand.points.length > 0 || gaten ? stand.points : null;
  state.measurePhase = gaten ? 'holes' : 'outer';
  state.measureOuterPoints = gaten ? stand.outer : null;
  state.measureHoles = gaten ? stand.holes : [];
  _macDirLock.x = null; _macDirLock.y = null;
  _zetPoolAnker(ctx, stand.points);
  herarmeerLengteInvoer(stand.points, () => _commitMeasureSegmentByLength(ctx, toolType));
  ctx.redraw();
  _drawMeasureInProgress(ctx, toolType);
}

function _closeOuterAndEnterHolesPhase(ctx, state) {
  state.measureOuterPoints = [...state.measurePoints];
  state.measurePhase = 'holes';
  state.measureHoles = [];
  state.measurePoints = [];
  _zetPoolAnker(ctx, state.measurePoints);
  ctx.redraw();
  _drawMeasureInProgress(ctx, 'measureArea');
}

function _closeCurrentHole(ctx, state) {
  if (state.measurePoints && state.measurePoints.length >= 3) {
    state.measureHoles = [...state.measureHoles, [...state.measurePoints]];
  }
  state.measurePoints = [];
  _zetPoolAnker(ctx, state.measurePoints);
  ctx.redraw();
  _drawMeasureInProgress(ctx, 'measureArea');
}

function _finishMeasureWithHoles(ctx) {
  const { state } = ctx;
  const doc = state.documents[state.activeDocumentIndex];

  // If there's an incomplete hole with enough points, include it
  if (state.measurePoints && state.measurePoints.length >= 3) {
    state.measureHoles = [...state.measureHoles, [...state.measurePoints]];
  }

  const outerPoints = state.measureOuterPoints;
  const holes = state.measureHoles && state.measureHoles.length > 0 ? state.measureHoles : undefined;

  if (outerPoints && outerPoints.length >= 3) {
    const ann = ctx.createMeasureAreaAnnotation(outerPoints, holes);
    if (ann) { if (doc) doc.annotations.push(ann); ctx.recordAdd(ann); meldMetingZonderSchaal(doc); }
  }

  // Reset all state
  state.measurePoints = null;
  state.measurePhase = 'outer';
  state.measureOuterPoints = null;
  state.measureHoles = [];
  _zetPoolAnker(ctx, null);
  exitTypeLengthMode();
  state._typeLengthCommit = null;
  ctx.redraw();

  // Auto-reset to select tool
  import("../../tools/manager.js").then(m => m.maybeRevertToSelect && m.maybeRevertToSelect());
}

// Collect all in-progress points for snap exclusion
// Loodrecht/raaklijn vanaf het laatst geplaatste punt van de ring in aanbouw.
// In de gatenfase staan in de snap-punten na die ring nog de buitenrand en
// de eerdere gaten; het laatste element daarvan is dan niet het laatste punt.
function _loodlijnOpties(state) {
  const pts = state.measurePoints;
  return pts && pts.length > 0 ? { loodlijnVanaf: pts[pts.length - 1] } : undefined;
}

function _getAllInProgressPoints(state, isArea) {
  const points = [];
  if (state.measurePoints) {
    points.push(...state.measurePoints);
  }
  if (isArea && state.measurePhase === 'holes') {
    if (state.measureOuterPoints) points.push(...state.measureOuterPoints);
    for (const hole of (state.measureHoles || [])) {
      points.push(...hole);
    }
  }
  return points;
}

function _measureMultiClickMove(ctx, e, toolType) {
  const { x, y, state, canvasCtx, scale } = ctx;
  _measureCursor.x = x; _measureCursor.y = y;
  const isArea = toolType === 'measureArea';
  const inHolesPhase = isArea && state.measurePhase === 'holes';
  // De voorvertoning snapt vanaf hetzelfde anker als de klik.
  _zetPoolAnker(ctx, state.measurePoints);

  // When in holes phase with no active hole points, still show the outer preview
  if (inHolesPhase && (!state.measurePoints || state.measurePoints.length === 0)) {
    ctx.redraw();
    _drawHolesPhasePreview(ctx, x, y);
    _drawHoverSnap(ctx, x, y);
    return;
  }

  if (!state.measurePoints || state.measurePoints.length === 0) {
    _drawHoverSnap(ctx, x, y);
    return;
  }

  const prefs = state.preferences;
  const mColor = isArea
    ? randkleurenUitVoorkeur(prefs, 'measureArea', 'measureArea', '#FF0000').color
    : (prefs.measurePerimStrokeColor || '#FF0000');
  const mBorderStyle = (isArea ? prefs.measureAreaBorderStyle : prefs.measurePerimBorderStyle) || 'solid';
  const mFillColor = isArea ? (prefs.measureAreaFillNone ? 'none' : (prefs.measureAreaFillColor || null)) : null;

  const allInProgressPoints = _getAllInProgressPoints(state, isArea);
  const snap = ctx.snap(x, y, null, allInProgressPoints, _loodlijnOpties(state));
  state.lastSnapResult = snap.snapped ? snap : null;

  let snapX = snap.snapped ? snap.x : x;
  let snapY = snap.snapped ? snap.y : y;
  let nearFirst = false;

  // Snap to first point when near (close shape hint) for measureArea
  if (isArea && state.measurePoints.length >= 3) {
    const first = state.measurePoints[0];
    const dx = snapX - first.x, dy = snapY - first.y;
    if (Math.sqrt(dx * dx + dy * dy) < 10 / scale) {
      snapX = first.x; snapY = first.y;
      nearFirst = true;
    }
  }

  // Shift = ortho/angle snap FIRST, so a typed length follows the
  // straightened direction (same rule as the line and dimension tools).
  if (!snap.snapped && !nearFirst && e.shiftKey && prefs.enableAngleSnap) {
    const last = state.measurePoints[state.measurePoints.length - 1];
    const dx = x - last.x, dy = y - last.y;
    const length = Math.sqrt(dx * dx + dy * dy);
    const angle = Math.atan2(dy, dx) * (180 / Math.PI);
    const snapped = ctx.snapAngle(angle, prefs.angleSnapDegrees) * (Math.PI / 180);
    snapX = last.x + length * Math.cos(snapped);
    snapY = last.y + length * Math.sin(snapped);
  }

  // Type-length lock for preview — DIRECTION LOCKED: the first buffered
  // character freezes the previous-frame (possibly ortho'd) direction so the
  // segment stays straight while typing, wherever the mouse goes.
  if (!nearFirst && typeLengthHasBuffer() && state.measurePoints.length > 0) {
    if (_macDirLock.x == null) {
      _macDirLock.x = _macPrev.x;
      _macDirLock.y = _macPrev.y;
    }
    const last = state.measurePoints[state.measurePoints.length - 1];
    const ep = applyToEndpoint(last.x, last.y, _macDirLock.x, _macDirLock.y);
    snapX = ep.x; snapY = ep.y;
    state.lastSnapResult = null;
  } else if (!typeLengthHasBuffer()) {
    _macDirLock.x = null;
    _macDirLock.y = null;
  }

  if (!nearFirst && e.ctrlKey) {
    const last = state.measurePoints[state.measurePoints.length - 1];
    const s = ctx.snapDistanceTo10(last.x, last.y, snapX, snapY);
    snapX = s.x; snapY = s.y;
  }

  // The Enter-commit helper places the next vertex along this preview point —
  // keep it in sync with everything applied above (snap, ortho, ctrl, lock).
  _measureCursor.x = snapX;
  _measureCursor.y = snapY;
  _macPrev.x = snapX;
  _macPrev.y = snapY;

  ctx.redraw();
  canvasCtx.save();
  applyToolTransform(canvasCtx);
  canvasCtx.strokeStyle = mColor;
  canvasCtx.lineWidth = (isArea ? prefs.measureAreaLineWidth : prefs.measurePerimLineWidth) || 1;
  canvasCtx.globalAlpha = ((isArea ? prefs.measureAreaOpacity : prefs.measurePerimOpacity) || 100) / 100;
  canvasCtx.lineCap = 'round';
  canvasCtx.lineJoin = 'round';

  if (inHolesPhase) {
    // Draw outer polygon + completed holes + in-progress hole
    const outerPoints = state.measureOuterPoints || [];
    const completedHoles = state.measureHoles || [];
    const activeHolePreview = [...state.measurePoints, { x: snapX, y: snapY }];
    const allHoles = activeHolePreview.length >= 3
      ? [...completedHoles, activeHolePreview]
      : completedHoles;

    if (outerPoints.length > 2) {
      ctx.drawMeasureAreaShape(canvasCtx, outerPoints, mColor, canvasCtx.lineWidth, mFillColor, mBorderStyle, allHoles, DEFAULT_AREA_HATCH);
    }

    // Draw active hole polyline when < 3 points
    if (activeHolePreview.length < 3 && activeHolePreview.length >= 2) {
      canvasCtx.setLineDash([2, 4]);
      canvasCtx.beginPath();
      canvasCtx.moveTo(activeHolePreview[0].x, activeHolePreview[0].y);
      for (let i = 1; i < activeHolePreview.length; i++) {
        canvasCtx.lineTo(activeHolePreview[i].x, activeHolePreview[i].y);
      }
      canvasCtx.stroke();
      canvasCtx.setLineDash([]);
    }

    // Live area text (outer - holes)
    if (outerPoints.length >= 3) {
      const currentPage = getActiveDocument()?.currentPage || 1;
      const area = ctx.calculateArea(outerPoints, allHoles.length > 0 ? allHoles : undefined, currentPage);
      ctx.drawCentroidLabel(canvasCtx, outerPoints, _nieuwVlakTekst(area), mColor);
      _voorvertoningZijdematen(canvasCtx, outerPoints, mColor);
    }
  } else {
    // Normal outer drawing
    // If arc mode is active, tag the preview point with arc data
    const previewPt = arcState.active && isArea
      ? { x: snapX, y: snapY, arc: true, bulge: arcState.bulge }
      : { x: snapX, y: snapY };
    const previewPoints = [...state.measurePoints, previewPt];

    if (isArea && previewPoints.length > 2) {
      ctx.drawMeasureAreaShape(canvasCtx, previewPoints, mColor, canvasCtx.lineWidth, mFillColor, mBorderStyle, undefined, DEFAULT_AREA_HATCH);
    } else {
      ctx.drawMeasurePerimeterShape(canvasCtx, previewPoints, mColor, mBorderStyle);
    }

    // Arc mode indicator near cursor
    if (arcState.active && isArea) {
      canvasCtx.save();
      // Rechtop op het scherm, ook in een gedraaide weergave (#200).
      zetRechtopRond(canvasCtx, snapX, snapY);
      canvasCtx.font = '10px Arial';
      canvasCtx.fillStyle = mColor;
      canvasCtx.globalAlpha = 0.7;
      canvasCtx.fillText(`Arc (bulge: ${arcState.bulge.toFixed(2)})`, snapX + 12, snapY - 8);
      canvasCtx.restore();
      canvasCtx.globalAlpha = ((isArea ? prefs.measureAreaOpacity : prefs.measurePerimOpacity) || 100) / 100;
    }

    // Live measurement text
    const currentPage = getActiveDocument()?.currentPage || 1;
    if (isArea && previewPoints.length >= 3) {
      const expandedPoints = expandArcPoints(previewPoints);
      const area = ctx.calculateArea(expandedPoints, undefined, currentPage);
      ctx.drawCentroidLabel(canvasCtx, previewPoints, _nieuwVlakTekst(area), mColor);
      _voorvertoningZijdematen(canvasCtx, previewPoints, mColor);
    } else if (!isArea && previewPoints.length >= 2) {
      const perim = ctx.calculatePerimeter(previewPoints, currentPage);
      canvasCtx.save();
      // Rechtop op het scherm, ook in een gedraaide weergave (#200).
      zetRechtopRond(canvasCtx, snapX, snapY);
      canvasCtx.font = '11px Arial';
      canvasCtx.fillStyle = mColor;
      canvasCtx.fillText(ctx.formatMeasurement(perim), snapX + 8, snapY - 4);
      canvasCtx.restore();
    }
  }

  // Close indicator at first point
  if (nearFirst) {
    const first = state.measurePoints[0];
    canvasCtx.beginPath();
    canvasCtx.arc(first.x, first.y, 5 / scale, 0, Math.PI * 2);
    canvasCtx.fillStyle = mColor;
    canvasCtx.globalAlpha = 0.3;
    canvasCtx.fill();
    canvasCtx.globalAlpha = 1;
  }

  canvasCtx.globalAlpha = 1;
  canvasCtx.restore();
  if (snap.snapped && !nearFirst) {
    ctx.drawSnapIndicator(snap);
  }
}

// De oppervlaktetekst van een vlak in aanbouw: in de weergave-eenheid die
// nieuwe meetvlakken krijgen (voorkeur measureAreaDisplayUnit, #1129).
function _nieuwVlakTekst(area) {
  return vlakTekst({ measureAreaUnit: state.preferences?.measureAreaDisplayUnit }, area);
}

// Zijdematen in de voorvertoning (#536), als ze als standaard aanstaan: zo
// ziet de gebruiker tijdens het tekenen wat het vlak straks toont.
function _voorvertoningZijdematen(canvasCtx, punten, kleur) {
  if (state.preferences?.measureAreaShowEdgeLengths !== true) return;
  if (!punten || punten.length < 3) return;
  const page = getActiveDocument()?.currentPage || 1;
  drawVlakZijdematen(canvasCtx, vlakZijdeTeksten({ points: punten, page }), kleur,
    zijdeTekstGrootte({ measureEdgeFontSize: state.preferences.measureAreaEdgeFontSize }));
}

// Draw preview of outer polygon with completed holes while idle in holes phase
function _drawHolesPhasePreview(ctx, cursorX, cursorY) {
  const { state, canvasCtx, scale } = ctx;
  const prefs = state.preferences;
  const mColor = randkleurenUitVoorkeur(prefs, 'measureArea', 'measureArea', '#FF0000').color;
  const mBorderStyle = prefs.measureAreaBorderStyle || 'solid';
  const mFillColor = prefs.measureAreaFillNone ? 'none' : (prefs.measureAreaFillColor || null);
  const outerPoints = state.measureOuterPoints || [];
  const completedHoles = state.measureHoles || [];

  if (outerPoints.length < 3) return;

  canvasCtx.save();
  applyToolTransform(canvasCtx);
  canvasCtx.strokeStyle = mColor;
  canvasCtx.lineWidth = prefs.measureAreaLineWidth || 1;
  canvasCtx.globalAlpha = (prefs.measureAreaOpacity || 100) / 100;
  canvasCtx.lineCap = 'round';
  canvasCtx.lineJoin = 'round';

  ctx.drawMeasureAreaShape(canvasCtx, outerPoints, mColor, canvasCtx.lineWidth, mFillColor, mBorderStyle, completedHoles.length > 0 ? completedHoles : undefined, DEFAULT_AREA_HATCH);

  // Show area text
  const currentPage = getActiveDocument()?.currentPage || 1;
  const area = ctx.calculateArea(outerPoints, completedHoles.length > 0 ? completedHoles : undefined, currentPage);
  ctx.drawCentroidLabel(canvasCtx, outerPoints, _nieuwVlakTekst(area), mColor);
  _voorvertoningZijdematen(canvasCtx, outerPoints, mColor);

  // Draw hint text near cursor (rechtop op het scherm, ook gedraaid, #200)
  canvasCtx.save();
  zetRechtopRond(canvasCtx, cursorX / scale, cursorY / scale);
  canvasCtx.font = '10px Arial';
  canvasCtx.fillStyle = mColor;
  canvasCtx.globalAlpha = 0.7;
  canvasCtx.fillText('Click to add hole, right-click to finish', cursorX / scale + 12, cursorY / scale - 4);
  canvasCtx.restore();

  canvasCtx.globalAlpha = 1;
  canvasCtx.restore();
}

function _finishMeasure(ctx, toolType) {
  const { state } = ctx;
  if (!state.measurePoints) return;
  const points = [...state.measurePoints];
  const doc = state.documents[state.activeDocumentIndex];

  if (toolType === 'measureArea' && points.length >= 3) {
    const ann = ctx.createMeasureAreaAnnotation(points);
    if (ann) { if (doc) doc.annotations.push(ann); ctx.recordAdd(ann); meldMetingZonderSchaal(doc); }
  } else if (toolType === 'measurePerimeter' && points.length >= 2) {
    const ann = ctx.createMeasurePerimeterAnnotation(points);
    if (ann) { if (doc) doc.annotations.push(ann); ctx.recordAdd(ann); meldMetingZonderSchaal(doc); }
  }
  state.measurePoints = null;
  state.measurePhase = 'outer';
  state.measureOuterPoints = null;
  state.measureHoles = [];
  _zetPoolAnker(ctx, null);
  exitTypeLengthMode();
  state._typeLengthCommit = null;
  ctx.redraw();

  // Auto-reset to select tool
  import("../../tools/manager.js").then(m => m.maybeRevertToSelect && m.maybeRevertToSelect());
}

function _measureDeactivate(ctx) {
  const { state } = ctx;
  if (state.measurePoints || state.measureOuterPoints) {
    state.measurePoints = null;
    state.measurePhase = 'outer';
    state.measureOuterPoints = null;
    state.measureHoles = [];
    ctx.redraw();
  }
  _macDirLock.x = null; _macDirLock.y = null;
  _dimDirLock.x = null; _dimDirLock.y = null;
  _zetPoolAnker(ctx, null);
  exitTypeLengthMode();
  state._typeLengthCommit = null;
}

// Helper: Enter pressed during measureArea/measurePerimeter — append the
// next vertex at the typed length in the current cursor direction.
function _commitMeasureSegmentByLength(ctx, toolType) {
  const { state } = ctx;
  if (!state.measurePoints || state.measurePoints.length === 0) return;
  const last = state.measurePoints[state.measurePoints.length - 1];
  const ep = applyToEndpoint(last.x, last.y, _measureCursor.x, _measureCursor.y);
  state.measurePoints.push({ x: ep.x, y: ep.y });
  _macDirLock.x = null; _macDirLock.y = null;
  _zetPoolAnker(ctx, state.measurePoints);
  setTypeLengthStart(ep.x, ep.y);
  ctx.redraw();
}

function _drawMeasureInProgress(ctx, toolType) {
  const { state, canvasCtx, scale } = ctx;
  const prefs = state.preferences;
  const isArea = toolType === 'measureArea';
  const mColor = isArea
    ? randkleurenUitVoorkeur(prefs, 'measureArea', 'measureArea', '#FF0000').color
    : (prefs.measurePerimStrokeColor || '#FF0000');
  const mBorderStyle = (isArea ? prefs.measureAreaBorderStyle : prefs.measurePerimBorderStyle) || 'solid';
  const mFillColor = isArea ? (prefs.measureAreaFillNone ? 'none' : (prefs.measureAreaFillColor || null)) : null;

  canvasCtx.save();
  applyToolTransform(canvasCtx);
  canvasCtx.strokeStyle = mColor;
  canvasCtx.lineWidth = (isArea ? prefs.measureAreaLineWidth : prefs.measurePerimLineWidth) || 1;
  canvasCtx.globalAlpha = ((isArea ? prefs.measureAreaOpacity : prefs.measurePerimOpacity) || 100) / 100;
  canvasCtx.lineCap = 'round';
  canvasCtx.lineJoin = 'round';

  if (isArea && state.measurePhase === 'holes') {
    // In holes phase: draw outer + completed holes
    const outerPoints = state.measureOuterPoints || [];
    const completedHoles = state.measureHoles || [];
    if (outerPoints.length > 2) {
      ctx.drawMeasureAreaShape(canvasCtx, outerPoints, mColor, canvasCtx.lineWidth, mFillColor, mBorderStyle, completedHoles.length > 0 ? completedHoles : undefined, DEFAULT_AREA_HATCH);
    }
  } else if (isArea && state.measurePoints && state.measurePoints.length > 2) {
    ctx.drawMeasureAreaShape(canvasCtx, state.measurePoints, mColor, canvasCtx.lineWidth, mFillColor, mBorderStyle, undefined, DEFAULT_AREA_HATCH);
  } else if (state.measurePoints && state.measurePoints.length > 0) {
    ctx.drawMeasurePerimeterShape(canvasCtx, state.measurePoints, mColor, mBorderStyle);
  }

  canvasCtx.globalAlpha = 1;
  canvasCtx.restore();
}

function _drawHoverSnap(ctx, x, y) {
  const snap = ctx.snap(x, y);
  const { state } = ctx;
  if (snap.snapped) {
    state.lastSnapResult = snap;
    ctx.redraw();
    ctx.drawSnapIndicator(snap);
  } else if (state.lastSnapResult) {
    state.lastSnapResult = null;
    ctx.redraw();
  }
}

// Export arc state for keyboard/wheel handler access from tool-dispatcher
export { arcState };

// Voor de browsertest en het lint: staat er een rechthoek in aanbouw?
export function rechthoekInAanbouw() { return _rechthoek.actief; }

// ─── Add Hole to existing measureArea annotation ───

/**
 * addHoleTool — activated from the context menu on a measureArea annotation.
 * Draws a polygon that gets added as a hole to the target annotation.
 * Right-click or clicking near the first point closes the hole.
 */
// Arc-mode toggle for the addHole flow ('A' toggles, mouse wheel adjusts bulge).
const addHoleArcState = { active: false, bulge: 0.3 };

export const addHoleTool = {
  name: 'addHole',
  cursor: 'crosshair',

  onKeyDown(ctx, e) {
    if ((e.key === 'a' || e.key === 'A')) {
      const pts = state.addHolePoints || [];
      if (pts.length > 0) {
        e.preventDefault();
        addHoleArcState.active = !addHoleArcState.active;
        ctx.redraw();
      }
    }
    // Escape loopt via onEscape (keyboard-handlers) — zelfde afronding als
    // rechtermuisklik (GitHub #273).
  },

  // Escape (GitHub #273): zelfde afronding als rechtermuisklik — het gat
  // committen (≥3 punten) via _finishAddHole, anders alleen de modus
  // verlaten. De keyboard-handler schakelt daarna naar de selectietool.
  onEscape(ctx) {
    if (!state.addHoleTargetId) return false;
    addHoleArcState.active = false;
    addHoleArcState.bulge = 0.3;
    _finishAddHole(ctx);
    return true;
  },

  onWheel(ctx, e) {
    if (addHoleArcState.active) {
      const pts = state.addHolePoints || [];
      if (pts.length > 0) {
        e.preventDefault();
        const delta = e.deltaY > 0 ? -0.05 : 0.05;
        addHoleArcState.bulge = Math.max(-1, Math.min(1, addHoleArcState.bulge + delta));
        ctx.redraw();
      }
    }
  },

  // Ctrl+Z / Ctrl+Y op de punten van het gat in aanbouw (#1599).
  puntStand() {
    return state.addHoleTargetId ? { points: state.addHolePoints || [] } : null;
  },

  zetPuntStand(ctx, stand) {
    addHoleArcState.active = false;
    state.addHolePoints = stand.points;
    _zetPoolAnker(ctx, stand.points);
    ctx.redraw();
    _drawAddHoleInProgress(ctx);
  },

  onPointerDown(ctx, e) {
    const { x, y, scale } = ctx;
    const targetId = state.addHoleTargetId;
    if (!targetId) return;

    // Right-click finishes
    if (e.button === 2) {
      _finishAddHole(ctx);
      return;
    }

    const pts = state.addHolePoints || [];

    // Poolhoek-volgen vanaf het laatst geplaatste punt van het gat (#536).
    _zetPoolAnker(ctx, pts);

    // Snap
    const snap = ctx.snap(x, y, targetId, pts);
    let ptX = snap.snapped ? snap.x : x;
    let ptY = snap.snapped ? snap.y : y;

    // Angle snap with Shift
    const prefs = state.preferences;
    if (!snap.snapped && e.shiftKey && prefs.enableAngleSnap && pts.length > 0) {
      const last = pts[pts.length - 1];
      const dx = x - last.x, dy = y - last.y;
      const length = Math.sqrt(dx * dx + dy * dy);
      const angle = Math.atan2(dy, dx) * (180 / Math.PI);
      const snapped = ctx.snapAngle(angle, prefs.angleSnapDegrees) * (Math.PI / 180);
      ptX = last.x + length * Math.cos(snapped);
      ptY = last.y + length * Math.sin(snapped);
    }

    // Close polygon when clicking near first point
    if (pts.length >= 3) {
      const first = pts[0];
      const dx = ptX - first.x, dy = ptY - first.y;
      if (Math.sqrt(dx * dx + dy * dy) < 10 / scale) {
        _finishAddHole(ctx);
        return;
      }
    }

    const newPt = addHoleArcState.active
      ? { x: ptX, y: ptY, arc: true, bulge: addHoleArcState.bulge }
      : { x: ptX, y: ptY };
    if (addHoleArcState.active) addHoleArcState.active = false; // reset after placing
    state.addHolePoints = [...pts, newPt];
    _zetPoolAnker(ctx, state.addHolePoints);
    ctx.redraw();
    _drawAddHoleInProgress(ctx);
  },

  onPointerMove(ctx, e) {
    const { x, y, canvasCtx, scale } = ctx;
    const targetId = state.addHoleTargetId;
    if (!targetId) return;

    const pts = state.addHolePoints || [];
    _zetPoolAnker(ctx, pts);
    if (pts.length === 0) {
      _drawAddHolePreview(ctx, x, y);
      _drawHoverSnap(ctx, x, y);
      return;
    }

    const prefs = state.preferences;
    const snap = ctx.snap(x, y, targetId, pts);
    let snapX = snap.snapped ? snap.x : x;
    let snapY = snap.snapped ? snap.y : y;
    state.lastSnapResult = snap.snapped ? snap : null;

    let nearFirst = false;
    if (pts.length >= 3) {
      const first = pts[0];
      const dx = snapX - first.x, dy = snapY - first.y;
      if (Math.sqrt(dx * dx + dy * dy) < 10 / scale) {
        snapX = first.x; snapY = first.y;
        nearFirst = true;
      }
    }

    if (!snap.snapped && !nearFirst && e.shiftKey && prefs.enableAngleSnap) {
      const last = pts[pts.length - 1];
      const dx = x - last.x, dy = y - last.y;
      const length = Math.sqrt(dx * dx + dy * dy);
      const angle = Math.atan2(dy, dx) * (180 / Math.PI);
      const snapped = ctx.snapAngle(angle, prefs.angleSnapDegrees) * (Math.PI / 180);
      snapX = last.x + length * Math.cos(snapped);
      snapY = last.y + length * Math.sin(snapped);
    }

    ctx.redraw();

    // Find target annotation for rendering context
    const doc = getActiveDocument();
    const ann = doc?.annotations.find(a => a.id === targetId);
    if (!ann) return;

    const mColor = ann.strokeColor || ann.color || '#FF0000';
    const mFillColor = ann.fillColor || null;
    const mBorderStyle = ann.borderStyle || 'dashed';

    canvasCtx.save();
    applyToolTransform(canvasCtx);
    canvasCtx.strokeStyle = mColor;
    canvasCtx.lineWidth = ann.lineWidth || 1;
    canvasCtx.globalAlpha = ann.opacity != null ? ann.opacity : 1;
    canvasCtx.lineCap = 'round';
    canvasCtx.lineJoin = 'round';

    // Build preview holes: existing holes + in-progress hole (arc-aware)
    const existingHoles = ann.holes || [];
    const previewPt = addHoleArcState.active
      ? { x: snapX, y: snapY, arc: true, bulge: addHoleArcState.bulge }
      : { x: snapX, y: snapY };
    const previewHole = [...pts, previewPt];
    const allHoles = previewHole.length >= 3
      ? [...existingHoles, previewHole]
      : existingHoles;

    // Draw the full annotation with preview hole
    if (ann.points && ann.points.length > 2) {
      ctx.drawMeasureAreaShape(canvasCtx, ann.points, mColor, canvasCtx.lineWidth, mFillColor, mBorderStyle, allHoles.length > 0 ? allHoles : undefined, DEFAULT_AREA_HATCH);
    }

    // Draw in-progress hole polyline when < 3 points
    if (previewHole.length < 3 && previewHole.length >= 2) {
      canvasCtx.setLineDash([2, 4]);
      canvasCtx.beginPath();
      canvasCtx.moveTo(previewHole[0].x, previewHole[0].y);
      for (let i = 1; i < previewHole.length; i++) {
        canvasCtx.lineTo(previewHole[i].x, previewHole[i].y);
      }
      canvasCtx.stroke();
      canvasCtx.setLineDash([]);
    }

    // Live area text (measureArea only)
    if (ann.type === 'measureArea' && ann.points && ann.points.length >= 3) {
      // Met de eigen schaal van het vlak, zoals na het toevoegen (#536).
      const area = vlakMeting({ ...ann, page: ann.page || 1, holes: allHoles.length > 0 ? allHoles : undefined });
      ctx.drawCentroidLabel(canvasCtx, ann.points, vlakTekst(ann, area), mColor);
    }

    // Arc-mode hint near cursor
    if (addHoleArcState.active) {
      canvasCtx.save();
      // Rechtop op het scherm, ook in een gedraaide weergave (#200).
      zetRechtopRond(canvasCtx, snapX, snapY);
      canvasCtx.font = '10px Arial';
      canvasCtx.fillStyle = mColor;
      canvasCtx.globalAlpha = 0.7;
      canvasCtx.fillText(`Arc (bulge: ${addHoleArcState.bulge.toFixed(2)})`, snapX + 12 / scale, snapY - 8 / scale);
      canvasCtx.restore();
      canvasCtx.globalAlpha = 1;
    }

    // Close indicator at first point
    if (nearFirst) {
      const first = pts[0];
      canvasCtx.beginPath();
      canvasCtx.arc(first.x, first.y, 5 / scale, 0, Math.PI * 2);
      canvasCtx.fillStyle = mColor;
      canvasCtx.globalAlpha = 0.3;
      canvasCtx.fill();
      canvasCtx.globalAlpha = 1;
    }

    canvasCtx.globalAlpha = 1;
    canvasCtx.restore();

    if (snap.snapped && !nearFirst) {
      ctx.drawSnapIndicator(snap);
    }
  },

  onDeactivate(ctx) {
    addHoleArcState.active = false;
    addHoleArcState.bulge = 0.3;
    state.addHoleTargetId = null;
    state.addHolePoints = [];
    _zetPoolAnker(ctx, null);
    ctx.redraw();
  },
};

function _finishAddHole(ctx) {
  const pts = state.addHolePoints || [];
  const targetId = state.addHoleTargetId;
  const doc = getActiveDocument();

  if (pts.length >= 3 && targetId && doc) {
    const ann = doc.annotations.find(a => a.id === targetId);
    if (ann) {
      // Record original state for undo
      const oldAnn = cloneAnnotation(ann);

      // Add the hole
      if (!ann.holes) ann.holes = [];
      ann.holes = [...ann.holes, [...pts]];

      // Recalculate the area measurement (measureArea only)
      if (ann.type === 'measureArea') _recalcMeasureAreaText(ann, ctx);

      ann.modifiedAt = new Date().toISOString();
      recordModify(ann.id, oldAnn, ann);
    }
  }

  // Reset state and switch back to select tool
  state.addHoleTargetId = null;
  state.addHolePoints = [];
  _zetPoolAnker(ctx, null);
  ctx.redraw();

  // Switch back to select tool
  import("../../tools/manager.js").then(m => m.maybeRevertToSelect && m.maybeRevertToSelect());
}

function _recalcMeasureAreaText(ann, ctx) {
  if (!ann.points || ann.points.length < 3) return;

  // De schaal van het vlak zelf (measureScale) als die er is, anders die van
  // scaleBar / document / voorkeur; formatMeasurement zet mm² om naar m² (#536).
  herberekenVlakMaat(ann);
}

function _drawAddHolePreview(ctx, cursorX, cursorY) {
  const { canvasCtx, scale } = ctx;
  const targetId = state.addHoleTargetId;
  const doc = getActiveDocument();
  const ann = doc?.annotations.find(a => a.id === targetId);
  if (!ann || !ann.points || ann.points.length < 3) return;

  const mColor = ann.strokeColor || ann.color || '#FF0000';
  const mFillColor = ann.fillColor || null;
  const mBorderStyle = ann.borderStyle || 'dashed';

  canvasCtx.save();
  applyToolTransform(canvasCtx);
  canvasCtx.strokeStyle = mColor;
  canvasCtx.lineWidth = ann.lineWidth || 1;
  canvasCtx.globalAlpha = ann.opacity != null ? ann.opacity : 1;
  canvasCtx.lineCap = 'round';
  canvasCtx.lineJoin = 'round';

  ctx.drawMeasureAreaShape(canvasCtx, ann.points, mColor, canvasCtx.lineWidth, mFillColor, mBorderStyle, ann.holes && ann.holes.length > 0 ? ann.holes : undefined, DEFAULT_AREA_HATCH);

  // Show area text (measureArea only), met de eigen schaal van het vlak (#536)
  if (ann.type === 'measureArea') {
    const area = vlakMeting({ ...ann, page: ann.page || 1 });
    ctx.drawCentroidLabel(canvasCtx, ann.points, vlakTekst(ann, area), mColor);
  }

  // Draw hint text near cursor (rechtop op het scherm, ook gedraaid, #200)
  canvasCtx.save();
  zetRechtopRond(canvasCtx, cursorX, cursorY);
  canvasCtx.font = '10px Arial';
  canvasCtx.fillStyle = mColor;
  canvasCtx.globalAlpha = 0.7;
  canvasCtx.fillText('Click to draw hole, right-click to cancel', cursorX + 12 / scale, cursorY - 4 / scale);
  canvasCtx.restore();

  canvasCtx.globalAlpha = 1;
  canvasCtx.restore();
}

function _drawAddHoleInProgress(ctx) {
  const { canvasCtx, scale } = ctx;
  const targetId = state.addHoleTargetId;
  const doc = getActiveDocument();
  const ann = doc?.annotations.find(a => a.id === targetId);
  if (!ann || !ann.points || ann.points.length < 3) return;

  const mColor = ann.strokeColor || ann.color || '#FF0000';
  const mFillColor = ann.fillColor || null;
  const mBorderStyle = ann.borderStyle || 'dashed';
  const pts = state.addHolePoints || [];
  const existingHoles = ann.holes || [];
  const allHoles = pts.length >= 3 ? [...existingHoles, pts] : existingHoles;

  canvasCtx.save();
  applyToolTransform(canvasCtx);
  canvasCtx.strokeStyle = mColor;
  canvasCtx.lineWidth = ann.lineWidth || 1;
  canvasCtx.globalAlpha = ann.opacity != null ? ann.opacity : 1;
  canvasCtx.lineCap = 'round';
  canvasCtx.lineJoin = 'round';

  ctx.drawMeasureAreaShape(canvasCtx, ann.points, mColor, canvasCtx.lineWidth, mFillColor, mBorderStyle, allHoles.length > 0 ? allHoles : undefined, DEFAULT_AREA_HATCH);

  canvasCtx.globalAlpha = 1;
  canvasCtx.restore();
}
