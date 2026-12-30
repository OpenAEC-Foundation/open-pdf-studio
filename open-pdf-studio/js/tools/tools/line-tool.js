/**
 * Line tool — handles line, arrow
 * Uses click-click mode: first click sets start, second click sets end.
 * Also supports legacy drag-to-create (if pointer moves significantly before release).
 */
import { state, getActiveDocument } from '../../core/state.js';
import {
  enterTypeLengthMode,
  exitTypeLengthMode,
  applyToEndpoint,
  typeLengthHasBuffer,
} from '../type-length-input.js';
import { recordBulkModify, beginUndoTransaction, endUndoTransaction, undo, redo } from '../../core/undo-manager.js';
import { herarmeerLengteInvoer } from '../punt-invoer.js';
import { sluitVlakHoeken } from '../../plattegrond/wand-tekenen.js';
import { meldWandPunt } from '../../solid/stores/wandOptiesStore.js';

// Internal state for click-click line drawing.
// lockDirX/Y: direction anchor frozen at the moment the user STARTS typing a
// length — typically right after Shift straightened the preview. While the
// type-buffer is non-empty the segment direction stays locked to this anchor
// (mouse movement no longer changes it); cleared when the buffer empties or
// the segment commits/cancels.
const _lineState = {
  startX: 0, startY: 0, drawing: false,
  lastCursorX: 0, lastCursorY: 0,
  lockDirX: null, lockDirY: null,
};

// De segmenten van de lopende reeks (wand, betonbalk, doorgaande lijn), voor
// Ctrl+Z en Ctrl+Y (#1599): het vastgelegde commando en het begin- en
// eindpunt. Een segment is al een annotatie, dus weghalen is gewoon ongedaan
// maken; alleen het beginpunt van het volgende segment moet mee terug.
const _keten = { terug: [], vooruit: [] };

function _wisKeten() {
  _keten.terug.length = 0;
  _keten.vooruit.length = 0;
}

// De reeks verder vanaf `punt`.
function _verderVanaf(ctx, punt) {
  _lineState.startX = punt.x;
  _lineState.startY = punt.y;
  _lineState.lastCursorX = punt.x;
  _lineState.lastCursorY = punt.y;
  _lineState.lockDirX = null;
  _lineState.lockDirY = null;
  _lineState.drawing = true;
  state.isDrawing = true;
  herarmeerLengteInvoer([punt], () => _commitLine(ctx));
  if (ctx.setPolarAnchor) ctx.setPolarAnchor(punt.x, punt.y, ctx.pageNum);
}

export const lineTool = {
  name: 'line',
  cursor: 'crosshair',

  onPointerDown(ctx, e) {
    if (e.button === 2) {
      // Right-click cancels (shared routine, also used by Escape)
      _cancelLineDrawing(ctx);
      return;
    }

    if (!_lineState.drawing) {
      // First click: record start point
      _wisKeten();
      _lineState.startX = state.startX;
      _lineState.startY = state.startY;
      _lineState.lastCursorX = state.startX;
      _lineState.lastCursorY = state.startY;
      _lineState.drawing = true;
      state.isDrawing = true;
      // Activate type-length capture: typing digits now will lock segment length
      enterTypeLengthMode(_lineState.startX, _lineState.startY);
      state._typeLengthCommit = (length) => _commitLine(ctx);
      // Polar tracking anchor (used by snap-engine when polar is on)
      if (ctx.setPolarAnchor) ctx.setPolarAnchor(_lineState.startX, _lineState.startY, ctx.pageNum);
    } else {
      // Second click: create the line annotation
      let endX, endY;
      if (typeLengthHasBuffer()) {
        // Honor typed length along the PREVIEW direction (includes snap +
        // Shift angle-straightening) — what you saw is what you get.
        const dirX = _lineState.lastCursorX ?? ctx.x;
        const dirY = _lineState.lastCursorY ?? ctx.y;
        const ep = applyToEndpoint(_lineState.startX, _lineState.startY, dirX, dirY);
        endX = ep.x;
        endY = ep.y;
      } else {
        // Zelfde berekening als de voorvertoning (snap, anders Shift): het
        // tweede punt komt precies waar de voorvertoning het toonde. Eerder
        // negeerde de klik Shift en lag het eindpunt dan op de ruwe cursor.
        const ep = _eindpuntVoorCursor(ctx, e, ctx.x, ctx.y);
        endX = ep.x;
        endY = ep.y;
      }

      _commitLineAt(ctx, endX, endY);
    }
  },

  onPointerMove(ctx, e) {
    const { x, y } = ctx;
    // The wall options in the ribbon follow the sheet under the cursor (#1230).
    if (state.currentTool === 'wall') meldWandPunt(getActiveDocument()?.currentPage || 1, x, y);
    if (!_lineState.drawing) {
      // Hover snap indicator
      _drawHoverSnap(ctx, x, y);
      return;
    }

    // Temporarily set state.startX/Y to the saved first-click position
    // so drawShapePreview uses the correct origin
    const savedStartX = state.startX;
    const savedStartY = state.startY;
    state.startX = _lineState.startX;
    state.startY = _lineState.startY;

    // Snap cursor position for preview; Shift straightens when nothing
    // snaps. Remembered as the type-length direction so a typed measurement
    // commits along the previewed direction — not along the raw cursor.
    const ep = _eindpuntVoorCursor(ctx, e, x, y);
    let previewX = ep.x;
    let previewY = ep.y;
    state.lastSnapResult = ep.snap.snapped ? ep.snap : null;

    // Direction lock while typing: the FIRST buffered character freezes the
    // current (possibly Shift-straightened) direction; as long as the buffer
    // is non-empty the segment keeps that direction no matter where the
    // mouse moves. Releasing Shift to type digits therefore keeps the line
    // horizontal/vertical exactly as previewed.
    if (typeLengthHasBuffer()) {
      if (_lineState.lockDirX == null) {
        _lineState.lockDirX = _lineState.lastCursorX;
        _lineState.lockDirY = _lineState.lastCursorY;
      }
      previewX = _lineState.lockDirX;
      previewY = _lineState.lockDirY;
    } else {
      _lineState.lockDirX = null;
      _lineState.lockDirY = null;
    }

    // Remember the SNAPPED cursor for type-length direction on Enter-commit.
    _lineState.lastCursorX = previewX;
    _lineState.lastCursorY = previewY;
    // If user has typed a length, lock endpoint distance to the typed value
    // ALONG THE LOCKED DIRECTION (previewX/Y holds the frozen anchor).
    if (typeLengthHasBuffer()) {
      const ep = applyToEndpoint(_lineState.startX, _lineState.startY, previewX, previewY);
      previewX = ep.x;
      previewY = ep.y;
      _lineState.lastCursorX = ep.x;
      _lineState.lastCursorY = ep.y;
      state.lastSnapResult = null;
    }
    // Het eindpunt ligt al vast. Geef Shift niet door aan buildAnnotationProps:
    // een tweede hoekcorrectie zou het van de snapmarkering af trekken (#1712).
    ctx.drawShapePreview(previewX, previewY, null);

    // Restore state.startX/Y (the dispatcher may have overwritten them)
    state.startX = savedStartX;
    state.startY = savedStartY;
  },

  onPointerUp(ctx, e) {
    // In click-click mode, pointerUp is a no-op (we handle everything in pointerDown).
    // Return true to signal "handled" so the dispatcher doesn't call _finishDrawing.
    if (_lineState.drawing) return true;
    return false;
  },

  // Ctrl+Z / Ctrl+Y op het beginpunt (#1599).
  puntStand() {
    return { points: _lineState.drawing ? [{ x: _lineState.startX, y: _lineState.startY }] : [] };
  },

  zetPuntStand(ctx, stand) {
    if (stand.points.length === 0) { _cancelLineDrawing(ctx); return; }
    _verderVanaf(ctx, stand.points[0]);
    ctx.redraw();
  },

  // Midden in een reeks haalt Ctrl+Z het laatste segment weg (richting -1) en
  // zet Ctrl+Y het terug (+1). Null als dat hier niet speelt, dan doet de
  // toets wat hij altijd deed. Anders de belofte van de ongedaan-stap.
  ketenStap(ctx, richting) {
    if (!_lineState.drawing) return null;
    const van = richting < 0 ? _keten.terug : _keten.vooruit;
    const naar = richting < 0 ? _keten.vooruit : _keten.terug;
    const stap = van[van.length - 1];
    const doc = getActiveDocument();
    const stapel = richting < 0 ? doc?.undoStack : doc?.redoStack;
    if (!stap || !stapel || stapel[stapel.length - 1] !== stap.cmd) return null;
    const punt = richting < 0 ? stap.van : stap.tot;
    const verwacht = richting < 0 ? stap.tot : stap.van;
    if (_lineState.startX !== verwacht.x || _lineState.startY !== verwacht.y) return null;
    naar.push(van.pop());
    const klaar = richting < 0 ? undo() : redo();
    _verderVanaf(ctx, punt);
    return klaar;
  },

  // Escape (GitHub #273): zelfde annulering als rechtermuisklik — het
  // lopende segment (en een eventuele doorloop-ketting) stopt; al
  // gecommitte segmenten blijven staan. De keyboard-handler schakelt
  // daarna naar de selectietool.
  onEscape(ctx) {
    return _cancelLineDrawing(ctx);
  },

  onDeactivate(ctx) {
    _lineState.lockDirX = null;
    _lineState.lockDirY = null;
    if (_lineState.drawing) {
      _lineState.drawing = false;
      state.isDrawing = false;
      ctx.redraw();
    }
    exitTypeLengthMode();
    state._typeLengthCommit = null;
    if (ctx.clearPolarAnchor) ctx.clearPolarAnchor();
    _wisKeten();
  },
};

// Gedeelde annuleerroutine: rechtermuisklik én Escape beëindigen het lopende
// segment / de doorloop-ketting op precies dezelfde manier. Retourneert true
// als er daadwerkelijk een tekening actief was.
function _cancelLineDrawing(ctx) {
  if (!_lineState.drawing) return false;
  _lineState.drawing = false;
  _lineState.lockDirX = null;
  _lineState.lockDirY = null;
  state.isDrawing = false;
  exitTypeLengthMode();
  state._typeLengthCommit = null;
  if (ctx.clearPolarAnchor) ctx.clearPolarAnchor();
  ctx.redraw();
  return true;
}

function _commitLine(ctx) {
  // Commit using last known cursor direction + buffered length
  const ep = applyToEndpoint(
    _lineState.startX,
    _lineState.startY,
    _lineState.lastCursorX,
    _lineState.lastCursorY,
  );
  _commitLineAt(ctx, ep.x, ep.y);
}

function _commitLineAt(ctx, endX, endY) {
  state.lastSnapResult = null;
  state.isDrawing = false;
  _lineState.drawing = false;
  _lineState.lockDirX = null;
  _lineState.lockDirY = null;
  if (ctx.clearPolarAnchor) ctx.clearPolarAnchor();

  const tool = state.currentTool;
  const van = { x: _lineState.startX, y: _lineState.startY };
  // Gebruik hetzelfde berekende eindpunt als de voorvertoning, ook bij Shift.
  const ann = ctx.createAnnotationFromTool(tool, _lineState.startX, _lineState.startY, endX, endY, null);
  if (ann) {
    const doc = state.documents[state.activeDocumentIndex];
    // A wall drawn on a face (#1230): where it starts or ends on the clicked
    // corner of another wall, both ends move to the corner of the centerlines,
    // so the run closes. The new wall and the adjusted ends are one undo step.
    const hoeken = tool === 'wall' && doc
      ? sluitVlakHoeken(ann, { x: _lineState.startX, y: _lineState.startY }, doc.annotations)
      : null;
    if (doc) doc.annotations.push(ann);
    if (hoeken) {
      beginUndoTransaction();
      try {
        ctx.recordAdd(ann);
        recordBulkModify(hoeken.geraakt, hoeken.voor);
      } finally {
        endUndoTransaction();
      }
    } else {
      ctx.recordAdd(ann);
    }
  }
  exitTypeLengthMode();
  state._typeLengthCommit = null;

  // CHAIN-tekenen: het zojuist vastgelegde eindpunt wordt meteen het beginpunt
  // van het volgende segment, zodat je in één doorlopende flow doortekent.
  // - WALLS doen dit altijd (de renderer verstekt de gedeelde hoek).
  // - LIJNEN doen dit wanneer de voorkeur 'doorgaan' (aaneengesloten lijnen)
  //   aanstaat — het 'continue'-vinkje bij het lijn-gereedschap.
  // Rechtsklik / Esc / tool-wissel beëindigt de reeks (de cancel-paden in
  // onPointerDown / onDeactivate).
  const chainThisSegment =
    tool === 'wall' ||
    tool === 'betonbalk' ||
    (tool === 'line' && state.preferences?.lineContinue === true);
  if (chainThisSegment && ann) {
    const stapel = getActiveDocument()?.undoStack;
    if (stapel?.length) {
      _keten.terug.push({ cmd: stapel[stapel.length - 1], van, tot: { x: endX, y: endY } });
      _keten.vooruit.length = 0;
    }
    _lineState.startX = endX;
    _lineState.startY = endY;
    _lineState.lastCursorX = endX;
    _lineState.lastCursorY = endY;
    _lineState.drawing = true;
    state.isDrawing = true;
    enterTypeLengthMode(endX, endY);
    state._typeLengthCommit = () => _commitLine(ctx);
    if (ctx.setPolarAnchor) ctx.setPolarAnchor(endX, endY, ctx.pageNum);
    ctx.redraw();
    return;
  }

  ctx.redraw();

  // Auto-reset to select tool
  import("../../tools/manager.js").then(m => m.maybeRevertToSelect && m.maybeRevertToSelect());
}

// Eindpunt van het lijnstuk in aanbouw voor cursor (x, y), voor voorvertoning
// en klik allebei:
// - object-snap op andere lijnen (PDF-tekening en markeringen): eindpunt,
//   midden, snijpunt, loodrecht vanaf het eigen beginpunt, rand/dichtstbij;
//   het eigen beginpunt is geen doel (dat gaf een lijn van lengte nul);
// - snapt er niets, dan zet Shift de lijn op de hoekstap.
// Regel, gelijk aan de meetgereedschappen: een object-snap wint van Shift.
// Wie met Shift een rechte lijn wil, ziet dat aan de snapmarkering; het
// eindpunt ligt altijd waar die markering staat.
function _eindpuntVoorCursor(ctx, e, x, y) {
  const start = { x: _lineState.startX, y: _lineState.startY };
  const snap = ctx.snap(x, y, null, null, { loodlijnVanaf: start, vermijdPunt: start });
  let px = snap.snapped ? snap.x : x;
  let py = snap.snapped ? snap.y : y;
  const prefs = state.preferences;
  if (!snap.snapped && e?.shiftKey && prefs.enableAngleSnap && ctx.snapAngle) {
    const dx = px - start.x;
    const dy = py - start.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    const angle = Math.atan2(dy, dx) * (180 / Math.PI);
    const snappedA = ctx.snapAngle(angle, prefs.angleSnapDegrees) * (Math.PI / 180);
    px = start.x + len * Math.cos(snappedA);
    py = start.y + len * Math.sin(snappedA);
  }
  return { x: px, y: py, snap };
}

function _drawHoverSnap(ctx, x, y) {
  const snap = ctx.snap(x, y);
  if (snap.snapped) {
    state.lastSnapResult = snap;
    ctx.redraw();
    ctx.drawSnapIndicator(snap);
  } else if (state.lastSnapResult) {
    state.lastSnapResult = null;
    ctx.redraw();
  }
}
