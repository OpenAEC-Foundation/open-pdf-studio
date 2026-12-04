/**
 * Door / Window in a wall (#1229) — hover a wall and click: the wall stays
 * ONE annotation and hosts the opening. The frame slides along its wall,
 * moves with it and the wall closes again when the frame is deleted.
 *
 * Placement goes the same way as `app_floorplan {action: "opening"}`
 * (plattegrond/mcp-plattegrond.js): one undo step per click, a door swings
 * toward the side of the wall that was clicked, and an opening that would
 * overlap another opening in the same wall is refused with a message.
 *
 * Width (#1230): the opening starts at the default of the sheet under the
 * pointer — 900 / 1200 mm, or 36" / 48" with the US plan symbol on a sheet
 * measured in feet or inches (plattegrond/blad-conventie.js). Typing a width
 * and Enter changes it for the next clicks: on a feet or inch sheet a bare
 * number is inches and `3'-0"` reads as feet and inches, on a metric sheet a
 * bare number is millimetres. The typing goes through the same key buffer
 * as the typed lengths of the line tools (type-length-input.js).
 *
 * Units (#1363): a unit typed along goes before the sheet (`72cm`, `0.72m`,
 * `720mm`, `36in`, `3ft`), and while typing the field at the pointer shows
 * the width as it will be read ("Width: 720 mm"). An unusually narrow width
 * is named in a second unit as well, so a mix-up of units shows.
 *
 * What to do next hangs under the field at the pointer: the width and
 * "click on a wall", or - on a page without walls - that a wall has to be
 * drawn first and where. A click that hits no wall changes nothing and says
 * the same there, in red, and in the status bar.
 *
 * While hovering, the tool shows where the gap will come: the opening at
 * its current width, shifted so that it fits inside the wall.
 */
import { state, getActiveDocument } from '../../core/state.js';
import { applyToolTransform } from '../tool-context.js';
import { updateStatusMessage, clearStatusMessage } from '../../ui/chrome/status-bar.js';
import i18next from '../../i18n/config.js';
import { wandAs, projecteer } from '../../annotations/wand-geometrie.js';
import { wallPxPerMm } from '../../annotations/rendering/walls.js';
import { findMeasureScale } from '../../annotations/measurement.js';
import { wandOpeningen, pasOpeningenIn, klemAfstandMm, overlaptOpening } from '../../annotations/wand-openingen.js';
import { leesBreedteMm, breedteLabel } from '../../plattegrond/blad-conventie.js';
import { isImperiaalBladOpPunt, isImperiaalBladOpPagina } from '../../plattegrond/blad-conventie-op-punt.js';
import { standaardOpeningBreedteMm } from '../../plattegrond/opening-breedte.js';
import { breedteLezer, breedteMetControle } from '../../plattegrond/opening-breedte-invoer.js';
import {
  enterTypeLengthMode, exitTypeLengthMode, typeLengthActive, typeLengthBuffer, clearTypeLengthBuffer,
  setTypeLengthReader, setTypeLengthNote,
} from '../type-length-input.js';

const KIND_OF_TOOL = { wallDoor: 'door', wallWindow: 'window' };

// The status bar shows one line of about a third of the window: every text
// starts with what matters and stays short. The same text hangs under the
// field at the pointer, where the user is looking.
const MESSAGES = {
  hint: ['drawing.wallOpeningHint', 'Width {{width}}: click on an existing wall. Other width: type it (e.g. {{example}}, bare number = mm) + Enter'],
  hintImperial: ['drawing.wallOpeningHintImperial', 'Width {{width}}: click on an existing wall. Other width: type it (e.g. {{example}}, bare number = inches) + Enter'],
  pointerDoor: ['drawing.wallOpeningPointerDoor', 'Width {{width}}: click on a wall; the door swings to the side you click'],
  pointerWindow: ['drawing.wallOpeningPointerWindow', 'Width {{width}}: click on a wall'],
  wall: ['drawing.wallOpeningNoWall', 'No wall here. Click on a wall, or draw one first: {{wallTool}} tool on the {{tab}} tab'],
  noWalls: ['drawing.wallOpeningNoWalls', 'This page has no walls yet. Draw one first: {{wallTool}} tool on the {{tab}} tab'],
  overlap: ['drawing.wallOpeningOverlap', 'Not placed: the opening would overlap another opening in this wall'],
  outside: ['drawing.wallOpeningNoFit', 'Not placed: an opening of {{width}} does not fit in this wall'],
  outsideNoScale: ['drawing.wallOpeningNoFitNoScale', 'Not placed: {{width}} does not fit in this wall. No scale set: use {{calibrate}} on the {{tab}} tab'],
  layered: ['drawing.wallOpeningLayered', 'Not placed: this wall is one layer of a layered wall'],
  scale: ['drawing.wallOpeningNoScale', 'This page has no measurement scale. Set it first: {{calibrate}} on the {{tab}} tab'],
  badWidth: ['drawing.wallOpeningBadWidth', 'Not a width: {{text}}. Type e.g. {{example}} and press Enter'],
};

// The messages that say what to do first stay a little longer.
const LONG_MS = 10000;
const SHORT_MS = 6000;
const LONG_MESSAGES = new Set(['hint', 'hintImperial', 'wall', 'noWalls', 'outsideNoScale', 'scale']);

// What a width looks like when typed, per sheet convention.
const EXAMPLE = { metric: '90cm', imperial: '2\'-8"' };

// The last text this tool put in the status bar, taken back when the tool is left.
let _lastMessage = null;
// Puts the standing note back under the field at the pointer after a refusal.
let _noteTimer = null;

/** The names on the ribbon the messages point to, in the language of the app. */
function _ribbonNames() {
  return {
    wallTool: i18next.t('quantities.type.wall', { ns: 'properties', defaultValue: 'Wall' }),
    tab: i18next.t('tabs.drawing', { ns: 'ribbon', defaultValue: 'Drawing' }),
    calibrate: i18next.t('comment.calibrate', { ns: 'ribbon', defaultValue: 'Calibrate' }),
  };
}

function _text(code, values = {}) {
  const [key, fallback] = MESSAGES[code] || MESSAGES.wall;
  return i18next.t(key, { ns: 'ribbon', defaultValue: fallback, ..._ribbonNames(), ...values });
}

/** A hint in the status bar; the note at the pointer keeps the next step. */
function _message(code, values = {}) {
  _lastMessage = _text(code, values);
  updateStatusMessage(_lastMessage, LONG_MESSAGES.has(code) ? LONG_MS : SHORT_MS);
}

/**
 * Why nothing was placed: in the status bar and, for as long, in red under
 * the field at the pointer. After that the standing note is back.
 */
function _refusal(code, kind, values = {}) {
  _message(code, values);
  const ms = LONG_MESSAGES.has(code) ? LONG_MS : SHORT_MS;
  setTypeLengthNote(_lastMessage, { warn: true });
  if (_noteTimer) clearTimeout(_noteTimer);
  _noteTimer = setTimeout(() => {
    _noteTimer = null;
    if (KIND_OF_TOOL[state.currentTool] === kind) _showNote(kind);
  }, ms);
}

// The width the user typed (null = the default of the sheet) and where the
// pointer last was, to know which sheet convention applies.
const _session = { widthMm: null, page: null, x: null, y: null, walls: null };

/** Is the sheet at the pointer (or, before the first move, the page) imperial? */
function _imperial() {
  if (_session.page != null && Number.isFinite(_session.x) && Number.isFinite(_session.y)) {
    return isImperiaalBladOpPunt(_session.page, _session.x, _session.y);
  }
  return isImperiaalBladOpPagina();
}

function _widthMm(kind, imperial) {
  return _session.widthMm ?? standaardOpeningBreedteMm(kind, imperial);
}

function _page() {
  return _session.page ?? getActiveDocument()?.currentPage ?? 1;
}

/** Is there any wall on this page to put an opening in? */
function _pageHasWalls(page) {
  return (getActiveDocument()?.annotations || []).some((a) => a?.type === 'wall' && (a.page ?? 1) === page);
}

/** Has a measurement scale been set where the pointer is (or on the page)? */
function _hasScale() {
  if (Number.isFinite(_session.x) && Number.isFinite(_session.y)) {
    return findMeasureScale(_page(), _session.x, _session.y) !== null;
  }
  return findMeasureScale(_page()) !== null;
}

// The current width and what to do with it. An unusually narrow width is
// also given in a second unit: `72 mm (7.2 cm)`.
function _showHint(kind) {
  const imperial = _imperial();
  _message(imperial ? 'hintImperial' : 'hint', {
    width: breedteMetControle(_widthMm(kind, imperial), imperial),
    example: imperial ? EXAMPLE.imperial : EXAMPLE.metric,
  });
}

/**
 * The standing note under the field at the pointer: the width and where to
 * click, or - on a page without walls - that a wall has to be drawn first.
 */
function _showNote(kind) {
  if (!typeLengthActive()) return;
  if (_noteTimer) { clearTimeout(_noteTimer); _noteTimer = null; }
  _session.walls = _pageHasWalls(_page());
  if (!_session.walls) { setTypeLengthNote(_text('noWalls'), { warn: true }); return; }
  const imperial = _imperial();
  setTypeLengthNote(_text(kind === 'window' ? 'pointerWindow' : 'pointerDoor', {
    width: breedteMetControle(_widthMm(kind, imperial), imperial),
  }));
}

/** Why a click placed nothing. */
function _refuse(reason, kind) {
  if (reason === 'wall') { _refusal(_pageHasWalls(_page()) ? 'wall' : 'noWalls', kind); return; }
  if (reason === 'outside') {
    const imperial = _imperial();
    _refusal(_hasScale() ? 'outside' : 'outsideNoScale', kind, { width: breedteLabel(_widthMm(kind, imperial), imperial) });
    return;
  }
  _refusal(MESSAGES[reason] ? reason : 'wall', kind);
}

// While typing, the field at the pointer shows the width as it will be read.
const _widthReader = breedteLezer(_imperial, (width) => i18next.t('drawing.wallOpeningTyped', {
  ns: 'ribbon', defaultValue: 'Width: {{width}}', width,
}));

function _remember(ctx, kind) {
  const page = ctx.pageNum || getActiveDocument()?.currentPage || 1;
  // Another page may have walls where this one has none, and a wall may
  // come or go (undo): the standing note follows, unless a refusal is
  // still showing.
  const changed = page !== _session.page || _pageHasWalls(page) !== _session.walls;
  _session.page = page;
  _session.x = ctx.x;
  _session.y = ctx.y;
  if (changed && !_noteTimer) _showNote(kind);
}

/** Enter after typing: the typed text becomes the width for the next clicks. */
function _commitTypedWidth() {
  const kind = KIND_OF_TOOL[state.currentTool];
  const text = typeLengthBuffer();
  clearTypeLengthBuffer();
  if (!kind) return;
  // A bare number is inches on a feet or inch sheet, millimetres otherwise.
  // A unit typed along (72cm, 0.72m, 36in) goes before the sheet.
  const widthMm = leesBreedteMm(text, _imperial());
  if (widthMm === null) {
    _refusal('badWidth', kind, { text, example: _imperial() ? EXAMPLE.imperial : EXAMPLE.metric });
    return;
  }
  _session.widthMm = widthMm;
  _showHint(kind);
  _showNote(kind);
}

/** The wall under the pointer: the point lies inside its band. */
function _wallAt(ctx) {
  const doc = getActiveDocument();
  const page = ctx.pageNum || doc?.currentPage || 1;
  const tol = 4 / (ctx.scale || 1);
  let best = null;
  for (const a of doc?.annotations || []) {
    if (a?.type !== 'wall' || (a.page ?? 1) !== page || a.locked) continue;
    const pr = projecteer({ x: ctx.x, y: ctx.y }, a);
    if (!pr || pr.t < -tol || pr.t > pr.as.len + tol) continue;
    const pxPerMm = wallPxPerMm(a);
    const outside = Math.abs(pr.d) - ((a.dikteMm || 100) * pxPerMm) / 2;
    if (outside > tol) continue;
    if (!best || Math.abs(pr.d) < best.distance) best = { distance: Math.abs(pr.d), wall: a, pr, pxPerMm };
  }
  return best;
}

/** Where the gap would come for this pointer position, and whether it is free. */
function _candidate(hit, widthMm) {
  const { wall, pr, pxPerMm } = hit;
  const lengthMm = pr.as.len / pxPerMm;
  const alongMm = klemAfstandMm(lengthMm, widthMm, pr.t / pxPerMm);
  const others = pasOpeningenIn(lengthMm, wandOpeningen(wall));
  return {
    alongMm, widthMm,
    fits: widthMm <= lengthMm + 1e-6,
    free: widthMm <= lengthMm + 1e-6 && !overlaptOpening(alongMm, widthMm, others),
    side: pr.d >= 0 ? 1 : -1,
  };
}

function _drawPreview(ctx, hit, cand) {
  const canvasCtx = ctx.canvasCtx;
  if (!canvasCtx) return;
  const { wall, pxPerMm } = hit;
  const as = wandAs(wall);
  const h = ((wall.dikteMm || 100) * pxPerMm) / 2;
  const t0 = (cand.alongMm - cand.widthMm / 2) * pxPerMm;
  const t1 = (cand.alongMm + cand.widthMm / 2) * pxPerMm;
  const at = (t, s) => ({
    x: wall.startX + as.u.x * t + as.n.x * s,
    y: wall.startY + as.u.y * t + as.n.y * s,
  });
  const scale = ctx.scale || 1;
  canvasCtx.save();
  applyToolTransform(canvasCtx);
  canvasCtx.strokeStyle = cand.free ? '#0078d7' : '#e81123';
  canvasCtx.lineWidth = 1.5 / scale;
  canvasCtx.setLineDash([4 / scale, 3 / scale]);
  canvasCtx.beginPath();
  const corners = [at(t0, h), at(t1, h), at(t1, -h), at(t0, -h)];
  canvasCtx.moveTo(corners[0].x, corners[0].y);
  for (let i = 1; i < corners.length; i++) canvasCtx.lineTo(corners[i].x, corners[i].y);
  canvasCtx.closePath();
  canvasCtx.stroke();
  // A short mark on the side of the wall the pointer is on: the side a door
  // will swing to.
  canvasCtx.setLineDash([]);
  const mid = (t0 + t1) / 2;
  const from = at(mid, cand.side * h);
  const to = at(mid, cand.side * (h + 10 / scale));
  canvasCtx.beginPath();
  canvasCtx.moveTo(from.x, from.y);
  canvasCtx.lineTo(to.x, to.y);
  canvasCtx.stroke();
  canvasCtx.restore();
}

let _busy = false;

async function _place(ctx, hit, kind) {
  if (_busy) return;
  _busy = true;
  try {
    const { plattegrondInApp } = await import('../../mcp-bridge.js');
    const r = await plattegrondInApp({
      action: 'opening', page: hit.wall.page ?? 1, wallId: hit.wall.id, kind,
      point: { x: ctx.x, y: ctx.y },
      // A typed width; without one the sheet under the click decides (and
      // with it the symbol: the frame, or the US plan symbol).
      ...(_session.widthMm != null ? { widthMm: _session.widthMm } : {}),
    });
    if (!r?.ok) { _refuse(r?.reason || 'wall', kind); return; }
    const m = await import('../manager.js');
    if (m.maybeRevertToSelect) m.maybeRevertToSelect();
  } catch (err) {
    console.error('[wall opening] placing failed', err);
  } finally {
    _busy = false;
    ctx.redraw();
  }
}

function _makeTool(name) {
  const kind = KIND_OF_TOOL[name];
  return {
    name,
    cursor: 'crosshair',

    // Chosen (again): start from the default width and listen for a typed one.
    onActivate() {
      _session.widthMm = null;
      enterTypeLengthMode(0, 0);
      setTypeLengthReader(_widthReader);
      state._typeLengthCommit = _commitTypedWidth;
      _showNote(kind);
    },

    onPointerDown(ctx, e) {
      if (e.button !== 0) return;
      _remember(ctx, kind);
      const hit = _wallAt(ctx);
      // Nothing changes; say that a wall is needed, and where to draw one.
      if (!hit) { _refuse('wall', kind); return; }
      _place(ctx, hit, kind);
    },

    onPointerMove(ctx) {
      _remember(ctx, kind);
      ctx.redraw();
      const hit = _wallAt(ctx);
      if (!hit) return;
      const cand = _candidate(hit, _widthMm(kind, _imperial()));
      if (cand.fits) _drawPreview(ctx, hit, cand);
    },

    onEscape() { return false; },

    onDeactivate() {
      // The hint and the last refusal belong to this tool: gone with it.
      if (_lastMessage !== null) clearStatusMessage(_lastMessage);
      _lastMessage = null;
      if (_noteTimer) { clearTimeout(_noteTimer); _noteTimer = null; }
      if (typeLengthActive()) exitTypeLengthMode();
      if (state._typeLengthCommit) state._typeLengthCommit = null;
      _session.widthMm = null;
      _session.page = null;
      _session.walls = null;
    },
  };
}

export const wallDoorTool = _makeTool('wallDoor');
export const wallWindowTool = _makeTool('wallWindow');

/** Ribbon entry point: choose the tool and show what to do. */
export async function startWallOpeningTool(kind) {
  const m = await import('../manager.js');
  m.setTool(kind === 'window' ? 'wallWindow' : 'wallDoor');
  // Without a wall on the page there is nothing to click yet: say so at once.
  if (!_pageHasWalls(getActiveDocument()?.currentPage || 1)) { _message('noWalls'); return; }
  _showHint(kind === 'window' ? 'window' : 'door');
}
