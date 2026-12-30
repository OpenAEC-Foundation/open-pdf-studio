// Drawing the stored appearance of an annotation from another program (#1636).
//
// The rule is the one saving uses (pdf/saver/bron-behoud.js): as long as the
// user did not change an annotation, its appearance in the file is the truth,
// and a move only shifts it. So the screen, a print and the saved file show
// the same. The loader compiles the appearance to a list of drawing
// instructions (pdf/loader/opgeslagen-uiterlijk.js) and hands it over here
// with a picture of the model as it was read. Before drawing, the model is
// compared with that picture: equal, or equal up to one shift, draws the
// list; anything else draws the annotation from its settings, as before.
// Undoing the change brings the stored appearance back.
//
// The model carries only a key (`_uiterlijk`), so clones for undo stay small.

import { kaal } from '../kale-lijst.js';
import { ankerVan, META_VELDEN } from '../../pdf/saver/bron-velden.js';
import { SOORTEN_MET_EIGEN_TEKST } from '../../pdf/loader/annotatie-opmerking.js';

const register = new Map(); // key -> entry
const partijen = new Map(); // batch -> its keys
let teller = 0;

// ── the picture of the model ────────────────────────────────────────────────

// Fields whose x and y shift with a move; inside objects and lists the keys
// that end in x or y do (applyMoveRigid in annotations/transforms.js).
const X_VELDEN = new Set(['x', 'startX', 'endX', 'leaderStartX', 'leaderEndX', 'labelX', 'cx', 'centerX', 'arrowX', 'kneeX', 'armOriginX']);
const Y_VELDEN = new Set(['y', 'startY', 'endY', 'leaderStartY', 'leaderEndY', 'labelY', 'cy', 'centerY', 'arrowY', 'kneeY', 'armOriginY']);
const PUNT_VELDEN = new Set(['at', 'vertex', 'point1', 'point2', 'points', 'path', 'controlPoints', 'vertices', 'holes', 'quads', 'rects', 'leaders']);

// The line of a callout from its box to the tip.
const LIJN_VELDEN = new Set(['arrowX', 'arrowY', 'kneeX', 'kneeY', 'armOriginX', 'armOriginY']);

// What the icon of a note looks like. Its text, its popup and its replies are
// not part of the drawing: writing in a note leaves the icon as it is.
const NOTITIE_VELDEN = new Set(['type', 'x', 'y', 'width', 'height', 'icon', 'color', 'fillColor', 'strokeColor',
  'opacity', 'fillOpacity', 'rotation', 'flipX', 'flipY', 'blendMode']);

function teltMee(k, type) {
  if (type === 'comment') return NOTITIE_VELDEN.has(k);
  if (k.charCodeAt(0) === 95 /* _ */ || k === 'pdfBron' || k === 'modifiedAt' || k === 'id') return false;
  return !META_VELDEN.has(k) || (k === 'subject' && SOORTEN_MET_EIGEN_TEKST.has(type));
}

function maakBeeld(model) {
  const beeld = {};
  for (const k of Object.keys(model)) {
    const v = model[k];
    if (v === undefined || typeof v === 'function' || !teltMee(k, model.type)) continue;
    beeld[k] = v && typeof v === 'object' ? structuredClone(v) : v;
  }
  return beeld;
}

const EPS = 1e-4;
const bijna = (a, b) => a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < EPS);

function gelijk(a, b, dx, dy) {
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return bijna(a, b);
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!gelijk(a[i], b[i], dx, dy)) return false;
    return true;
  }
  for (const k in a) {
    const v = a[k];
    const c = k.charCodeAt(k.length - 1) | 32;
    if (typeof v === 'number' && (dx || dy) && (c === 120 || c === 121)) {
      if (!bijna(v + (c === 120 ? dx : dy), b[k])) return false;
    } else if (!gelijk(v, b[k], dx, dy)) return false;
  }
  for (const k in b) if (b[k] !== undefined && a[k] === undefined) return false;
  return true;
}

// quadPoints: lists of numbers, x and y in turn.
const quadsGelijk = (a, b, dx, dy) => Array.isArray(b) && a.length === b.length && a.every((quad, i) => (Array.isArray(quad)
  ? Array.isArray(b[i]) && quad.length === b[i].length && quad.every((v, j) => bijna(v + (j % 2 ? dy : dx), b[i][j]))
  : gelijk(quad, b[i], 0, 0)));

/**
 * The shift since loading ({dx, dy}, zero when nothing moved), or null when
 * the model says something else. With `zonderLijn` the line of a callout may
 * have any course.
 */
export function verschuivingSindsLaden(ann, { beeld, anker }, zonderLijn = false) {
  let dx = 0;
  let dy = 0;
  if (anker) {
    const nu = ankerVan(ann);
    if (!nu || nu.veld !== anker.veld) return null;
    dx = nu.x - anker.x;
    dy = nu.y - anker.y;
    if (Math.abs(dx) < EPS) dx = 0;
    if (Math.abs(dy) < EPS) dy = 0;
  }
  for (const k in beeld) {
    if (zonderLijn && LIJN_VELDEN.has(k)) continue;
    const oud = beeld[k];
    const nu = ann[k];
    if (typeof oud === 'number') {
      if (!bijna(X_VELDEN.has(k) ? oud + dx : Y_VELDEN.has(k) ? oud + dy : oud, nu)) return null;
    } else if (typeof oud !== 'object' || oud === null) {
      if (oud !== nu) return null;
    } else if (k === 'quadPoints' && Array.isArray(oud)) {
      if (!quadsGelijk(oud, nu, dx, dy)) return null;
    } else if (PUNT_VELDEN.has(k) ? !gelijk(oud, nu, dx, dy) : !gelijk(oud, nu, 0, 0)) return null;
  }
  for (const k in ann) if (!(k in beeld) && ann[k] !== undefined && typeof ann[k] !== 'function' && teltMee(k, ann.type)) return null;
  return { dx, dy };
}

// ── the register ────────────────────────────────────────────────────────────

/**
 * Give the models of one page their stored appearance.
 * @param {Array<[object, {items: object[]}, number[]?]>} paren  [model, list, its own matrix]
 * @param {number[]} matrix  page coordinates to the coordinates of the model
 */
export function bewaarUiterlijken(paren, matrix) {
  if (!paren.length) return;
  const partij = ++teller;
  const sleutels = [];
  for (const [model, lijst, eigenMatrix] of paren) {
    const sleutel = `${partij}:${sleutels.length}`;
    register.set(sleutel, { id: model.id, items: lijst.items, doos: lijst.doos || null, matrix: eigenMatrix || matrix, beeld: maakBeeld(model), anker: ankerVan(model) });
    model._uiterlijk = sleutel;
    sleutels.push(sleutel);
  }
  partijen.set(partij, sleutels);
}

/** The entry of an annotation: a copy (another id) is a new annotation without one. */
function vermelding(ann) {
  const e = ann?._uiterlijk ? register.get(ann._uiterlijk) : undefined;
  return e && e.id === ann.id ? e : undefined;
}

/**
 * What still holds of the stored appearance: null (nothing), or the shift
 * since loading and the parts to draw. `alleenDoos`: of a callout only the
 * text box, because its line has another course (#1637).
 * @returns {{dx: number, dy: number, alleenDoos: boolean, items: object[], matrix: number[], doos: object|null}|null}
 */
export function opgeslagenStand(annotation) {
  const ann = kaal(annotation);
  const e = vermelding(ann);
  if (!e) return null;
  const heel = verschuivingSindsLaden(ann, e);
  if (heel) return { ...heel, alleenDoos: false, items: e.items, matrix: e.matrix, doos: e.doos };
  const deel = e.doos && ann.type === 'callout' && !ann.leaders?.length ? verschuivingSindsLaden(ann, e, true) : null;
  return deel ? { ...deel, alleenDoos: true, items: e.doos.items, matrix: e.matrix, doos: e.doos } : null;
}

/** The file now holds a drawing of the app for this annotation: forget the old one. */
export function vergeetUiterlijk(annotation) {
  const ann = kaal(annotation);
  if (vermelding(ann)) register.delete(ann._uiterlijk);
}

/** A document closes: release what its annotations hold. */
export function geefUiterlijkenVrij(annotaties) {
  for (const a of annotaties || []) {
    const partij = Number(String(a?._uiterlijk || '').split(':')[0]);
    for (const s of partijen.get(partij) || []) register.delete(s);
    partijen.delete(partij);
  }
}

// ── drawing ─────────────────────────────────────────────────────────────────

const pad = (item) => item._pad || (item._pad = new Path2D(item.d));
const schaalVan = (m) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;

function zetLijn(ctx, item, o, schaal) {
  ctx.globalAlpha = item.la * o.alfa;
  ctx.strokeStyle = item.l;
  // Width 0 is the thinnest line there is.
  ctx.lineWidth = o.dikte(Math.max(item.w * schaal, 0.05)) / schaal;
  ctx.lineCap = item.cap;
  ctx.lineJoin = item.join;
  ctx.miterLimit = item.miter;
  ctx.setLineDash(item.dash || []);
  ctx.lineDashOffset = item.off || 0;
}

function tekenPad(ctx, item, o, schaal) {
  ctx.transform(...item.m);
  if (item.v) {
    ctx.globalAlpha = item.va * o.alfa;
    ctx.fillStyle = item.v;
    ctx.fill(pad(item), item.e ? 'evenodd' : 'nonzero');
  }
  if (item.l) {
    zetLijn(ctx, item, o, schaal * schaalVan(item.m));
    ctx.stroke(pad(item));
  }
}

// Text is drawn at 100 units and scaled: browsers round small font sizes.
const LETTER = 100;
function tekenTekst(ctx, item, o, schaal) {
  ctx.transform(...item.m);
  ctx.scale(1 / LETTER, -1 / LETTER);
  item.laadLettertype?.();
  const tekst = item.pdfFont?.tekst ?? item.t;
  ctx.font = item.pdfFont ? `${LETTER}px "${item.pdfFont.familie}"`
    : `${item.cursief ? 'italic ' : ''}${item.vet ? 'bold ' : ''}${LETTER}px ${item.f}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.direction = 'ltr';
  // The widths of the file hold, also when the system draws another font.
  const gemeten = ctx.measureText(tekst).width;
  const rek = gemeten > 0 && item.b > 0 ? (item.b * LETTER) / gemeten : 1;
  if (Math.abs(rek - 1) > 0.002 && rek > 0.4 && rek < 2.5) ctx.scale(rek, 1);
  if (item.v) {
    ctx.globalAlpha = item.va * o.alfa;
    ctx.fillStyle = item.v;
    ctx.fillText(tekst, 0, 0);
  }
  if (item.l) {
    zetLijn(ctx, { ...item, w: item.w * LETTER, dash: null }, o, (schaal * schaalVan(item.m)) / LETTER);
    ctx.strokeText(tekst, 0, 0);
  }
}

function tekenTegels(ctx, item, o, schaal) {
  ctx.transform(...item.m);
  ctx.clip(pad(item), item.e ? 'evenodd' : 'nonzero');
  // Back to page coordinates, then to those of the pattern.
  const [a, b, c, d, e, f] = item.m;
  const det = a * d - b * c;
  ctx.transform(d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det);
  ctx.transform(...item.pm);
  const s = schaal * schaalVan(item.pm);
  const binnen = { ...o, alfa: o.alfa * item.a };
  const enkel = item.items.every((it) => it.s === 'p' && !it.knip) && !item.cel;
  if (enkel) {
    // One path for all cells: thousands of dots are a single fill.
    if (!item._tegels) {
      item._tegels = item.items.map((it) => {
        const alles = new Path2D();
        for (let j = item.van[1]; j <= item.tot[1]; j++) {
          for (let i = item.van[0]; i <= item.tot[0]; i++) {
            const [ma, mb, mc, md, me, mf] = it.m;
            alles.addPath(pad(it), new DOMMatrix([ma, mb, mc, md, me + i * item.xs, mf + j * item.ys]));
          }
        }
        // The cell's own matrix is in the path; the line width follows it.
        return { ...it, m: [1, 0, 0, 1, 0, 0], w: (it.w || 0) * schaalVan(it.m), dash: it.dash?.map((v) => v * schaalVan(it.m)), _pad: alles };
      });
    }
    for (const it of item._tegels) { ctx.save(); tekenPad(ctx, it, binnen, s); ctx.restore(); }
    return;
  }
  const cel = item.cel ? item._cel || (item._cel = new Path2D(item.cel)) : null;
  for (let j = item.van[1]; j <= item.tot[1]; j++) {
    for (let i = item.van[0]; i <= item.tot[0]; i++) {
      ctx.save();
      ctx.translate(i * item.xs, j * item.ys);
      if (cel) ctx.clip(cel);
      tekenItems(ctx, item.items, binnen, s);
      ctx.restore();
    }
  }
}

// A transparency group: drawn as one whole, then laid on the page with its
// opacity, so overlapping parts do not show through each other.
function tekenGroep(ctx, item, o, schaal) {
  const t = ctx.getTransform();
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of [[item.vak[0], item.vak[1]], [item.vak[2], item.vak[1]], [item.vak[2], item.vak[3]], [item.vak[0], item.vak[3]]]) {
    const px = t.a * x + t.c * y + t.e;
    const py = t.b * x + t.d * y + t.f;
    x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py);
  }
  x0 = Math.max(0, Math.floor(x0) - 2); y0 = Math.max(0, Math.floor(y0) - 2);
  x1 = Math.min(ctx.canvas.width, Math.ceil(x1) + 2); y1 = Math.min(ctx.canvas.height, Math.ceil(y1) + 2);
  if (!(x1 > x0 && y1 > y0)) return;
  const laag = document.createElement('canvas');
  laag.width = x1 - x0;
  laag.height = y1 - y0;
  const lctx = laag.getContext('2d');
  lctx.setTransform(t.a, t.b, t.c, t.d, t.e - x0, t.f - y0);
  tekenItems(lctx, item.items, { ...o, alfa: 1 }, schaal);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = item.a * o.alfa;
  ctx.drawImage(laag, x0, y0);
  laag.width = 0;
}

const TEKENAARS = { p: tekenPad, x: tekenTekst, t: tekenTegels, g: tekenGroep };

function tekenItems(ctx, items, o, schaal) {
  for (const item of items) {
    ctx.save();
    for (const k of item.knip || []) {
      if (!k._pad) { k._pad = new Path2D(); k._pad.addPath(new Path2D(k.d), new DOMMatrix(k.m)); }
      ctx.clip(k._pad, k.e ? 'evenodd' : 'nonzero');
    }
    TEKENAARS[item.s](ctx, item, o, schaal);
    ctx.restore();
  }
}

/**
 * Draw what the file has.
 * @param {CanvasRenderingContext2D} ctx  in the coordinates of the model, with
 *   the blend mode set; the opacity is in the appearance itself
 * @param {object} stand  from opgeslagenStand
 * @param {(breedte: number) => number} dikte  the line width rule of the target (screen or output)
 */
export function tekenOpgeslagen(ctx, stand, dikte = (b) => b) {
  ctx.save();
  ctx.setLineDash([]);
  if (stand.dx || stand.dy) ctx.translate(stand.dx, stand.dy);
  ctx.transform(...stand.matrix);
  tekenItems(ctx, stand.items, { alfa: 1, dikte }, schaalVan(stand.matrix));
  ctx.restore();
}
