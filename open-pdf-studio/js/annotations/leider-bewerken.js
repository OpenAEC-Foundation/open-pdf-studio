// Add and remove a leader with a right click on a text box or a callout (#1394).
//
// Both types keep using their own data: a callout has one main leader
// (arrowX/arrowY, kneeX/kneeY, armOriginX/armOriginY, saved as /CL) and extra
// leaders in `leaders` (saved as linked PolyLines); a text box has `leaders`
// only. Nothing new is stored. A text box without leaders becomes a callout
// when a leader is added; a callout whose last leader is removed becomes a
// text box again. Everything else on the object (id, text, font, colours,
// border, cloud border, size, position) stays as it is, so the undo step is an
// ordinary modify of the same object.
//
// Pure: no DOM, no app state. The caller records the undo step.

import { zetCalloutLeider, calloutPunt, calloutLeider, draaiPunt, leiderZijde } from './callout-draaien.js';
import { leaderAnchor } from './linked-leaders.js';
import { HANDLE_TYPES as H } from '../core/constants.js';

const maat = (a) => ({ w: a.width || 150, h: a.height || 50 });
const draaiing = (a) => (Number.isFinite(Number(a?.rotation)) ? Number(a.rotation) : 0);

// Distance from the box edge to the arrow tip of a new leader, and to its knee.
const TIP_AFSTAND = 80;
const KNIE_AFSTAND = 35;
const PAGINA_MARGE = 5;
const TAKKEN_SPREIDING = 20;

/** The leaders on a text box or callout: the main leader of a callout first. */
function aantalLeiders(ann) {
  return (ann.type === 'callout' && ann.arrowX !== undefined ? 1 : 0) + (ann.leaders?.length || 0);
}

/** Number of leaders the object has. */
export function leiderAantal(ann) {
  return ann && (ann.type === 'textbox' || ann.type === 'callout') ? aantalLeiders(ann) : 0;
}

/** Why the leader items are not available for this object (null = available). */
export function leiderWeigering(ann, soort) {
  if (!ann || (ann.type !== 'textbox' && ann.type !== 'callout')) return 'type';
  if (ann.locked) return 'locked';
  if (ann.readOnly) return 'readOnly';
  const wordtCallout = soort === 'toevoegen' && ann.type === 'textbox' && !(ann.leaders?.length > 0);
  const wordtTekstvak = soort === 'verwijderen' && ann.type === 'callout' && aantalLeiders(ann) <= 1;
  // Turning the box into the other type would touch its rotation, which is
  // parked: a rotated box keeps its type.
  if ((wordtCallout || wordtTekstvak) && draaiing(ann) !== 0) return 'rotated';
  // A typewriter text box (/IT /FreeTextTypewriter) loses that on a callout.
  if (wordtCallout && ann.noWrap) return 'noWrap';
  return null;
}

/** The side of the box (in the frame of the box) where the click is. */
export function klikZijde(ann, x, y) {
  const { w, h } = maat(ann);
  const cx = ann.x + w / 2;
  const cy = ann.y + h / 2;
  const hoek = draaiing(ann);
  const p = hoek ? draaiPunt(x, y, cx, cy, -hoek) : { x, y };
  return p.x < cx ? 'left' : 'right';
}

/** Where a new leader of a box starts, goes through and ends, for a side. */
function leiderPunten(ann, zijde, pagina, uitwijken, extraOffsetY = 0) {
  const { w, h } = maat(ann);
  const cy = ann.y + h / 2;
  const kant = (z) => (z === 'left' ? -1 : 1);
  const rand = (z) => (z === 'left' ? ann.x : ann.x + w);
  const past = (z) => {
    if (!pagina) return true;
    const tipX = rand(z) + kant(z) * TIP_AFSTAND;
    return tipX >= PAGINA_MARGE && tipX <= pagina.width - PAGINA_MARGE;
  };
  let z = zijde;
  if (uitwijken && !past(z)) {
    const andere = z === 'left' ? 'right' : 'left';
    if (past(andere)) z = andere;
  }
  const d = kant(z);
  let tipX = rand(z) + d * TIP_AFSTAND;
  let kneeX = rand(z) + d * KNIE_AFSTAND;
  let tipY = cy + extraOffsetY;
  let kneeY = cy + extraOffsetY / 2;
  if (pagina) {
    const klem = (v, max) => Math.min(Math.max(v, PAGINA_MARGE), Math.max(PAGINA_MARGE, max - PAGINA_MARGE));
    tipX = klem(tipX, pagina.width);
    tipY = klem(tipY, pagina.height);
    kneeX = klem(kneeX, pagina.width);
    kneeY = klem(kneeY, pagina.height);
  }
  return { zijde: z, anchor: { x: rand(z), y: cy }, kneeX, kneeY, tipX, tipY };
}

/**
 * Add a leader on the side of the click.
 *  - a text box without leaders becomes a callout (type, arrow tip, knee and
 *    arm origin; nothing else changes);
 *  - a callout or a text box that has leaders gets one more in `leaders`.
 * @param {object} ann  the text box or callout (changed in place)
 * @param {{x:number,y:number}} klik  the click, in app space
 * @param {{width:number,height:number}|null} pagina  the page, in app space
 * @param {string} id  the id for a new extra leader
 * @returns {{geconverteerd:boolean, zijde:string, leiderId?:string}|null}
 */
export function voegLeiderToe(ann, klik, pagina, id) {
  if (leiderWeigering(ann, 'toevoegen')) return null;
  const gewenst = klikZijde(ann, klik.x, klik.y);
  if (ann.type === 'textbox' && !(ann.leaders?.length > 0)) {
    const p = leiderPunten(ann, gewenst, pagina, true);
    ann.type = 'callout';
    ann.arrowX = p.tipX;
    ann.arrowY = p.tipY;
    ann.kneeX = p.kneeX;
    ann.kneeY = p.kneeY;
    ann.armOriginX = p.anchor.x;
    ann.armOriginY = p.anchor.y;
    delete ann.leaders;
    zetCalloutLeider(ann);
    return { geconverteerd: true, zijde: p.zijde };
  }
  const opZijde = (ann.leaders || []).filter((l) => {
    const a = leaderAnchor(ann, l);
    const { w } = maat(ann);
    return (a.x < ann.x + w / 2 ? 'left' : 'right') === gewenst;
  }).length;
  const p = leiderPunten(ann, gewenst, pagina, true, TAKKEN_SPREIDING * opZijde);
  const leider = { id, kneeX: p.kneeX, kneeY: p.kneeY, tipX: p.tipX, tipY: p.tipY, endStyle: 'arrow' };
  ann.leaders = [...(ann.leaders || []), leider];
  return { geconverteerd: false, zijde: p.zijde, leiderId: id };
}

function afstandTotSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * The leader under a point: the main leader of a callout ({soort:'hoofd'}) or
 * an extra leader ({soort:'extra', id}), the nearest one within `tol`.
 */
export function leiderBijPunt(ann, x, y, tol) {
  if (!ann || (ann.type !== 'textbox' && ann.type !== 'callout')) return null;
  let beste = null;
  let bestD = tol;
  const probeer = (kandidaat, punten) => {
    const d = Math.min(
      afstandTotSegment(x, y, punten[0].x, punten[0].y, punten[1].x, punten[1].y),
      afstandTotSegment(x, y, punten[1].x, punten[1].y, punten[2].x, punten[2].y),
      Math.hypot(x - punten[2].x, y - punten[2].y),
    );
    if (d <= bestD) { bestD = d; beste = kandidaat; }
  };
  if (ann.type === 'callout' && ann.arrowX !== undefined) {
    const l = calloutLeider(ann, ann._leaderVertical);
    const arm = { x: ann.armOriginX ?? l.armOriginX, y: ann.armOriginY ?? l.armOriginY };
    const knie = { x: ann.kneeX ?? l.kneeX, y: ann.kneeY ?? l.kneeY };
    probeer({ soort: 'hoofd' }, [arm, knie, calloutPunt(ann)]);
  }
  for (const l of ann.leaders || []) {
    probeer({ soort: 'extra', id: l.id },
      [leaderAnchor(ann, l), { x: l.kneeX, y: l.kneeY }, { x: l.tipX, y: l.tipY }]);
  }
  return beste;
}

/**
 * Which leader "Remove Leader" takes: the one that was clicked, or the only
 * one the object has. Null when there are several and none was hit.
 */
export function leiderOmTeVerwijderen(ann, x, y, tol) {
  const geraakt = leiderBijPunt(ann, x, y, tol);
  if (geraakt) return geraakt;
  if (leiderAantal(ann) !== 1) return null;
  if (ann.type === 'callout' && ann.arrowX !== undefined) return { soort: 'hoofd' };
  return { soort: 'extra', id: ann.leaders[0].id };
}

const KNOOP_VAN_HOOFD = new Set([H.CALLOUT_ARROW, H.CALLOUT_KNEE]);

/** A leader that hung on a removed one hangs on the box edge again. */
function maakLosVan(leiders, weg) {
  return leiders.map((l) => {
    if (!l.anchorNode) return l;
    const hing = weg.some((n) => l.anchorNode === n);
    if (!hing) return l;
    const { anchorNode, ...rest } = l;
    return rest;
  });
}

/**
 * Remove one leader.
 *  - the main leader of a callout: the first extra leader takes its place; with
 *    none left the callout becomes a text box;
 *  - an extra leader: it goes; a text box stays a text box.
 * @returns {{geconverteerd:boolean}|null}
 */
export function verwijderLeider(ann, doel) {
  if (!doel || leiderWeigering(ann, 'verwijderen')) return null;
  if (doel.soort === 'extra') {
    const rest = (ann.leaders || []).filter((l) => l.id !== doel.id);
    if (rest.length === (ann.leaders || []).length) return null;
    const weg = [H.LEADER_TIP + '_' + doel.id, H.LEADER_KNEE + '_' + doel.id];
    ann.leaders = maakLosVan(rest, weg);
    if (ann.type === 'callout' && ann.arrowX === undefined && ann.leaders.length === 0) {
      ann.type = 'textbox';
      return { geconverteerd: true };
    }
    return { geconverteerd: false };
  }
  if (ann.type !== 'callout' || ann.arrowX === undefined) return null;
  const rest = maakLosVan(ann.leaders || [], [...KNOOP_VAN_HOOFD]);
  if (rest.length > 0) {
    const [eerste, ...anderen] = rest;
    ann.arrowX = eerste.tipX;
    ann.arrowY = eerste.tipY;
    ann.kneeX = eerste.kneeX;
    ann.kneeY = eerste.kneeY;
    ann.leaders = maakLosVan(anderen, [H.LEADER_TIP + '_' + eerste.id, H.LEADER_KNEE + '_' + eerste.id]);
    zetCalloutLeider(ann);
    return { geconverteerd: false };
  }
  ann.type = 'textbox';
  ann.leaders = [];
  for (const k of ['arrowX', 'arrowY', 'kneeX', 'kneeY', 'armOriginX', 'armOriginY',
    '_leaderVertical', 'leaderStyle', 'leaderSide']) delete ann[k];
  return { geconverteerd: true };
}

/**
 * Set the side where the leader of a callout leaves the box and put the leader
 * on it. 'auto' gives back the choice by the arrow tip.
 */
export function zetLeiderZijde(ann, zijde) {
  if (ann?.type !== 'callout') return ann;
  const z = leiderZijde({ leaderSide: zijde });
  if (z === 'auto') delete ann.leaderSide;
  else ann.leaderSide = z;
  return zetCalloutLeider(ann);
}
