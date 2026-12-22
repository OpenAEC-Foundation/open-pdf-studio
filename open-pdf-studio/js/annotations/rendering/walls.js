// Wall segments (plattegrond) — render + geometry helpers.
//
// A wall is a LINE-like annotation (startX/Y–endX/Y) with a real-world
// thickness `dikteMm` and a material hatch (`hatchPattern`). Because it
// stores plain start/end fields it inherits the whole CAD toolchain for
// free: G/MV move (generic applyMove walker), endpoint grips, object snap,
// and the trim/extend "make corner" tools.
//
// Joins: when two wall endpoints coincide (within JOIN_TOL) their band
// outlines are MITRED — each shared corner is the intersection of the
// matching band edges, so trimmed walls close perfectly. A wall that stops
// on another wall forms a T: same material flows into it (no cap, the
// through wall's face line is interrupted), another material butts against
// its face with a seam line. Free ends get a butt cap. The band and its
// outline segments come from the pure module wand-vorm.js; WHICH wall is the
// partner (per end, per layer, and whether the end allows a join at all —
// noJoinStart/noJoinEnd) is decided by wand-join.js.
//
// Hosted openings (#1229): a door or window placed in a wall is listed in
// the wall's `openingen` (wand-openingen.js). The wall stays one annotation;
// its band is open there — outline and fill both stop at the jambs.

import { getMeasureScale } from '../measurement.js';
import { applyHatchFillPolygon } from './hatch-patterns.js';
import { wandVorm } from '../wand-vorm.js';
import { wandOpeningen, openingIntervallen } from '../wand-openingen.js';

const UNIT_TO_MM = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 };

import { state } from '../../core/state.js';
import { resolveWallType } from '../../plattegrond/wall-type-preferences.js';
export { WALL_MATERIALS, ISOLATIE_MATERIALEN } from '../../plattegrond/wall-type-preferences.js';

export function resolveWallMaterial(ann) {
  return resolveWallType(ann, state.preferences);
}

/** Page points per real millimetre for a wall (scale at its start point). */
export function wallPxPerMm(ann) {
  const ms = getMeasureScale(ann.page, ann.startX, ann.startY);
  return (ms.pixelsPerUnit || 1) / (UNIT_TO_MM[ms.unit || 'mm'] || 1);
}

export function wallHalfWidthPx(ann) {
  return Math.max(0.25, ((ann.dikteMm || 100) * wallPxPerMm(ann)) / 2);
}

function _unit(dx, dy) {
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return null;
  return { x: dx / len, y: dy / len };
}

// Band polygon for a wall, mitred / T-trimmed against its neighbours, plus
// the outline as separate segments (see wand-vorm.js).
// Returns { poly: [sPlus, ePlus, eMinus, sMinus], joinedStart, joinedEnd,
// lijnen: [{x1,y1,x2,y2}], stukken: [poly, ...] } or null for degenerate
// walls. `stukken` are the solid pieces between the hosted openings (the
// whole band when there are none).
export function computeWallShape(ann, annotations) {
  const walls = (annotations || []).filter(a => a.type === 'wall' && a.page === ann.page);
  const openingen = wandOpeningen(ann);
  if (!openingen.length) return wandVorm(ann, walls, wallHalfWidthPx);
  const len = Math.hypot(ann.endX - ann.startX, ann.endY - ann.startY);
  return wandVorm(ann, walls, wallHalfWidthPx, openingIntervallen(len, openingen, wallPxPerMm(ann)));
}

// One path with every solid piece of the wall (the whole band without
// hosted openings).
function _tracePieces(ctx, shape) {
  for (const p of (shape.stukken || [shape.poly])) {
    ctx.moveTo(p[0].x, p[0].y);
    for (let i = 1; i < p.length; i++) ctx.lineTo(p[i].x, p[i].y);
    ctx.closePath();
  }
}

// Insulation fill: solid background + 60° triangle-wave zigzag spanning the
// full band thickness (apexes slightly inset so they stay visible inside
// the outline). Drawn clipped to the (mitred) band polygon so corners stay
// clean; the zigzag runs along the wall axis. Colours per ISOLATIE_MATERIALEN.
function _drawIsolatieFill(ctx, ann, shape, mat) {
  const u = _unit(ann.endX - ann.startX, ann.endY - ann.startY);
  if (!u) return;
  const n = { x: -u.y, y: u.x };
  const halfW = wallHalfWidthPx(ann);
  const len = Math.hypot(ann.endX - ann.startX, ann.endY - ann.startY);
  // 60° legs relative to the wall axis → run per leg = D/tan60.
  const step = Math.max((2 * halfW) / Math.tan(Math.PI / 3), 0.5);
  const iso = mat.iso || {};

  ctx.save();
  ctx.beginPath();
  _tracePieces(ctx, shape);
  ctx.clip();

  // Background colour
  ctx.fillStyle = ann.hatchBg || iso.bg || mat.bg || '#eeeeee';
  ctx.fill();

  // Zigzag in a darker tone of the material colour. Overshoot half a step
  // on both ends so mitred corners stay covered; apexes inset ~8% so the
  // triangle tips don't get clipped flat by the outline.
  ctx.strokeStyle = ann.hatchColor || iso.fg || '#7a7a7a';
  ctx.lineWidth = Math.max(0.35, Math.min(0.7, halfW * 0.07));
  const amp = halfW * 0.92;
  ctx.beginPath();
  let along = -step;
  let side = -1;
  const pt = (a, s) => ({
    x: ann.startX + u.x * a + n.x * s * amp,
    y: ann.startY + u.y * a + n.y * s * amp,
  });
  const first = pt(along, side);
  ctx.moveTo(first.x, first.y);
  while (along < len + step) {
    along += step;
    side = -side;
    const q = pt(along, side);
    ctx.lineTo(q.x, q.y);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawWall(ctx, ann, annotations) {
  const shape = computeWallShape(ann, annotations);
  if (!shape) return;
  const stroke = ann.strokeColor || ann.color || '#000000';

  const mat = resolveWallMaterial(ann);

  if (mat && mat.kind === 'iso') {
    // Insulation material: bg colour + thickness-scaled 60° zigzag.
    _drawIsolatieFill(ctx, ann, shape, mat);
  } else if (mat) {
    // Two-layer material fill: solid background colour first…
    const achtergrond = ann.hatchBg || mat.bg;
    if (achtergrond) {
      ctx.save();
      ctx.beginPath();
      _tracePieces(ctx, shape);
      ctx.fillStyle = achtergrond;
      ctx.fill();
      ctx.restore();
    }
    // …then the line pattern in the material's own colour. Material
    // hatches are PAPER-FIXED (constant pitch on paper, NEN practice):
    // dens 100 = standard pitch, lower = denser. No region factor.
    // hatchScale === 100 counts as "default" (older walls had 100 baked in
    // at creation) — only a deliberately different value overrides dens.
    const densEff = (ann.hatchScale != null && ann.hatchScale !== 100)
      ? ann.hatchScale
      : (mat.dens ?? 100);
    // The pattern is ALIGNED WITH THE WALL: its 45° runs relative to the
    // wall axis, so a sloped wall keeps the same look as a horizontal one.
    const wallAngleDeg = Math.atan2(ann.endY - ann.startY, ann.endX - ann.startX) * 180 / Math.PI;
    // Per solid piece: the hatch stops at the jambs of a hosted opening.
    for (const stuk of (shape.stukken || [shape.poly])) {
      applyHatchFillPolygon(
        ctx, stuk, null,
        mat.pattern || mat.id,
        ann.hatchColor || mat.fg || stroke,
        densEff,
        (ann.hatchAngle ?? 0) + wallAngleDeg
      );
    }
  }

  // Outline: the segments from wand-vorm.js — long edges (interrupted
  // where a wall of the same material joins as a T) and caps only on free
  // ends and on the seam of a T with another material, so a joined corner
  // stays open. The saved appearance strokes the same segments.
  ctx.strokeStyle = stroke;
  ctx.setLineDash([]);
  ctx.beginPath();
  for (const l of shape.lijnen) {
    ctx.moveTo(l.x1, l.y1);
    ctx.lineTo(l.x2, l.y2);
  }
  ctx.stroke();
}

